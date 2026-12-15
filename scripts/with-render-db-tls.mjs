// Render's internal connection string does not include sslmode=require.
// InviteFlow requires TLS even for internal database connections.
// Never log the connection URL or include it in exception messages.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function requireDatabaseTls(input) {
  if (!input) throw new Error('DATABASE_URL is required');
  let url;
  try { url = new URL(input); }
  catch { throw new Error('DATABASE_URL must be a valid PostgreSQL URL'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
    throw new Error('DATABASE_URL must use PostgreSQL');
  }
  url.searchParams.set('sslmode', 'require');
  return url.toString();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [command, ...args] = process.argv.slice(2);
  if (!command) throw new Error('Child command required');
  const child = spawn(command, args, {
    env: { ...process.env, DATABASE_URL: requireDatabaseTls(process.env.DATABASE_URL) },
    stdio: 'inherit',
  });
  process.on('SIGTERM', () => child.kill('SIGTERM'));
  process.on('SIGINT', () => child.kill('SIGINT'));
  child.on('error', () => { process.exitCode = 1; });
  child.on('exit', (code, signal) => { process.exitCode = signal ? 1 : code ?? 1; });
}
