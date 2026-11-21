import { PhoneProvider, PhoneProviderError } from './phone-provider';

describe('Sprint 16 phone delivery safeguards', () => {
  const provider = new PhoneProvider();
  const previous = process.env.PHONE_MESSAGING_MODE;

  afterAll(() => {
    if (previous === undefined) delete process.env.PHONE_MESSAGING_MODE;
    else process.env.PHONE_MESSAGING_MODE = previous;
  });

  it('disables both channels when no phone provider is configured', async () => {
    process.env.PHONE_MESSAGING_MODE = 'disabled';
    expect(provider.enabled()).toBe(false);
    expect(provider.channels()).toEqual({ sms: false, whatsapp: false });
    await expect(provider.beginVerification('+447700900333'))
      .rejects.toBeInstanceOf(PhoneProviderError);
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
