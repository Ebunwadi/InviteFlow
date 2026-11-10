import { BadRequestException } from '@nestjs/common';

export type ImportedParty = {
  label: string; guestNames: string[]; allowedSeats: number;
  contactPhone?: string; contactEmail?: string;
};

/** RFC-4180-style quoted CSV: no executable formula processing or external parser. */
export function parseGuestCsv(text: string): ImportedParty[] {
  if (text.length > 65536) throw new BadRequestException('CSV is limited to 64 KiB');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') {
      if (field.length) throw new BadRequestException('Invalid quoted CSV field');
      quoted = true;
    } else if (ch === ',') {
      row.push(field.trim()); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim()); field = '';
      if (row.some(value => value)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
    if (rows.length > 201) throw new BadRequestException('Import at most 200 guest rows');
  }
  if (quoted) throw new BadRequestException('Unclosed quoted field in CSV');
  row.push(field.trim());
  if (row.some(value => value)) rows.push(row);
  if (rows.length < 2) throw new BadRequestException('CSV needs a header and at least one guest');
  const header = rows.shift()!.map(item => item.toLowerCase().replace(/^\uFEFF/, ''));
  const required = ['party', 'guest', 'seats', 'phone', 'email'];
  if (header.length !== required.length || header.some((h, i) => h !== required[i])) {
    throw new BadRequestException('CSV headers must be: party,guest,seats,phone,email');
  }

  const parties = new Map<string, ImportedParty>();
  for (let i = 0; i < rows.length; i++) {
    const values = rows[i];
    if (values.length !== 5) throw new BadRequestException('CSV row ' + (i + 2) + ' has the wrong number of fields');
    const [label, guest, count, phone, email] = values;
    const seats = Number(count);
    if (!label || label.length > 160 || !guest || guest.length > 160 ||
        !/^\d+$/.test(count) || !Number.isInteger(seats) || seats < 1 || seats > 20 ||
        phone.length > 32 || email.length > 320) {
      throw new BadRequestException('Invalid guest/party details on CSV row ' + (i + 2));
    }
    const id = label.toLocaleLowerCase('en');
    const existing = parties.get(id);
    if (existing) {
      if (existing.allowedSeats !== seats ||
          (existing.contactPhone ?? '') !== phone ||
          (existing.contactEmail ?? '') !== email) {
        throw new BadRequestException('Conflicting party details on CSV row ' + (i + 2));
      }
      existing.guestNames.push(guest);
      if (existing.guestNames.length > seats) {
        throw new BadRequestException('More named guests than allowed seats for ' + label);
      }
    } else {
      parties.set(id, { label, guestNames: [guest], allowedSeats: seats,
        contactPhone: phone || undefined, contactEmail: email || undefined });
    }
  }
  if (parties.size > 100) throw new BadRequestException('Import at most 100 parties at once');
  return [...parties.values()];
}
