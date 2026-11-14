import type { Metadata } from 'next';
import { GuestNotificationAction } from '@/components/guest-notification-action';

export const metadata: Metadata = {
  title: 'Confirm guest email preferences | InviteFlow',
  robots: { index: false, follow: false, nocache: true },
};
export default function ConfirmGuestEmailPage() {
  return <GuestNotificationAction purpose="confirm"/>;
}
