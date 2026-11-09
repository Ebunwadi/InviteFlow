import { AuthForm } from '@/components/auth-form';

/** Next.js 16 searchParams is asynchronous; pass simple data to the client form. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>;
}) {
  const { reason } = await searchParams;
  return <AuthForm mode="login" expired={reason === 'session-expired'} />;
}
