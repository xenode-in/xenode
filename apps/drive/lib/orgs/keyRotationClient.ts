"use client";

import type { KemPublicKey } from "@xenode/crypto-core";
import { generateOrgSpaceKey, wrapSpaceKey } from "@/lib/orgs/spaceKeyClient";

interface RotationPlan {
  teamId: string | null;
  keyVersion: number;
  members: Array<{ userId: string; label: string; publicKey: string | null }>;
}

export interface MemberRotationGrant {
  memberUserId: string;
  wrappedSpaceKey: string;
  keyVersion: number;
}

export interface MemberRotation {
  /** Grants for the organization key, or for the team when `teamId` was given. */
  rotationGrants: MemberRotationGrant[];
  /** One entry per team the member also leaves. */
  teamRotations: Array<{ teamId: string; rotationGrants: MemberRotationGrant[] }>;
}

async function sealNewKey(plan: RotationPlan, self: { userId: string; publicKey: KemPublicKey }) {
  const keyVersion = plan.keyVersion + 1;
  const rawSpaceKey = generateOrgSpaceKey();
  try {
    return await Promise.all(
      plan.members.map(async (member) => {
        // Our own key comes from the unlocked Vault, not from the server.
        const recipient = member.userId === self.userId ? self.publicKey : member.publicKey;
        if (!recipient) {
          throw new Error(`${member.label} has not finished setting up encryption yet`);
        }
        return {
          memberUserId: member.userId,
          wrappedSpaceKey: await wrapSpaceKey({ rawSpaceKey, recipient, keyVersion }),
          keyVersion,
        };
      }),
    );
  } finally {
    rawSpaceKey.fill(0);
  }
}

/**
 * New keys for everyone who stays when a member leaves an organization, or
 * just one team. Keys are generated and sealed here; the server stores only
 * the sealed copies.
 */
export async function buildMemberRotation(args: {
  orgId: string;
  memberUserId: string;
  teamId?: string;
  self: { userId: string; publicKey: KemPublicKey };
}): Promise<MemberRotation> {
  const query = args.teamId ? `?teamId=${encodeURIComponent(args.teamId)}` : "";
  const response = await fetch(
    `/api/orgs/${args.orgId}/members/${encodeURIComponent(args.memberUserId)}/rotation${query}`,
    { cache: "no-store" },
  );
  const body = (await response.json().catch(() => ({}))) as {
    rotations?: RotationPlan[];
    error?: string;
  };
  if (!response.ok || !body.rotations) {
    throw new Error(body.error ?? "Could not prepare new encryption keys");
  }

  const result: MemberRotation = { rotationGrants: [], teamRotations: [] };
  for (const plan of body.rotations) {
    const grants = await sealNewKey(plan, args.self);
    if (plan.teamId === (args.teamId ?? null)) result.rotationGrants = grants;
    else if (plan.teamId) result.teamRotations.push({ teamId: plan.teamId, rotationGrants: grants });
  }
  return result;
}
