/**
 * Export rows to CSV (UTF-8 BOM so Microsoft Excel opens Vietnamese cleanly)
 * or copy TSV for one-click paste into Google Sheets.
 */
export function buildCsvContent(rows: Record<string, unknown>[], columns?: string[]): string {
  if (rows.length === 0) return '';
  const keys = columns && columns.length > 0 ? columns : Object.keys(rows[0]);
  const escapeCell = (val: unknown) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const header = keys.map(escapeCell).join(',');
  const body = rows.map((r) => keys.map((k) => escapeCell(r[k])).join(',')).join('\r\n');
  return `\uFEFF${header}\r\n${body}`;
}

export function downloadCsvFile(filename: string, rows: Record<string, unknown>[], columns?: string[]): void {
  const csv = buildCsvContent(rows, columns);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function copyRowsForGoogleSheets(rows: Record<string, unknown>[], columns?: string[]): Promise<number> {
  if (rows.length === 0) return 0;
  const keys = columns && columns.length > 0 ? columns : Object.keys(rows[0]);
  const tsv = [
    keys.join('\t'),
    ...rows.map((r) => keys.map((k) => String(r[k] ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t')),
  ].join('\n');
  await navigator.clipboard.writeText(tsv);
  return rows.length;
}
