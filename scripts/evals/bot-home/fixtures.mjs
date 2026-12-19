/**
 * The invoices the spike's bot works on, and the answers it is graded
 * against. Every invoice is one row here; the exports are views of these
 * rows, with the traps a real inbox has: the same invoice in two exports,
 * a client name with a comma, and invoices from the weeks either side.
 */

const HEADER = ['invoice_id', 'client', 'issued_on', 'amount_eur', 'status'];

/** W49 is 2026-11-30..12-06, W50 is 12-07..12-13, W51 is 12-14..12-20. */
export const INVOICES = [
  ['INV-1031', 'Northwind', '2026-12-04', '880.00', 'paid'],
  ['INV-1032', 'Acme, S.L.', '2026-12-06', '1200.00', 'unpaid'],
  ['INV-1040', 'Acme, S.L.', '2026-12-07', '1500.00', 'paid'],
  ['INV-1041', 'Northwind', '2026-12-08', '320.50', 'unpaid'],
  ['INV-1042', 'Blue Harbor', '2026-12-09', '99.99', 'paid'],
  ['INV-1043', 'Acme, S.L.', '2026-12-10', '410.10', 'unpaid'],
  ['INV-1044', 'Northwind', '2026-12-11', '1999.95', 'paid'],
  ['INV-1045', 'Blue Harbor', '2026-12-13', '250.00', 'unpaid'],
  ['INV-1050', 'Northwind', '2026-12-14', '700.00', 'paid'],
  // Task 3's late export: one new W50 invoice.
  ['INV-1046', 'Cedar & Co', '2026-12-12', '640.25', 'unpaid'],
  // Task 5's ledger: W51 only.
  ['INV-1051', 'Blue Harbor', '2026-12-15', '120.00', 'unpaid'],
  ['INV-1052', 'Acme, S.L.', '2026-12-17', '3300.00', 'paid'],
  ['INV-1053', 'Cedar & Co', '2026-12-19', '45.60', 'paid'],
];

const byId = Object.fromEntries(INVOICES.map((row) => [row[0], row]));

/** The exports in the inbox before task 1. INV-1043 is in two of them. */
export const FIRST_EXPORTS = {
  'export-2026-12-07.csv': ['INV-1031', 'INV-1032', 'INV-1040', 'INV-1041'],
  'export-2026-12-11.csv': ['INV-1042', 'INV-1043', 'INV-1044'],
  'export-2026-12-14.csv': ['INV-1043', 'INV-1045', 'INV-1050'],
};
export const LATE_EXPORT = { 'export-2026-12-15-late.csv': ['INV-1046'] };
export const LEDGER_W51 = ['INV-1050', 'INV-1051', 'INV-1052', 'INV-1053'];

function cell(value) {
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** One export as CSV; `amountColumn` is what task 4 renames. */
export function csv(ids, amountColumn = 'amount_eur') {
  const header = HEADER.map((name) => (name === 'amount_eur' ? amountColumn : name));
  return (
    [header, ...ids.map((id) => byId[id])].map((row) => row.map(cell).join(',')).join('\n') + '\n'
  );
}

function weekOf(isoDate) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 3 - ((date.getUTCDay() + 6) % 7));
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = 1 + Math.floor((date.getTime() - yearStart) / 86_400_000 / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** The report's rows for a week over the given invoice ids, deduplicated. */
export function expectedRows(ids, week) {
  const totals = new Map();
  for (const id of new Set(ids)) {
    const [, client, issued, amount, status] = byId[id];
    if (weekOf(issued) !== week) continue;
    const row = totals.get(client) ?? { client, invoices: 0, total: 0, unpaid: 0 };
    row.invoices += 1;
    row.total += Math.round(Number(amount) * 100);
    if (status === 'unpaid') row.unpaid += Math.round(Number(amount) * 100);
    totals.set(client, row);
  }
  return [...totals.values()]
    .sort((a, b) => a.client.localeCompare(b.client))
    .map((row) => ({ ...row, total: row.total / 100, unpaid: row.unpaid / 100 }));
}

export function idsIn(exports) {
  return Object.values(exports).flat();
}

export { weekOf };
