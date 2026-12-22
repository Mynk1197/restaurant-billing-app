// Sheet work per action on a realistically full sheet (3,000 bills over 90
// days, ~33/day). Reports spreadsheet service calls and cells read -- on real
// Apps Script, reading/writing the sheet is the dominant cost after the
// fixed ~2s per-request overhead. Use it to check a change doesn't make an
// action read or write more than it needs to.
// Usage: node backend/perf.js [path/to/Code.gs]
'use strict';
const path = require('path');
const { loadBackend } = require('./gas-mock');
const file = process.argv[2] || path.join(__dirname, '../../apps-script/Code.gs');
const fakeNow = new Date('2026-12-22T08:30:00.000Z');
const env = loadBackend(file, { now: () => fakeNow });
env.sheets.get('Staff').appendRow(['staff@example.com', 'Priya']);
let r = env.call({ action: 'login', idToken: 'test:staff@example.com' });
const token = r.json.data.sessionToken || 'test:staff@example.com';
const call = (p) => env.call({ idToken: token, ...p });

for (let i = 0; i < 40; i++) call({ action: 'saveDish', dish: JSON.stringify({ Name: 'Dish ' + i, Category: 'Side Dish', Price: 100 + i }) });

// Seed 3000 bills directly into the sheet, oldest first (as the app appends them).
const bills = env.sheets.get('Bills');
const N = 3000;
const items = JSON.stringify([{ dishId: 'D1', name: 'Dish 1', category: 'Side Dish', price: 101, qty: 2, lineTotal: 202 }, { dishId: 'D2', name: 'Dish 2', category: 'Side Dish', price: 102, qty: 1, lineTotal: 102 }]);
for (let i = 0; i < N; i++) {
  const t = new Date(fakeNow.getTime() - (N - 1 - i) * (90 * 86400000 / N));
  bills.rows.push([i + 1, t.toISOString(), 'Cust ' + i, '98765' + String(10000 + i).slice(-5), 304, 0, 7.6, 7.6, 319.2, 'Cash', items, 'Active', '', '', '']);
  bills.formats.push([]);
}
call({ action: 'saveSettings', settings: JSON.stringify({ NextBillNumber: String(N + 1) }) });
const settingsRows = env.sheets.get('Settings').rows;
const nb = settingsRows.find((x) => x[0] === 'NextBillNumber'); nb[1] = String(N + 1);

const rows = [];
function measure(label, params) {
  const res = call(params);
  if (!res.json.ok) throw new Error(label + ': ' + res.json.error);
  const c = res.counts;
  const calls = Object.entries(c).filter(([k]) => !['cellsRead', 'cache.get', 'cache.put', 'props.get', 'props.set'].includes(k)).reduce((s, [, v]) => s + v, 0);
  rows.push({ label, calls, cellsRead: c.cellsRead || 0, fetches: c['UrlFetchApp.fetch'] || 0, bytes: JSON.stringify(res.json).length });
  return res.json.data;
}

measure('History: today', { action: 'getBills', dateFrom: '2026-12-22', dateTo: '2026-12-22', includeVoided: 'false' });
measure('History: last 7 days', { action: 'getBills', dateFrom: '2026-12-16', dateTo: '2026-12-22', includeVoided: 'false' });
measure('Bill view: open bill #1500', { action: 'getBill', billNo: '1500' });
measure('Reports: today', { action: 'getReports', dateFrom: '2026-12-22', dateTo: '2026-12-22' });
measure('Reports: this month', { action: 'getReports', dateFrom: '2026-12-01', dateTo: '2026-12-22' });
measure('Void bill #2990', { action: 'voidBill', billNo: '2990', reason: 'test' });
measure('Create counter bill', { action: 'createBill', customerName: 'A', customerPhone: '9876543210', items, discount: '0', paymentMethod: 'Cash' });
const o = measure('Table: first autosave', { action: 'saveOrder', tableNumber: '2', customerName: '', customerPhone: '', paymentMethod: 'Cash', discount: '0', items });
measure('Table: later autosave', { action: 'saveOrder', orderId: o.orderId, tableNumber: '2', customerName: 'B', customerPhone: '9876543210', paymentMethod: 'Cash', discount: '0', items });
measure('Table: finalize (one call, saves + bills)', { action: 'finalizeOrder', orderId: o.orderId, tableNumber: '2', customerName: 'B', customerPhone: '9876543210', paymentMethod: 'Cash', discount: '0', items });
measure('Menu: edit dish', { action: 'saveDish', dish: JSON.stringify({ Id: env.sheets.get('Dishes').rows[3][0], Price: 150 }) });
measure('Billing screen load (dishes+settings)', { action: 'getMenuAndSettings' });
measure('Tables screen load', { action: 'getTables' });

// Auth cost once the 5-minute verification cache has expired.
env.cache.clear();
measure('Any call after auth cache expiry', { action: 'getSettings' });

console.table(rows);
