import type { Metadata } from 'next';
import { GuestNotificationAction } from '@/components/guest-notification-action';

export const metadata: Metadata = {
  title: 'Unsubscribe from event emails | InviteFlow',
  robots: { index: false, follow: false, nocache: true },
};
export default function UnsubscribeGuestEmailPage() {
  return <GuestNotificationAction purpose="unsubscribe"/>;
}
