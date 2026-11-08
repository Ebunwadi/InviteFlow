import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'InviteFlow — Beautiful celebrations begin here',
  description: 'Personalised digital invitations and effortless RSVP management.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
