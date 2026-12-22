import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DELETE as memberDELETE } from "@/app/api/orgs/[orgId]/members/[memberUserId]/route";
import { getServerSession } from "@/lib/auth/session";
import Bucket from "@/models/Bucket";
import { createTestProductKey, SpaceProductKey } from "@/tests/helpers/spaceProductKeys";
import { organizationSpaceId, teamSpaceId } from "@xenode/spaces/ids";
import { ensureOrganizationSpace, ensureTeamSpace } from "@xenode/spaces/repository";
import { ProductSession, UserVault } from "@xenode/database";
import { GET as rotationGET } from "@/app/api/orgs/[orgId]/members/[memberUserId]/rotation/route";

const mockedGetServerSession = vi.mocked(getServerSession);

function mockSession(userId = "owner_1") {
  mockedGetServerSession.mockResolvedValue({
    user: {
      id: userId,
      email: `${userId}@example.com`,
      name: `User ${userId}`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    session: {
      id: `session-${userId}`,
      userId,
      token: `token-${userId}`,
      createdAt: new Date(),
      updatedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      activeOrganizationId: "org_1",
    },
  } as unknown as Awaited<ReturnType<typeof getServerSession>>);
}

async function createOrg() {
  await Bucket.db.collection("organization").insertOne({
    id: "org_1",
    name: "Acme",
    slug: "acme",
    logo: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await ensureOrganizationSpace({
    accountId: "owner_1",
    organizationId: "org_1",
  });
}

async function addMember(userId: string, role = "member") {
  await Bucket.db.collection("member").insertOne({
    id: `mem_${userId}`,
    userId,
    organizationId: "org_1",
    role,
    createdAt: new Date(),
  });
}

/** The Drive product session where the active organization actually lives. */
async function addSession(userId: string) {
  await ProductSession.create({
    sessionId: `session-${userId}`,
    accountId: userId,
    productId: "drive",
    issuerSessionId: `issuer-${userId}`,
    clientId: "drive",
    authenticatedAt: new Date(),
    sessionVersion: 1,
    expiresAt: new Date(Date.now() + 60_000),
    activeOrganizationId: "org_1",
  });
}

async function addProductKey(userId: string, keyVersion = 1) {
  await createTestProductKey({
    spaceId: organizationSpaceId("org_1"),
    memberAccountId: userId,
    wrappedKey: `wrapped-${userId}-v${keyVersion}`,
    keyVersion,
    createdByAccountId: "owner_1",
    rotationReason: "initial",
  });
}

function params(memberUserId = "user_1") {
  return { params: Promise.resolve({ orgId: "org_1", memberUserId }) };
}

function deleteRequest(body: unknown = {}) {
  return new NextRequest("http://localhost/api/orgs/org_1/members/user_1", {
    method: "DELETE",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

describe("organization member removal", () => {
  afterEach(() => {
    delete process.env.ORGS_ENABLED;
    delete process.env.NEXT_PUBLIC_ORGS_ENABLED;
    mockedGetServerSession.mockReset();
  });

  it("requires admins to remove members", async () => {
    process.env.ORGS_ENABLED = "true";
    mockSession("member_1");
    await createOrg();
    await addMember("member_1", "member");
    await addMember("user_1", "member");

    const response = await memberDELETE(deleteRequest(), params("user_1"));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: "Forbidden",
      code: "organization_admin_required",
    });
  });

  it("fails closed when removing a key-bearing member without rotation grants", async () => {
    process.env.ORGS_ENABLED = "true";
    mockSession("owner_1");
    await createOrg();
    await addMember("owner_1", "owner");
    await addMember("user_1", "member");
    await addProductKey("owner_1", 1);
    await addProductKey("user_1", 1);

    const response = await memberDELETE(deleteRequest(), params("user_1"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Removing this member requires a rotated space key for remaining members",
      code: "space_key_rotation_required",
    });
    expect(await Bucket.db.collection("member").countDocuments()).toBe(2);
    expect(await SpaceProductKey.countDocuments({ status: "revoked" })).toBe(0);
  });

  it("removes a member, revokes old grants, and stores rotated grants", async () => {
    process.env.ORGS_ENABLED = "true";
    mockSession("owner_1");
    await createOrg();
    await addMember("owner_1", "owner");
    await addMember("admin_1", "admin");
    await addMember("user_1", "member");
    await addMember("guest_1", "guest");
    await addProductKey("owner_1", 1);
    await addProductKey("admin_1", 1);
    await addProductKey("user_1", 1);
    await addSession("user_1");
    // A key-ready invitation never received the version this removal issues.
    await Bucket.db.collection("invitation").insertOne({
      id: "inv_ready",
      organizationId: "org_1",
      email: "invitee@example.com",
      role: "member",
      status: "pending",
      recipientUserId: "invitee_1",
      productKeyReady: true,
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });
    await createTestProductKey({
      spaceId: organizationSpaceId("org_1"),
      memberAccountId: "invitee_1",
      wrappedKey: "wrapped-invitee-v1",
      status: "pending",
    });
    await Bucket.db.collection("team").insertOne({
      id: "team_1",
      organizationId: "org_1",
      name: "Design",
      createdAt: new Date(),
    });
    await ensureTeamSpace({ accountId: "owner_1", organizationId: "org_1", teamId: "team_1" });
    await Bucket.db.collection("teamMember").insertOne({
      userId: "user_1",
      teamId: "team_1",
      createdAt: new Date(),
    });

    const response = await memberDELETE(
      deleteRequest({
        rotationGrants: [
          {
            memberUserId: "owner_1",
            wrappedSpaceKey: "rotated-owner",
            keyVersion: 2,
          },
          {
            memberUserId: "admin_1",
            wrappedSpaceKey: "rotated-admin",
            keyVersion: 2,
          },
        ],
      }),
      params("user_1"),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      removedMemberUserId: "user_1",
      rotated: true,
      keyVersion: 2,
    });
    expect(await Bucket.db.collection("member").countDocuments({
      organizationId: "org_1",
      userId: "user_1",
    })).toBe(0);
    expect(await Bucket.db.collection("teamMember").countDocuments()).toBe(0);
    // Removal ends the member's product sessions outright.
    const removedSession = await ProductSession.findOne({ sessionId: "session-user_1" }).lean();
    expect(removedSession?.revokedAt).toBeInstanceOf(Date);
    expect(await SpaceProductKey.countDocuments({
      spaceId: organizationSpaceId("org_1"),
      memberAccountId: "user_1",
      status: "revoked",
    })).toBe(1);
    expect(await SpaceProductKey.countDocuments({
      spaceId: organizationSpaceId("org_1"),
      keyVersion: 2,
      status: "active",
    })).toBe(2);
    // Remaining members keep v1: content written before the rotation keeps
    // its spaceKeyVersion and must stay readable.
    expect(await SpaceProductKey.countDocuments({
      spaceId: organizationSpaceId("org_1"),
      memberAccountId: { $in: ["owner_1", "admin_1"] },
      keyVersion: 1,
      status: "active",
    })).toBe(2);
    expect((await Bucket.db.collection("invitation").findOne({ id: "inv_ready" }))?.productKeyReady).toBe(false);
    expect(await SpaceProductKey.countDocuments({ memberAccountId: "invitee_1", status: "revoked" })).toBe(1);
  });

  /** owner_1, admin_1 and user_1 share team_1; only user_1 is in team_solo. */
  async function createTeams() {
    for (const [id, users] of [["team_1", ["owner_1", "admin_1", "user_1"]], ["team_solo", ["user_1"]]] as const) {
      await Bucket.db.collection("team").insertOne({ id, organizationId: "org_1", name: id, createdAt: new Date() });
      await ensureTeamSpace({ accountId: "owner_1", organizationId: "org_1", teamId: id });
      for (const userId of users) {
        await Bucket.db.collection("teamMember").insertOne({ userId, teamId: id, createdAt: new Date() });
        await createTestProductKey({
          spaceId: teamSpaceId("org_1", id), memberAccountId: userId,
          wrappedKey: `${id}-${userId}-v1`, keyVersion: 1, createdByAccountId: "owner_1",
        });
      }
    }
  }

  async function createKeyedOrg() {
    process.env.ORGS_ENABLED = "true";
    mockSession("owner_1");
    await createOrg();
    await addMember("owner_1", "owner");
    await addMember("admin_1", "admin");
    await addMember("user_1", "member");
    for (const userId of ["owner_1", "admin_1", "user_1"]) await addProductKey(userId, 1);
    await createTeams();
  }

  const grants = (label: string, keyVersion = 2) => ["owner_1", "admin_1"].map((memberUserId) => ({
    memberUserId, wrappedSpaceKey: `${label}-${memberUserId}-v${keyVersion}`, keyVersion,
  }));

  it("refuses to leave a team key unrotated when a member leaves the organization", async () => {
    await createKeyedOrg();
    for (const teamRotations of [
      undefined,
      [{ teamId: "team_1", rotationGrants: grants("team").slice(0, 1) }],
      [{ teamId: "team_1", rotationGrants: grants("team", 1) }],
      [{ teamId: "team_other", rotationGrants: grants("team") }],
    ]) {
      const response = await memberDELETE(
        deleteRequest({ rotationGrants: grants("org"), teamRotations }), params("user_1"));
      expect(response.status).toBe(400);
    }
    // The whole removal rolled back, the organization rotation included.
    expect(await Bucket.db.collection("member").countDocuments({ userId: "user_1" })).toBe(1);
    expect(await Bucket.db.collection("teamMember").countDocuments({ userId: "user_1" })).toBe(2);
    expect(await SpaceProductKey.countDocuments({ keyVersion: 2 })).toBe(0);
    expect(await SpaceProductKey.countDocuments({ status: "revoked" })).toBe(0);
  });

  it("rotates the key of every team the removed member shared", async () => {
    await createKeyedOrg();
    const response = await memberDELETE(deleteRequest({
      rotationGrants: grants("org"),
      teamRotations: [{ teamId: "team_1", rotationGrants: grants("team") }],
    }), params("user_1"));
    expect(response.status).toBe(200);
    // Nobody is left in team_solo, so there is no key to issue there.
    expect((await response.json()).rotatedTeamIds).toEqual(["team_1"]);
    const teamKeys = { spaceId: teamSpaceId("org_1", "team_1") as string, status: "active" as const };
    expect(await SpaceProductKey.countDocuments({ ...teamKeys, keyVersion: 2 })).toBe(2);
    expect(await SpaceProductKey.countDocuments({ ...teamKeys, keyVersion: 1 })).toBe(2);
    expect(await SpaceProductKey.countDocuments({ memberAccountId: "user_1", status: { $ne: "revoked" } })).toBe(0);
    expect(await Bucket.db.collection("teamMember").countDocuments({ userId: "user_1" })).toBe(0);
  });

  it("gives an admin the public keys and versions a rotation needs", async () => {
    await createKeyedOrg();
    await UserVault.collection.insertOne({ accountId: "admin_1", sharingPublicKey: "public-admin" } as never);
    const url = "http://localhost/api/orgs/org_1/members/user_1/rotation";
    const response = await rotationGET(new NextRequest(url), params("user_1"));
    expect(response.status).toBe(200);
    const { rotations } = await response.json();
    expect(rotations.map((entry: { teamId: string | null }) => entry.teamId)).toEqual([null, "team_1"]);
    for (const entry of rotations) {
      expect(entry.keyVersion).toBe(1);
      expect(entry.members).toEqual([
        { userId: "owner_1", label: "owner_1", publicKey: null },
        { userId: "admin_1", label: "admin_1", publicKey: "public-admin" },
      ]);
    }
    const team = await rotationGET(new NextRequest(`${url}?teamId=team_1`), params("user_1"));
    expect((await team.json()).rotations.map((entry: { teamId: string }) => entry.teamId)).toEqual(["team_1"]);

    mockSession("user_1");
    expect((await rotationGET(new NextRequest(url), params("admin_1"))).status).toBe(403);
  });

  it("removes guests without requiring key rotation", async () => {
    process.env.ORGS_ENABLED = "true";
    mockSession("admin_1");
    await createOrg();
    await addMember("owner_1", "owner");
    await addMember("admin_1", "admin");
    await addMember("guest_1", "guest");

    const response = await memberDELETE(deleteRequest(), params("guest_1"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.rotated).toBe(false);
    expect(await Bucket.db.collection("member").countDocuments({
      organizationId: "org_1",
      userId: "guest_1",
    })).toBe(0);
  });

  it("does not remove the last owner", async () => {
    process.env.ORGS_ENABLED = "true";
    mockSession("owner_1");
    await createOrg();
    await addMember("owner_1", "owner");
    await addMember("admin_1", "admin");

    const response = await memberDELETE(deleteRequest(), params("owner_1"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Self-removal is not supported by this endpoint",
      code: "self_removal_not_supported",
    });

    mockSession("admin_1");
    const secondResponse = await memberDELETE(deleteRequest(), params("owner_1"));

    expect(secondResponse.status).toBe(403);
    await expect(secondResponse.json()).resolves.toEqual({
      error: "Forbidden",
      code: "organization_owner_required",
    });
  });
});
