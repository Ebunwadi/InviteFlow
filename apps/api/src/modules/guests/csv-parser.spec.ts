import { BadRequestException } from '@nestjs/common';
import { parseGuestCsv } from './csv-parser';

describe('guest CSV parsing', () => {
  it('groups repeated party rows and parses quoted CSV fields', () => {
    const csv = [
      'party,guest,seats,phone,email',
      '"The, Okafor Family","Ada, Okafor",3,+2348012345678,ada@example.com',
      '"The, Okafor Family",Chidi Okafor,3,+2348012345678,ada@example.com',
    ].join('\r\n');
    expect(parseGuestCsv(csv)).toEqual([{
      label: 'The, Okafor Family',
      guestNames: ['Ada, Okafor', 'Chidi Okafor'],
      allowedSeats: 3, contactPhone: '+2348012345678',
      contactEmail: 'ada@example.com',
    }]);
  });

  it('rejects invalid headers, malformed rows and unclosed quoted fields', () => {
    expect(() => parseGuestCsv('wrong,guest,seats,phone,email\nA,B,1,,')).toThrow(BadRequestException);
    expect(() => parseGuestCsv('party,guest,seats,phone,email\n"A,B,1,,')).toThrow(BadRequestException);
    expect(() => parseGuestCsv('party,guest,seats,phone,email\nA,B,1,')).toThrow(BadRequestException);
  });

  it('rejects excessive named guests and conflicting party details', () => {
    expect(() => parseGuestCsv('party,guest,seats,phone,email\nFamily,Ada,1,,\nFamily,Chidi,1,,'))
      .toThrow(/More named guests/);
    expect(() => parseGuestCsv('party,guest,seats,phone,email\nFamily,Ada,2,,\nFamily,Chidi,3,,'))
      .toThrow(/Conflicting party/);
  });
});
