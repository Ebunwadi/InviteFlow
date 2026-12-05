import { PhoneProvider, PhoneProviderError } from './phone-provider';

describe('Sprint 16 phone delivery safeguards', () => {
  const provider = new PhoneProvider();
  const previous = {
    mode: process.env.PHONE_MESSAGING_MODE,
    sid: process.env.TWILIO_ACCOUNT_SID,
    auth: process.env.TWILIO_AUTH_TOKEN,
    verify: process.env.TWILIO_VERIFY_SERVICE_SID,
    from: process.env.TWILIO_SMS_FROM,
    url: process.env.PUBLIC_WEB_URL,
  };
  afterEach(() => jest.restoreAllMocks());

  afterAll(() => {
    for (const [key, value] of [
      ['PHONE_MESSAGING_MODE', previous.mode],
      ['TWILIO_ACCOUNT_SID', previous.sid],
      ['TWILIO_AUTH_TOKEN', previous.auth],
      ['TWILIO_VERIFY_SERVICE_SID', previous.verify],
      ['TWILIO_SMS_FROM', previous.from],
      ['PUBLIC_WEB_URL', previous.url],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('disables both channels when no phone provider is configured', async () => {
    process.env.PHONE_MESSAGING_MODE = 'disabled';
    expect(provider.enabled()).toBe(false);
    expect(provider.channels()).toEqual({ sms: false, whatsapp: false });
    await expect(provider.beginVerification('+447700900333'))
      .rejects.toBeInstanceOf(PhoneProviderError);
  });

  it('sets a per-message signed callback and recognises provider opt-outs', async () => {
    process.env.PHONE_MESSAGING_MODE = 'twilio';
    process.env.TWILIO_ACCOUNT_SID = 'AC' + 'a'.repeat(32);
    process.env.TWILIO_AUTH_TOKEN = 'local-unit-test-key';
    process.env.TWILIO_VERIFY_SERVICE_SID = 'VA' + 'b'.repeat(32);
    process.env.TWILIO_SMS_FROM = '+447700900111';
    process.env.PUBLIC_WEB_URL = 'https://inviteflow.example';
    const mockedFetch = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        status: 201, json: async () => ({ sid: 'SM' + 'c'.repeat(32) }),
      } as Response)
      .mockResolvedValueOnce({
        status: 400, json: async () => ({ code: 21610 }),
      } as Response);
    const args = {
      phone: '+447700900333', channel: 'SMS' as const,
      eventName: 'Celebration', sessionName: 'Ceremony',
      code: 'G23456789ABCD', link: 'https://inviteflow.example/invite/private',
    };
    expect(await provider.sendPass(args)).toMatchObject({
      providerId: 'SM' + 'c'.repeat(32),
    });
    const form = mockedFetch.mock.calls[0][1]?.body;
    expect(String(form)).toContain('StatusCallback=https%3A%2F%2Finviteflow.example%2Fapi%2Fv1%2Fwebhooks%2Ftwilio%2Fstatus');
    await expect(provider.sendPass(args)).rejects.toMatchObject({
      httpStatus: 400, message: 'TWILIO_RECIPIENT_OPTED_OUT',
    });
  });

  it('does not send private pass details when messaging is disabled', async () => {
    process.env.PHONE_MESSAGING_MODE = 'disabled';
    await expect(provider.sendPass({
      phone: '+447700900333', channel: 'SMS',
      eventName: 'Celebration', sessionName: 'Ceremony',
      code: 'G23456789ABCD', link: 'https://example.invalid/invite/private',
    })).rejects.toBeInstanceOf(PhoneProviderError);
  });
});
