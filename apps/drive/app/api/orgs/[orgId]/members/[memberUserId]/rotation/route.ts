import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { UserVault } from "@xenode/database";
import { organizationSpaceId, teamSpaceId } from "@xenode/spaces/ids";
import { productKeyVersions } from "@xenode/spaces/product-keys";
import {
  AuthzError,
  isAuthzError,
  requireAccessContext,
  toJsonResponse,
} from "@/lib/authz";
import { normalizeOrgRole } from "@/lib/auth/organization";
import dbConnect from "@/lib/mongodb";
import {
  assertOrgMemberRole,
  assertTeamInOrg,
  type OrgMemberRecord,
} from "@/lib/orgs/access";
import { User } from "@/models/User";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ orgId: string; memberUserId: string }>;
}

/**
 * GET /api/orgs/[orgId]/members/[memberUserId]/rotation — what an admin's
 * browser needs to rotate keys as this member leaves: for the organization and
 * each of the member's teams (or only `?teamId=`), the newest key version and
 * the public keys of everyone who stays. Returns no key grants or secrets.
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const ctx = await requireAccessContext(request);
    const { orgId, memberUserId } = await params;
    const onlyTeamId = request.nextUrl.searchParams.get("teamId");
    await assertOrgMemberRole({ userId: ctx.userId, orgId, allowed: ["owner", "admin"] });
    if (onlyTeamId) await assertTeamInOrg({ orgId, teamId: onlyTeamId });

    await dbConnect();
    const db = mongoose.connection;
    const members = await db
      .collection<OrgMemberRecord>("member")
      .find({ organizationId: orgId })
      .toArray();
    const target = members.find((member) => member.userId === memberUserId);
    if (!target) throw new AuthzError(404, "member_not_found", "Member not found");

    const teams = await db
      .collection("team")
      .find({ organizationId: orgId, ...(onlyTeamId ? { id: onlyTeamId } : {}) })
      .project<{ id: string }>({ id: 1 })
      .toArray();
    const teamMembers = await db
      .collection("teamMember")
      .find({ teamId: { $in: teams.map((team) => team.id) } })
      .toArray();

    const groups: Array<{ teamId: string | null; spaceId: string; userIds: string[] }> = [];
    if (!onlyTeamId && normalizeOrgRole(target.role) !== "guest") {
      groups.push({
        teamId: null,
        spaceId: organizationSpaceId(orgId),
        userIds: members
          .filter((member) => member.userId !== memberUserId && normalizeOrgRole(member.role) !== "guest")
          .map((member) => member.userId),
      });
    }
    for (const { id: teamId } of teams) {
      const userIds = teamMembers
        .filter((member) => member.teamId === teamId)
        .map((member) => member.userId as string);
      if (!userIds.includes(memberUserId)) continue;
      const remaining = userIds.filter((userId) => userId !== memberUserId);
      if (remaining.length) {
        groups.push({ teamId, spaceId: teamSpaceId(orgId, teamId), userIds: remaining });
      }
    }

    const userIds = [...new Set(groups.flatMap((group) => group.userIds))];
    const [vaults, users] = await Promise.all([
      UserVault.find({ accountId: { $in: userIds } })
        .select("accountId sharingPublicKey")
        .lean<Array<{ accountId: string; sharingPublicKey: string }>>(),
      User.find({ _id: { $in: userIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } })
        .select("_id email name")
        .lean<Array<{ _id: unknown; email?: string; name?: string }>>(),
    ]);
    const publicKeys = new Map(vaults.map((vault) => [vault.accountId, vault.sharingPublicKey]));
    const labels = new Map(users.map((user) => [String(user._id), user.email || user.name || ""]));

    const rotations = await Promise.all(
      groups.map(async (group) => ({
        teamId: group.teamId,
        keyVersion: (await productKeyVersions({ spaceId: group.spaceId })).at(-1) ?? 0,
        members: group.userIds.map((userId) => ({
          userId,
          label: labels.get(userId) || userId,
          publicKey: publicKeys.get(userId) ?? null,
        })),
      })),
    );
    return NextResponse.json({ rotations }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isAuthzError(error)) return toJsonResponse(error);
    return NextResponse.json({ error: "Failed to prepare key rotation" }, { status: 500 });
  }
}
