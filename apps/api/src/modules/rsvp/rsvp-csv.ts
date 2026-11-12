/**
 * CSV files opened in spreadsheet software can execute formulas in cells.
 * Prefix any formula-looking cell with a literal apostrophe, and always quote
 * every field (including values with quotes, commas, newlines and tabs).
 */
export function csvCell(input: unknown): string {
  let value = input === null || input === undefined ? '' : String(input);
  // Only sanitise spreadsheet formula prefixes; preserve the rest of the data.
  if (/^[\s\uFEFF]*[=+\-@]/u.test(value)) value = "'" + value;
  return '"' + value.replace(/"/g, '""') + '"';
}

export function rsvpCsv(headers: string[], rows: unknown[][]): string {
  return '\uFEFF' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
