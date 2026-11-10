import type { Metadata } from 'next';
import { PublicInvitationPage } from '@/components/public-invitation';

export const metadata: Metadata = {
  title: 'Your private invitation | InviteFlow',
  robots: { index: false, follow: false, nocache: true },
};

export default async function GuestInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <PublicInvitationPage token={token}/>;
}
