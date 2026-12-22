import { PageHeader } from "@xenode/ui";
import { AccountShell } from "@/components/AccountShell";
import { ProfileForm } from "@/components/ProfileForm";
import { generateAvatarBatch } from "@/components/onboarding/avatars";
import { loadProfile } from "@/lib/hub-data";
import { requireUnlockedAccountsPageSession } from "@/lib/session";

export default async function ProfilePage() {
  const session = await requireUnlockedAccountsPageSession("/profile");
  const profile = await loadProfile(session.user.id);
  return (
    <AccountShell user={session.user}>
      <PageHeader title="Profile" description="How you appear in Drive, Photos and shared files." />
      <ProfileForm initialProfile={profile} initialAvatars={generateAvatarBatch()} />
    </AccountShell>
  );
}
