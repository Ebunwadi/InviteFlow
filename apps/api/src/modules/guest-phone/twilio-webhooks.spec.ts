import { createHmac } from 'node:crypto';
import {
  safeTwilioForm, twilioWebhookUrl, verifyTwilioWebhook,
} from './twilio-webhook-signature';
import { deliveryStateFromTwilio } from './twilio-webhooks.service';

describe('Sprint 17: signed Twilio callbacks', () => {
  const previous = {
    mode: process.env.PHONE_MESSAGING_MODE,
    token: process.env.TWILIO_AUTH_TOKEN,
    origin: process.env.PUBLIC_WEB_URL,
  };

  beforeAll(() => {
    process.env.PHONE_MESSAGING_MODE = 'twilio';
    process.env.TWILIO_AUTH_TOKEN = 'this-is-a-local-illustrative-test-signing-token';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
  });
  afterAll(() => {
    for (const [name, value] of [
      ['PHONE_MESSAGING_MODE', previous.mode],
      ['TWILIO_AUTH_TOKEN', previous.token],
      ['PUBLIC_WEB_URL', previous.origin],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  function signature(kind: 'status' | 'inbound', data: Record<string, string>) {
    const payload = twilioWebhookUrl(kind) + Object.keys(data).sort()
      .map(k => k + data[k]).join('');
    return createHmac('sha1', process.env.TWILIO_AUTH_TOKEN!)
      .update(payload).digest('base64');
  }

  it('accepts a properly signed form with arbitrary extra provider fields', () => {
    const form = {
      MessageSid: 'SM' + 'a'.repeat(32),
      AccountSid: 'AC' + 'b'.repeat(32),
      MessageStatus: 'delivered', ExtraFutureField: 'supported',
    };
    expect(verifyTwilioWebhook('status', signature('status', form), form)).toBe(true);
    expect(twilioWebhookUrl('status'))
      .toBe('https://inviteflow.example/api/v1/webhooks/twilio/status');
  });

  it('rejects forged, altered, misrouted and malformed callbacks', () => {
    const form = { AccountSid: 'AC' + 'a'.repeat(32), Body: 'STOP' };
    const valid = signature('inbound', form);
    expect(verifyTwilioWebhook('inbound', valid, form)).toBe(true);
    expect(verifyTwilioWebhook('status', valid, form)).toBe(false);
    expect(verifyTwilioWebhook('inbound', valid, { ...form, Body: 'START' })).toBe(false);
    expect(verifyTwilioWebhook('inbound', valid.slice(0, -2) + 'ZZ', form)).toBe(false);
    expect(verifyTwilioWebhook('inbound', undefined, form)).toBe(false);
    expect(verifyTwilioWebhook('inbound', valid, { ...form, Body: ['STOP'] })).toBe(false);
    expect(safeTwilioForm({ AccountSid: {}, Body: 'STOP' })).toBeNull();
    process.env.PHONE_MESSAGING_MODE = 'disabled';
    expect(verifyTwilioWebhook('inbound', valid, form)).toBe(false);
    process.env.PHONE_MESSAGING_MODE = 'twilio';
  });

  it('maps only recognised provider status transitions', () => {
    expect(deliveryStateFromTwilio('queued')).toBe('ACCEPTED');
    expect(deliveryStateFromTwilio('sent')).toBe('SENT');
    expect(deliveryStateFromTwilio('delivered')).toBe('DELIVERED');
    expect(deliveryStateFromTwilio('read')).toBe('READ');
    expect(deliveryStateFromTwilio('undelivered')).toBe('UNDELIVERED');
    expect(deliveryStateFromTwilio('failed')).toBe('FAILED');
    expect(deliveryStateFromTwilio('unrecognised')).toBeNull();
  });
});
