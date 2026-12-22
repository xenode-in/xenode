import { cookies } from "next/headers";
import {
  connectDatabase,
  getAccountOnboardingReadiness,
  getDatabase,
  getMongoose,
  ProductSession,
} from "@xenode/database";
import { parsePhotosSessionCookie } from "@/lib/product-cookie";

export async function getPhotosProductSession() {
  const value = (await cookies()).get("xenode_photos_session")?.value;
  const credential = value ? await parsePhotosSessionCookie(value) : null;
  if (!credential) return null;
  await connectDatabase();
  const session = await ProductSession.findOne({
    sessionId: credential.sessionId,
    productId: "photos",
    sessionVersion: credential.sessionVersion,
    issuerSessionId: { $type: "string" },
    revokedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!session) return null;
  const readiness = await getAccountOnboardingReadiness(session.accountId);
  return readiness.complete ? session : null;
}

/** Name, email and picture for the account menu. */
export async function getPhotosUser(accountId: string) {
  await connectDatabase();
  const { Types, isValidObjectId } = getMongoose();
  const user = isValidObjectId(accountId)
    ? await getDatabase()
        .collection<{ name?: string; email?: string; image?: string | null }>("user")
        .findOne(
          { _id: new Types.ObjectId(accountId) },
          { projection: { name: 1, email: 1, image: 1 } },
        )
    : null;
  return { name: user?.name ?? "", email: user?.email ?? "", image: user?.image ?? null };
}
