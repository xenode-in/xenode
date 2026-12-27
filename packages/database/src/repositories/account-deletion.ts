import { connectDatabase, getDatabase } from "../connection";
import { deleteAccountIdentity } from "./accounts";
import { beginPersonalRetirement } from "./drive-retirement";
import { DriveUploadCommitError } from "./drive-uploads";

/** Subscription states in which the payment provider can still take money. */
const CHARGEABLE_SUBSCRIPTIONS = [
  "authenticated",
  "active",
  "pending",
  "halted",
  "past_due",
  "paused",
];

/**
 * Delete an account: close its personal Space, end everything it shared, then
 * remove its identity and Vault. The encrypted files become unreadable at once
 * (their keys go with the Vault) and the purge crons erase the ciphertext.
 * Billing and audit records are retained. Every step is safe to repeat, so a
 * failure part-way is finished by calling this again.
 *
 * Refused with 409 while the account belongs to an organization or a plan
 * would keep charging.
 */
export async function deleteAccount(input: {
  accountId: string;
  /** Runs once deletion can no longer be refused, while sessions still exist. */
  onAccepted?: () => Promise<unknown>;
}): Promise<void> {
  await connectDatabase();
  const db = getDatabase();
  const chargeable = await db.collection("subscriptions").countDocuments(
    {
      userId: input.accountId,
      accountId: { $in: [null, input.accountId] },
      status: { $in: CHARGEABLE_SUBSCRIPTIONS },
      cancelAtPeriodEnd: { $ne: true },
    },
    { limit: 1 },
  ) || await db.collection("freefallAccounts").countDocuments(
    { accountId: input.accountId, status: { $in: CHARGEABLE_SUBSCRIPTIONS }, cancelAtEnd: { $ne: true } },
    { limit: 1 },
  );
  if (chargeable) {
    throw new DriveUploadCommitError(409, "active_subscription", "Cancel your paid plan before deleting the account");
  }
  await beginPersonalRetirement({ accountId: input.accountId, includePhotos: true });
  await input.onAccepted?.();
  await Promise.all([
    db.collection("sharelinks").deleteMany({ createdBy: input.accountId }),
    db.collection("directshares").deleteMany({ createdBy: input.accountId }),
    db.collection("albumsharelinks").deleteMany({ createdBy: input.accountId }),
    db.collection("notifications").deleteMany({ userId: input.accountId }),
    db.collection("apikeys").deleteMany({ userId: input.accountId }),
    ...["freefallDevices", "freefallGrants", "freefallUsage", "freefallLogs", "freefallAccounts"].map((name) =>
      db.collection(name).deleteMany({ accountId: input.accountId })),
  ]);
  await deleteAccountIdentity(input.accountId);
}
