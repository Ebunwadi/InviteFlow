import { csvCell, rsvpCsv } from './rsvp-csv';

describe('safe organiser CSV exports', () => {
  it('quotes commas, double quotes, embedded newlines and empty values', () => {
    expect(csvCell('Ada, "Bola"\nOkafor')).toBe('"Ada, ""Bola""\nOkafor"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(0)).toBe('"0"');
  });

  it('neutralises Excel/Sheets formula injection, including leading whitespace', () => {
    for (const input of ['=HYPERLINK("https://bad.test")', '+SUM(1,2)', '-1+2',
      '@SUM(2,3)', ' \t=1+1', '\n=1+1']) {
      expect(csvCell(input)).toBe('"' + ("'" + input).replace(/"/g, '""') + '"');
    }
    expect(csvCell('Ada Okafor')).toBe('"Ada Okafor"');
  });

  it('outputs BOM and RFC-style CRLF rows for Excel compatibility', () => {
    expect(rsvpCsv(['Guest', 'RSVP'], [['Ada', 'ATTENDING']]))
      .toBe('\uFEFF"Guest","RSVP"\r\n"Ada","ATTENDING"\r\n');
  });
});
