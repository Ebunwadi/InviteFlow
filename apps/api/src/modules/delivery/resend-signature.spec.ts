import { createHmac, randomBytes } from 'node:crypto';
import { verifyResendWebhook } from './resend-signature';

describe('Resend webhook signature verification', () => {
  const secretBytes = randomBytes(32);
  const secret = 'whsec_' + secretBytes.toString('base64');
  const now = Date.parse('2026-12-05T19:00:00.000Z');
  const timestamp = String(Math.floor(now / 1000));
  const body = Buffer.from(JSON.stringify({
    type: 'email.delivered',
    data: { email_id: 'a4bbab2f-092f-4b1c-8ae7-972feab1dc52' },
    created_at: '2026-12-05T18:59:00Z',
  }));
  const id = 'msg_' + randomBytes(12).toString('hex');
  const signature = createHmac('sha256', secretBytes)
    .update(id + '.' + timestamp + '.').update(body).digest('base64');
  const headers = { id, timestamp, signature: 'v1,' + signature };

  it('authenticates the exact signed request body', () => {
    expect(verifyResendWebhook(body, headers, secret, now)).toBe(true);
    expect(verifyResendWebhook(body, {
      ...headers, signature: 'v1,bad',
    }, secret, now)).toBe(false);
    expect(verifyResendWebhook(Buffer.from(body.toString().replace('delivered', 'bounced')),
      headers, secret, now)).toBe(false);
    expect(verifyResendWebhook(body, headers, 'whsec_' +
      randomBytes(32).toString('base64'), now)).toBe(false);
  });

  it('rejects stale timestamps and missing webhook secret', () => {
    expect(verifyResendWebhook(body, headers, secret, now + 10 * 60_000)).toBe(false);
    expect(verifyResendWebhook(body, headers, undefined, now)).toBe(false);
    expect(verifyResendWebhook(Buffer.alloc(0), headers, secret, now)).toBe(false);
  });
});
