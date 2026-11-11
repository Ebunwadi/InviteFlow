import { ValidationPipe } from '@nestjs/common';
import { SubmitRsvpDto } from './dto/submit-rsvp.dto';

describe('RSVP request validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: false },
  });

  it('accepts a valid named attendee and a UUID idempotency key', async () => {
    const payload = {
      token: 'a'.repeat(80), submissionId: 'a9ae1efc-8c34-4bdd-9742-6085ba62f3b3',
      expectedRevision: 0, status: 'ATTENDING',
      attendees: [{ guestId: 'a9ae1efc-8c34-4bdd-9742-6085ba62f3b3',
        name: 'Jane Smith', sessionIds: ['a9ae1efc-8c34-4bdd-9742-6085ba62f3b3'] }],
    };
    await expect(pipe.transform(payload, { type: 'body', metatype: SubmitRsvpDto }))
      .resolves.toMatchObject(payload);
  });

  it('rejects unknown properties and invalid nested attendee data', async () => {
    const base = {
      token: 'a'.repeat(80), submissionId: 'a9ae1efc-8c34-4bdd-9742-6085ba62f3b3',
      expectedRevision: 0, status: 'ATTENDING',
    };
    await expect(pipe.transform({ ...base, attendees: [{ name: 'X', sessionIds: ['wrong'] }] },
      { type: 'body', metatype: SubmitRsvpDto })).rejects.toThrow();
    await expect(pipe.transform({ ...base, attendees: [], partyId: 'somebody-else' },
      { type: 'body', metatype: SubmitRsvpDto })).rejects.toThrow();
  });
});
