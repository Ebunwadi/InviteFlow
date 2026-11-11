import { ValidationPipe } from '@nestjs/common';
import { CorrectRsvpDto } from './dto/correct-rsvp.dto';

describe('Organiser correction DTO validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: false },
  });
  const valid = {
    requestId: '4cf1f871-35bb-46d4-9f28-3086f1600b64',
    expectedRevision: 0, status: 'DECLINED', attendees: [],
    reason: 'Guest contacted us and changed their attendance.',
  };

  it('accepts reasoned owner corrections and preserves the validated fields', async () => {
    await expect(pipe.transform(valid, { type: 'body', metatype: CorrectRsvpDto }))
      .resolves.toMatchObject(valid);
  });
  it('rejects unrecognised owner IDs and missing or short correction reasons', async () => {
    await expect(pipe.transform({ ...valid, actorId: 'forged' }, {
      type: 'body', metatype: CorrectRsvpDto,
    })).rejects.toThrow();
    await expect(pipe.transform({ ...valid, reason: 'Oops' }, {
      type: 'body', metatype: CorrectRsvpDto,
    })).rejects.toThrow();
  });
});
