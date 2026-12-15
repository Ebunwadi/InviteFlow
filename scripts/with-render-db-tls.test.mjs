import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { requireDatabaseTls } from './with-render-db-tls.mjs';

test('upgrades private Render URL to require TLS', () => {
  const result = new URL(requireDatabaseTls('postgres://user:pw@internal-db:5432/inviteflow'));
  assert.equal(result.searchParams.get('sslmode'), 'require');
  assert.equal(result.hostname, 'internal-db');
});

test('preserves existing query parameters', () => {
  const result = new URL(requireDatabaseTls(
    'postgres://u:p@internal-db/inviteflow?schema=public&sslmode=disable'));
  assert.equal(result.searchParams.get('schema'), 'public');
  assert.equal(result.searchParams.get('sslmode'), 'require');
});

test('rejects invalid connection details without exposing secrets', () => {
  assert.throws(() => requireDatabaseTls(''), /DATABASE_URL/);
  assert.throws(() => requireDatabaseTls('https://example.com'), /PostgreSQL/);
});
