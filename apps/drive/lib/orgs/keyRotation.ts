import type { ClientSession } from "mongoose";
import mongoose from "mongoose";
import { AuthzError } from "@/lib/authz";
import { teamSpaceId } from "@xenode/spaces/ids";
import {
  fenceSpaceKeyring,
  productKeyVersions,
  putMemberProductKey,
} from "@xenode/spaces/product-keys";

/** The next Space key version, sealed in the browser to one remaining member. */
export interface RotationGrant {
  memberUserId: string;
  wrappedSpaceKey: string;
  keyVersion: number;
}

export interface TeamRotation {
  teamId: string;
  rotationGrants: RotationGrant[];
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function normalizeRotationGrants(value: unknown): RotationGrant[] {
  if (!Array.isArray(value)) return [];
  return value.map((grant: Record<string, unknown> | null) => ({
    memberUserId: text(grant?.memberUserId),
    wrappedSpaceKey: text(grant?.wrappedSpaceKey),
    keyVersion: Number(grant?.keyVersion),
  }));
}

export function normalizeTeamRotations(value: unknown): TeamRotation[] {
  if (!Array.isArray(value)) return [];
  return value.map((rotation: Record<string, unknown> | null) => ({
    teamId: text(rotation?.teamId),
    rotationGrants: normalizeRotationGrants(rotation?.rotationGrants),
  }));
}

/**
 * Accept grants only when they cover exactly the remaining keyholders at one
 * version newer than any issued. Returns that version.
 */
export function validateRotationGrants(args: {
  kind: "organization" | "team";
  remainingMemberIds: string[];
  currentMaxKeyVersion: number;
  rotationGrants: RotationGrant[];
}): number {
  if (args.rotationGrants.length === 0) {
    throw args.kind === "team"
      ? new AuthzError(
          400,
          "team_key_rotation_required",
          "Removing this member requires a rotated team key for the remaining members",
        )
      : new AuthzError(
          400,
          "space_key_rotation_required",
          "Removing this member requires a rotated space key for remaining members",
        );
  }

  const expected = new Set(args.remainingMemberIds);
  const seen = new Set<string>();
  const nextKeyVersion = args.rotationGrants[0].keyVersion;
  for (const grant of args.rotationGrants) {
    if (
      !grant.memberUserId ||
      !grant.wrappedSpaceKey ||
      !Number.isInteger(grant.keyVersion) ||
      grant.keyVersion < 1
    ) {
      throw new AuthzError(
        400,
        "invalid_rotation_grant",
        "Each rotation grant requires memberUserId, wrappedSpaceKey, and keyVersion",
      );
    }
    if (!expected.has(grant.memberUserId)) {
      throw new AuthzError(
        400,
        "rotation_grant_member_mismatch",
        `Rotation grants must cover only remaining ${args.kind} members`,
      );
    }
    if (seen.has(grant.memberUserId)) {
      throw new AuthzError(400, "duplicate_rotation_grant", "Duplicate rotation grant");
    }
    seen.add(grant.memberUserId);
    if (grant.keyVersion !== nextKeyVersion) {
      throw new AuthzError(
        400,
        "rotation_key_version_mismatch",
        "Rotation grants must use the same key version",
      );
    }
  }
  if (seen.size !== expected.size) {
    throw new AuthzError(
      400,
      "rotation_grants_incomplete",
      `Rotation grants must cover every remaining ${args.kind} member`,
    );
  }
  if (nextKeyVersion <= args.currentMaxKeyVersion) {
    throw new AuthzError(
      400,
      "rotation_key_version_not_newer",
      `Rotation key version must be newer than the current ${args.kind} key`,
    );
  }
  return nextKeyVersion;
}

/**
 * Add the rotated version for every remaining keyholder. They keep every older
 * version, because content keeps the `spaceKeyVersion` it was written with.
 */
export async function putRotationGrants(args: {
  spaceId: string;
  rotationGrants: RotationGrant[];
  createdByAccountId: string;
  session: ClientSession;
}) {
  for (const grant of args.rotationGrants) {
    await putMemberProductKey({
      spaceId: args.spaceId,
      productId: "drive",
      memberAccountId: grant.memberUserId,
      wrappedKey: grant.wrappedSpaceKey,
      keyVersion: grant.keyVersion,
      createdByAccountId: args.createdByAccountId,
      rotationReason: "member_removed",
      session: args.session,
    });
  }
}

/**
 * Rotate one team's key as `memberUserId` leaves it and end the membership.
 * Returns the new version, or null when nobody is left to hold a key.
 */
export async function removeTeamMemberWithRotation(args: {
  orgId: string;
  teamId: string;
  memberUserId: string;
  rotationGrants: RotationGrant[];
  actorAccountId: string;
  session: ClientSession;
}): Promise<number | null> {
  const { session, teamId, memberUserId } = args;
  const spaceId = teamSpaceId(args.orgId, teamId);
  const memberships = mongoose.connection.collection("teamMember");
  // Validate against the membership and key versions this commit sees.
  await fenceSpaceKeyring({ spaceId, session });
  const members = await memberships.find({ teamId }, { session }).toArray();
  if (!members.some((member) => member.userId === memberUserId)) {
    throw new AuthzError(404, "team_member_not_found", "Team member not found");
  }
  const remainingMemberIds = members
    .map((member) => member.userId as string)
    .filter((id) => id !== memberUserId);
  await memberships.deleteOne({ teamId, userId: memberUserId }, { session });
  if (remainingMemberIds.length === 0) return null;

  const versions = await productKeyVersions({ spaceId, session });
  const nextKeyVersion = validateRotationGrants({
    kind: "team",
    remainingMemberIds,
    currentMaxKeyVersion: versions.at(-1) ?? 0,
    rotationGrants: args.rotationGrants,
  });
  await putRotationGrants({
    spaceId,
    rotationGrants: args.rotationGrants,
    createdByAccountId: args.actorAccountId,
    session,
  });
  return nextKeyVersion;
}

/**
 * Leaving the organization (removal, or demotion to guest) leaves every team
 * too. Each of those teams rotates in the same transaction, so keys the former
 * member still remembers open nothing written after they left.
 */
export async function leaveTeamsWithRotation(args: {
  orgId: string;
  memberUserId: string;
  teamRotations: TeamRotation[];
  actorAccountId: string;
  session: ClientSession;
}): Promise<string[]> {
  const db = mongoose.connection;
  const teams = await db
    .collection("team")
    .find({ organizationId: args.orgId }, { session: args.session })
    .project<{ id: string }>({ id: 1 })
    .toArray();
  const joined = await db
    .collection("teamMember")
    .find(
      { userId: args.memberUserId, teamId: { $in: teams.map((team) => team.id) } },
      { session: args.session },
    )
    .toArray();
  const teamIds = [...new Set(joined.map((member) => member.teamId as string))];
  const rotated: string[] = [];
  for (const teamId of teamIds) {
    const version = await removeTeamMemberWithRotation({
      orgId: args.orgId,
      teamId,
      memberUserId: args.memberUserId,
      rotationGrants:
        args.teamRotations.find((rotation) => rotation.teamId === teamId)?.rotationGrants ?? [],
      actorAccountId: args.actorAccountId,
      session: args.session,
    });
    if (version) rotated.push(teamId);
  }
  return rotated;
}
