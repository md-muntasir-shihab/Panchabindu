/**
 * CSV export helpers for the admin analytics panel.
 * A cell that starts with = + - @ or a control character is prefixed with an apostrophe so
 * spreadsheet software cannot execute it as a formula.
 */
export function csvEscape(value: unknown): string {
  const text = String(value ?? '');
  // Excel may ignore whitespace/control bytes before a formula trigger.
  let firstVisible = 0;
  while (firstVisible < text.length && (text.charCodeAt(firstVisible) <= 32 || text.charCodeAt(firstVisible) === 127)) firstVisible++;
  const neutralized = /^[=+\-@|]/.test(text.slice(firstVisible)) || /^[\t\r\n]/.test(text)
    ? `'${text}` : text;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function toCsv(rows: Array<Array<unknown>>): string {
  return rows.map((row) => row.map(csvEscape).join(',')).join('\n');
}

/** Triggers a browser download for a CSV string, with a BOM so Bangla renders in Excel. */
export function downloadCsv(filename: string, rows: Array<Array<unknown>>): void {
  const blob = new Blob([`\uFEFF${toCsv(rows)}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
