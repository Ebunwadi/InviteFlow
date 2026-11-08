import { BadRequestException } from '@nestjs/common';
import { assertTimeZone, instant, titleSlug, validateWindow } from './event-validation';

describe('Event validation', () => {
  it('accepts IANA timezones and rejects invalid values', () => {
    expect(() => assertTimeZone('Africa/Lusaka')).not.toThrow();
    expect(() => assertTimeZone('The Moon')).toThrow(BadRequestException);
  });
  it('requires an explicit UTC offset to avoid server-local dates', () => {
    expect(instant('2027-04-10T14:00:00+02:00').toISOString()).toBe('2027-04-10T12:00:00.000Z');
    expect(() => instant('2027-04-10T14:00:00')).toThrow(BadRequestException);
  });
  it('rejects sessions ending before they start', () => {
    expect(() => validateWindow(new Date('2027-05-01T12:00:00Z'), new Date('2027-05-01T11:00:00Z'))).toThrow(BadRequestException);
  });
  it('creates URL-friendly slug segments', () => {
    expect(titleSlug('  A Beautiful Wedding! ')).toBe('a-beautiful-wedding');
  });
});
