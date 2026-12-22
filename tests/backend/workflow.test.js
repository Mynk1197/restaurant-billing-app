// Walks through every backend action the way the app uses them, running
// the real apps-script/Code.gs against an in-memory sheet (gas-mock.js).
// Usage: node backend/workflow.test.js [path/to/Code.gs]
// The path defaults to this repo's apps-script/Code.gs; pass another (e.g.
// an older version from git) to compare. Checks that need actions newer
// code added only run when the backend issues session tokens.
'use strict';
const path = require('path');
const { loadBackend } = require('./gas-mock');
const file = process.argv[2] || path.join(__dirname, '../../apps-script/Code.gs');

let failures = 0;
const results = [];
function check(name, cond, detail) {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail !== undefined ? '  -> ' + JSON.stringify(detail) : ''}`);
  if (!cond) failures++;
}

// 2026-12-22 14:00 IST
let fakeNow = new Date('2026-12-22T08:30:00.000Z');
const env = loadBackend(file, { now: () => fakeNow });
env.sheets.get('Staff').appendRow(['staff@example.com', 'Priya']);
env.sheets.get('Staff').appendRow(['Owner@Example.com ', 'Owner']); // mixed case + trailing space, as typed by hand

// ---- login ----
let r = env.call({ action: 'login', idToken: 'test:staff@example.com' });
check('login: staff email accepted', r.json.ok && r.json.data.name === 'Priya', r.json);
const token = (r.json.data && r.json.data.sessionToken) || 'test:staff@example.com';
const sessionMode = !!(r.json.data && r.json.data.sessionToken);

r = env.call({ action: 'login', idToken: 'test:owner@example.com' });
check('login: sheet email with stray space/case still accepted', r.json.ok, r.json);
r = env.call({ action: 'login', idToken: 'test:intruder@example.com' });
check('login: non-staff email rejected', !r.json.ok && /Not authorized/.test(r.json.error), r.json);
r = env.call({ action: 'getDishes', idToken: 'garbage' });
check('auth: garbage token rejected', !r.json.ok, r.json);

const call = (p) => env.call({ idToken: token, ...p });

// ---- settings ----
r = call({ action: 'saveSettings', settings: JSON.stringify({ RestaurantName: 'Spice Hub', Address: 'MG Road', Phone: '0987654321', SGSTRate: '2.5', CGSTRate: '2.5', TableCount: '8' }) });
check('settings: saved', r.json.ok, r.json);
check('settings: phone with leading 0 kept as text', r.json.data && r.json.data.Phone === '0987654321', r.json.data && r.json.data.Phone);

// ---- menu ----
const dishIds = [];
for (const [n, c, p] of [['Paneer Tikka', 'Starter (Veg)', 220], ['Dal Makhani', 'Main Course (Veg)', 260], ['Butter Naan', 'Side Dish', 45], ['Lassi', 'Beverage', 80], ['Gulab Jamun', 'Dessert', 90]]) {
  r = call({ action: 'saveDish', dish: JSON.stringify({ Name: n, Category: c, Price: p }) });
  check(`menu: add ${n}`, r.json.ok && r.json.data.id, r.json);
  dishIds.push(r.json.data && r.json.data.id);
}
r = call({ action: 'saveDish', dish: JSON.stringify({ Id: dishIds[0], Name: 'Paneer Tikka', Category: 'Starter (Veg)', Price: 240, Active: 'Y' }) });
check('menu: edit price', r.json.ok, r.json);
r = call({ action: 'saveDish', dish: JSON.stringify({ Id: dishIds[4], Active: 'N' }) });
check('menu: deactivate', r.json.ok, r.json);
r = call({ action: 'getDishes', activeOnly: 'true' });
check('menu: active-only list hides deactivated dish', r.json.ok && r.json.data.length === 4 && !r.json.data.some((d) => d.Name === 'Gulab Jamun'), r.json.data && r.json.data.map((d) => d.Name));
check('menu: edited price stored', r.json.data.find((d) => d.Id === dishIds[0]).Price === 240);
r = call({ action: 'getDishes', activeOnly: 'false' });
check('menu: full list has 5', r.json.data.length === 5);

// ---- counter billing ----
const item = (i, qty) => ({ dishId: dishIds[i], name: ['Paneer Tikka', 'Dal Makhani', 'Butter Naan', 'Lassi'][i], category: '', price: [240, 260, 45, 80][i], qty });
r = call({ action: 'createBill', customerName: 'Ravi', customerPhone: '0912345678', items: JSON.stringify([item(0, 1), item(2, 4)]), discount: '20', paymentMethod: 'UPI' });
check('bill: created', r.json.ok, r.json);
const b1 = r.json.data;
// subtotal 240 + 180 = 420, taxable 400, sgst 10, cgst 10, total 420
check('bill: GST math (420 - 20 discount, 2.5% + 2.5%)', b1.subtotal === 420 && b1.sgst === 10 && b1.cgst === 10 && b1.total === 420, b1);
check('bill: number starts at 1', b1.billNo === 1, b1.billNo);
r = call({ action: 'createBill', customerName: 'Asha', customerPhone: '', items: JSON.stringify([item(1, 2)]), discount: '0', paymentMethod: 'Cash' });
check('bill: second bill is #2', r.json.ok && r.json.data.billNo === 2, r.json);
r = call({ action: 'createBill', customerName: 'X', items: JSON.stringify([]), discount: '0', paymentMethod: 'Cash' });
check('bill: empty bill rejected', !r.json.ok);

// ---- settings page saves the form it loaded earlier (stale NextBillNumber) ----
const staleSettings = call({ action: 'getSettings' }).json.data; // NextBillNumber = 3
call({ action: 'createBill', customerName: 'Meena', items: JSON.stringify([item(3, 1)]), discount: '0', paymentMethod: 'Card' }); // takes #3
call({ action: 'saveSettings', settings: JSON.stringify({ ...staleSettings, Address: 'MG Road, Pune' }) }); // the whole form, as SettingsPage sends it
r = call({ action: 'createBill', customerName: 'Next', items: JSON.stringify([item(3, 1)]), discount: '0', paymentMethod: 'Cash' });
check('settings: saving the settings form does not reuse an already-used bill number', r.json.ok && r.json.data.billNo === 4, r.json.data && r.json.data.billNo);

// ---- history / bill view ----
r = call({ action: 'getBills', dateFrom: '2026-12-22', dateTo: '2026-12-22', includeVoided: 'false' });
check('history: today shows 4 bills', r.json.ok && r.json.data.length === 4, r.json.data && r.json.data.length);
check('history: newest first', r.json.data[0].billNo === 4);
const ravi = r.json.data.find((b) => b.billNo === 1);
check('history: customer phone round-trips as text with leading 0', ravi && String(ravi.customerPhone) === '0912345678', ravi && ravi.customerPhone);
r = call({ action: 'getBills', search: 'asha', dateFrom: '2026-12-22', dateTo: '2026-12-22' });
check('history: search by name', r.json.ok && r.json.data.length === 1 && r.json.data[0].billNo === 2, r.json.data && r.json.data.map((b) => b.billNo));
if (sessionMode) {
  r = call({ action: 'getBill', billNo: '2' });
  check('bill view: fetch one bill by number', r.json.ok && r.json.data && r.json.data.billNo === 2 && r.json.data.customerName === 'Asha', r.json);
  r = call({ action: 'getBill', billNo: '99' });
  check('bill view: unknown bill returns null', r.json.ok && r.json.data === null, r.json);
}

// ---- void ----
r = call({ action: 'voidBill', billNo: '2', reason: '' });
check('void: reason required', !r.json.ok);
r = call({ action: 'voidBill', billNo: '2', reason: 'Wrong items' });
check('void: voided', r.json.ok && r.json.data.status === 'Voided', r.json);
r = call({ action: 'voidBill', billNo: '2', reason: 'again' });
check('void: cannot void twice', !r.json.ok);
r = call({ action: 'getBills', dateFrom: '2026-12-22', dateTo: '2026-12-22', includeVoided: 'false' });
check('void: hidden from history by default', r.json.data.length === 3);
r = call({ action: 'getBills', dateFrom: '2026-12-22', dateTo: '2026-12-22', includeVoided: 'true' });
check('void: shown with includeVoided, with reason', r.json.data.length === 4 && r.json.data.find((b) => b.billNo === 2).voidReason === 'Wrong items');

// ---- dine-in tables ----
r = call({ action: 'saveOrder', tableNumber: '3', customerName: '', customerPhone: '', paymentMethod: 'Cash', discount: '0', items: JSON.stringify([item(0, 1)]) });
check('table: first autosave opens order', r.json.ok && r.json.data.orderId, r.json);
const orderId = r.json.data.orderId;
r = call({ action: 'saveOrder', tableNumber: '3', customerName: 'Kiran', customerPhone: '0998877665', paymentMethod: 'Card', discount: '10', items: JSON.stringify([item(0, 2), item(3, 2)]) });
check('table: autosave with no orderId reuses the table\'s open order', r.json.ok && r.json.data.orderId === orderId, r.json);
r = call({ action: 'getOpenOrders' });
check('table: grid sees exactly one open order', r.json.ok && r.json.data.length === 1 && String(r.json.data[0].tableNumber) === '3', r.json.data);
r = call({ action: 'getOrder', tableNumber: '3' });
check('table: reopen restores items/customer', r.json.ok && r.json.data.items.length === 2 && r.json.data.customerName === 'Kiran' && String(r.json.data.customerPhone) === '0998877665', r.json.data);
r = call({ action: 'finalizeOrder', orderId });
check('table: finalize creates bill #5 with table number', r.json.ok && r.json.data.billNo === 5 && String(r.json.data.tableNumber) === '3', r.json);
// 2*240 + 2*80 = 640 - 10 = 630 taxable, 15.75 + 15.75 = 661.5
check('table: finalized totals', r.json.data.total === 661.5, r.json.data && r.json.data.total);
r = call({ action: 'getOpenOrders' });
check('table: freed after finalize', r.json.data.length === 0, r.json.data);
r = call({ action: 'saveOrder', tableNumber: '5', customerName: '', customerPhone: '', paymentMethod: 'Cash', discount: '0', items: JSON.stringify([item(2, 1)]) });
r = call({ action: 'cancelOrder', orderId: r.json.data.orderId });
check('table: cancel frees table', r.json.ok && call({ action: 'getOpenOrders' }).json.data.length === 0);
if (sessionMode) {
  r = call({ action: 'finalizeOrder', tableNumber: '6', customerName: 'Walk', customerPhone: '', paymentMethod: 'UPI', discount: '0', items: JSON.stringify([item(1, 1)]) });
  check('table: finalize straight from the screen in one call (no prior autosave)', r.json.ok && r.json.data.billNo === 6 && String(r.json.data.tableNumber) === '6', r.json);
}

// ---- reports ----
r = call({ action: 'getReports', dateFrom: '2026-12-22', dateTo: '2026-12-22' });
const expectedBills = sessionMode ? 5 : 4; // bill #2 voided
check('reports: counts non-voided bills', r.json.ok && r.json.data.billCount === expectedBills, r.json.data);
check('reports: item-wise sales has Paneer Tikka', r.json.data.byItem.some((i) => i.name === 'Paneer Tikka'));

// ---- IST day boundary: a bill at 00:30 IST on Dec 23 belongs to Dec 23 ----
fakeNow = new Date('2026-12-22T19:00:00.000Z'); // 00:30 IST, Dec 23
r = call({ action: 'createBill', customerName: 'Late', items: JSON.stringify([item(3, 1)]), discount: '0', paymentMethod: 'Cash' });
const lateNo = r.json.data.billNo;
r = call({ action: 'getBills', dateFrom: '2026-12-23', dateTo: '2026-12-23' });
check('dates: bill at 00:30 IST is listed under its IST date (Dec 23)', r.json.data.some((b) => b.billNo === lateNo), r.json.data.map((b) => b.billNo));

console.log(results.join('\n'));
console.log(`\n${results.length - failures}/${results.length} passed`);
process.exitCode = failures ? 1 : 0;
