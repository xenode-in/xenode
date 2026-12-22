import { NextRequest, NextResponse } from "next/server";
import { withTransaction } from "@xenode/database";
import {
  isAuthzError,
  requireAccessContext,
  toJsonResponse,
} from "@/lib/authz";
import dbConnect from "@/lib/mongodb";
import { assertOrgMemberRole, assertTeamInOrg } from "@/lib/orgs/access";
import { emitActivity, ActivityAction } from "@/lib/orgs/activity";
import {
  AuditEvent,
  ProductSession,
} from "@xenode/database/models";
import { teamSpaceId } from "@xenode/spaces/ids";
import { revokeMemberProductKeys } from "@xenode/spaces/product-keys";
import {
  normalizeRotationGrants,
  removeTeamMemberWithRotation,
} from "@/lib/orgs/keyRotation";
import { publishSyncEvent } from "@/lib/realtime/publish";

export const dynamic = "force-dynamic";

const REALTIME_PRODUCTS = [
  "drive",
  "photos",
  "mobile",
  "office-editor",
] as const;

interface RouteParams {
  params: Promise<{ orgId: string; teamId: string; memberUserId: string }>;
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const ctx = await requireAccessContext(request);
    const { orgId, teamId, memberUserId } = await params;
    await assertOrgMemberRole({
      userId: ctx.userId,
      orgId,
      allowed: ["owner", "admin"],
    });
    await assertTeamInOrg({ orgId, teamId });

    const body = await request.json().catch(() => ({}));
    const rotationGrants = normalizeRotationGrants(body.rotationGrants);

    await dbConnect();
    const spaceId = teamSpaceId(orgId, teamId);
    const now = new Date();
    const nextKeyVersion = await withTransaction(async (mongoSession) => {
      const nextKeyVersion = await removeTeamMemberWithRotation({
        orgId,
        teamId,
        memberUserId,
        rotationGrants,
        actorAccountId: ctx.accountId,
        session: mongoSession,
      });

      await ProductSession.updateMany(
        {
          accountId: memberUserId,
          productId: { $in: ["drive", "photos", "mobile", "office-editor"] },
          revokedAt: { $exists: false },
        },
        { $set: { revokedAt: now }, $inc: { sessionVersion: 1 } },
        { session: mongoSession },
      );
      await revokeMemberProductKeys({
        spaceIds: spaceId,
        memberAccountId: memberUserId,
        productIds: [
          "accounts",
          "drive",
          "photos",
          "mobile",
          "office-editor",
        ],
        rotationReason: "member_removed",
        session: mongoSession,
      });
      return nextKeyVersion;
    });

    await emitActivity({
      orgId,
      action: ActivityAction.TEAM_MEMBER_REMOVED,
      actorUserId: ctx.userId,
      target: { type: "team", id: teamId },
      metadata: { memberUserId, rotated: !!nextKeyVersion },
    });

    await Promise.all(
      REALTIME_PRODUCTS.map((productId) =>
        publishSyncEvent({
          userId: memberUserId,
          productId,
          spaceId: teamSpaceId(orgId, teamId),
          type: "ACCESS_REVOKED",
          payload: { reason: "team_member_removed" },
        }),
      ),
    ).catch(() => undefined);

    await AuditEvent.create({
      accountId: memberUserId,
      spaceId: teamSpaceId(orgId, teamId),
      productId: "accounts",
      action: "organization.team_member_removed",
      metadata: { organizationId: orgId, teamId, removedBy: ctx.userId },
    }).catch(() => undefined);

    return NextResponse.json({
      removedMemberUserId: memberUserId,
      rotated: !!nextKeyVersion,
      keyVersion: nextKeyVersion,
    });
  } catch (error) {
    if (isAuthzError(error)) return toJsonResponse(error);
    const message =
      error instanceof Error ? error.message : "Failed to remove team member";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
