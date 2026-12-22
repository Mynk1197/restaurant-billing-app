// Drives the real QuickTab frontend (a production build pointed at the
// mock backend) through every staff workflow at phone size. Run it with
// `npm run test:e2e`, which starts both servers first (see run.js).
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const APP = process.env.E2E_APP_URL || 'http://localhost:5199';
const BACKEND = process.env.E2E_BACKEND_URL || 'http://localhost:8787';
const shots = process.argv[2] || path.join(__dirname, 'shots');
fs.mkdirSync(shots, { recursive: true });

const results = [];
let failures = 0;
function check(name, cond, detail) {
  const line = `${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail !== undefined ? '  -> ' + String(detail).slice(0, 300) : ''}`;
  results.push(line);
  console.log(line);
  if (!cond) failures++;
}
async function backendLog() {
  return (await fetch(BACKEND + '/__log')).json();
}
async function actionsSince(mark) {
  return (await backendLog()).slice(mark).map((e) => e.action);
}

// Stand-in for Google Identity Services: renders a "Sign in" button that
// hands the app a credential the mock backend accepts.
const FAKE_GSI = `
  window.google = { accounts: { id: {
    initialize(cfg) { window.__gsiCallback = cfg.callback; },
    renderButton(el) {
      const b = document.createElement('button');
      b.textContent = 'Sign in with Google (test)';
      b.onclick = () => window.__gsiCallback({ credential: window.__testCredential || 'test:staff@example.com' });
      el.innerHTML = ''; el.appendChild(b);
    },
    prompt() {},
  } } };
`;

let browser;
(async () => {
  await fetch(BACKEND + '/__reset');
  // Uses the installed Google Chrome by default; E2E_BROWSER=chromium uses
  // Playwright's own (after `npx playwright install chromium`).
  browser = await chromium.launch({ channel: process.env.E2E_BROWSER === 'chromium' ? undefined : 'chrome', headless: true });
  // E2E_VIEWPORT=375x667 runs it at another phone size (default iPhone 14).
  const [vw, vh] = (process.env.E2E_VIEWPORT || '390x844').split('x').map(Number)
  const context = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2, acceptDownloads: true, hasTouch: true, isMobile: true });
  await context.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE_GSI }));
  // wa.me tabs: don't actually leave for WhatsApp.
  await context.route('https://wa.me/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>whatsapp stub</p>' }));
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  const tab = (label) => page.locator('nav').getByText(label, { exact: true }).click();
  const dishRow = (name) => page.locator('div.rounded-xl', { has: page.getByText(name, { exact: true }) }).last();
  const plus = (name) => dishRow(name).locator('button').last();

  // ---------- sign-in ----------
  await page.addInitScript(() => { window.__testCredential = 'test:intruder@example.com'; });
  await page.goto(APP);
  await page.getByText('Sign in with Google (test)').waitFor();
  await page.screenshot({ path: shots + '/00-login.png' });
  await page.getByText('Sign in with Google (test)').click();
  await page.getByText(/not an authorized staff account/).waitFor({ timeout: 8000 });
  check('sign-in: non-staff account gets the "not authorized" message', true);

  await fetch(BACKEND + '/__mode?m=forbidden');
  await page.evaluate(() => { window.__testCredential = 'test:staff@example.com'; });
  await page.getByText('Sign in with Google (test)').click();
  const unreachable = await page.getByText(/Couldn't reach the billing server/).waitFor({ timeout: 8000 }).then(() => true, () => false);
  check('sign-in: backend 403 shows "couldn\'t reach the server", not "not authorized"', unreachable, await page.locator('body').innerText());
  await fetch(BACKEND + '/__mode?m=ok');

  await page.getByText('Sign in with Google (test)').click();
  await page.locator('nav').getByText('Billing', { exact: true }).waitFor({ timeout: 8000 });
  const stored = await page.evaluate(() => localStorage.getItem('idToken'));
  check('sign-in: staff lands on Billing and keeps a 30-day session token', stored && stored.startsWith('qt1.'), stored);

  // ---------- billing (walk-in) ----------
  await page.waitForTimeout(1200); // let the post-sign-in load finish
  let mark = (await backendLog()).length;
  await page.reload();
  await page.getByText('Paneer Tikka', { exact: true }).waitFor();
  await page.waitForTimeout(800);
  const billingLoad = await actionsSince(mark);
  check('billing: screen loads menu + settings in one request', billingLoad.filter((a) => a !== 'createBill').length === 1, billingLoad);
  await page.screenshot({ path: shots + '/01-billing.png' });

  await plus('Paneer Tikka').click();
  await plus('Butter Naan').click();
  await plus('Butter Naan').click();
  await page.getByText(/Review & Create Bill/).click();
  await page.getByRole('button', { name: /Create Bill ·/ }).click();
  check('billing: customer name is required', await page.getByText('Customer name is required.').isVisible());
  await page.getByLabel(/Customer name/).fill('Ravi');
  await page.getByLabel('WhatsApp number').fill('9812345678');
  await page.getByRole('button', { name: 'UPI' }).click();
  await page.getByRole('spinbutton').fill('30');
  // 240 + 90 = 330 - 30 = 300 + 7.5 + 7.5 = 315
  check('billing: live total with discount and GST', await page.getByRole('button', { name: 'Create Bill · ₹315.00' }).isVisible(), await page.locator('body').innerText());
  await page.waitForTimeout(400); // let chip colour transitions finish
  await page.screenshot({ path: shots + '/02-checkout.png' });
  await page.getByRole('button', { name: 'Create Bill · ₹315.00' }).click();
  await page.locator('main').getByText('Bill #1').waitFor({ timeout: 8000 });
  check('billing: bill #1 created and shown', await page.getByText('₹315.00').first().isVisible());
  await page.screenshot({ path: shots + '/02b-bill.png', fullPage: true });

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download Bill PDF/ }).click()]);
  check('bill: PDF downloads as Bill-1.pdf', download.suggestedFilename() === 'Bill-1.pdf', download.suggestedFilename());
  const [wa] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: /Open WhatsApp Chat/ }).click()]);
  await wa.waitForURL(/wa\.me/).catch(() => {});
  check('bill: WhatsApp opens the customer\'s chat with +91', wa.url().startsWith('https://wa.me/919812345678'), wa.url());
  await wa.close();
  await page.getByRole('button', { name: /Close · Back to Billing/ }).click();
  await page.getByText('Paneer Tikka', { exact: true }).waitFor();
  check('bill: Close returns to an empty Billing screen', !(await page.getByText(/Review & Create Bill/).isVisible()));

  // second bill for history/search
  await plus('Sweet Lassi').click();
  await page.getByText(/Review & Create Bill/).click();
  await page.getByLabel(/Customer name/).fill('Asha');
  await page.getByRole('button', { name: /Create Bill ·/ }).click();
  await page.locator('main').getByText('Bill #2').waitFor({ timeout: 8000 });
  check('billing: next bill is #2', true);

  // void bill #2
  await page.getByRole('button', { name: 'Void Bill' }).click();
  await page.getByPlaceholder(/wrong items/).fill('Customer walked out');
  await page.getByRole('button', { name: 'Confirm Void' }).click();
  await page.getByText('VOIDED', { exact: true }).waitFor({ timeout: 8000 });
  check('void: bill shows VOIDED with reason', await page.getByText('Reason: Customer walked out').isVisible());

  // ---------- tables (dine-in) ----------
  await tab('Tables');
  await page.getByText('Table 2', { exact: true }).waitFor();
  await page.waitForTimeout(600);
  mark = (await backendLog()).length;
  await page.getByText('Table 2', { exact: true }).click();
  await plus('Chicken 65').click();
  await plus('Dal Makhani').click();
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 8000 });
  await page.screenshot({ path: shots + '/03a-table-order.png' });
  const openActions = await actionsSince(mark);
  check('table: free table opens without fetching its order again', !openActions.includes('getOrder'), openActions);
  check('table: edits autosave once (debounced)', openActions.filter((a) => a === 'saveOrder').length === 1, openActions);

  mark = (await backendLog()).length;
  await page.getByRole('button', { name: 'Back' }).first().click();
  await page.getByText('Occupied').waitFor({ timeout: 8000 });
  const backActions = await actionsSince(mark);
  check('table: Back after an autosave sends no extra save', !backActions.includes('saveOrder'), backActions);
  check('table: grid shows Table 2 occupied with ₹540.00', await page.getByRole('button', { name: /^Table 2 Occupied/ }).getByText('₹540.00').isVisible());
  await page.screenshot({ path: shots + '/03-tables.png' });

  await page.waitForTimeout(600);
  mark = (await backendLog()).length;
  await page.getByText('Table 2', { exact: true }).click();
  const restoredQty = await dishRow('Chicken 65').locator('span').innerText();
  check('table: reopening restores the order instantly from the grid', restoredQty === '1', restoredQty);
  await page.waitForTimeout(1600);
  const reopenActions = await actionsSince(mark);
  check('table: reopening sends no order fetch and no redundant re-save', !reopenActions.some((a) => a === 'getOrder' || a === 'saveOrder'), reopenActions);

  await plus('Butter Naan').click(); // change, then finalize before autosave fires
  await page.getByText(/Review & Finalize/).click();
  await page.getByLabel(/Customer name/).fill('Kiran');
  mark = (await backendLog()).length;
  // 280 + 260 + 45 = 585 + 14.63 + 14.63 = 614.26
  await page.getByRole('button', { name: /Finalize Bill · ₹614\.2/ }).click();
  await page.locator('main').getByText('Bill #3').waitFor({ timeout: 8000 });
  const finActions = await actionsSince(mark);
  check('table: finalize is one request, including the unsaved edit', finActions.length === 1 && finActions[0] === 'finalizeOrder', finActions);
  check('table: bill shows Table 2', await page.getByText(/Bill #3 · Table 2/).isVisible());
  check('table: unsaved Butter Naan made it onto the bill', await page.getByText('Butter Naan × 1').isVisible());
  await page.waitForTimeout(1800);
  const sheet = await (await fetch(BACKEND + '/__sheet')).json();
  check('table: no ghost order left behind after finalize', sheet.Orders.length === 1, JSON.stringify(sheet.Orders));
  await page.getByRole('button', { name: /Back to Tables/ }).click();
  await page.getByText('Table 2', { exact: true }).waitFor();
  await page.waitForTimeout(600);
  check('table: Table 2 free again', (await page.getByText('Occupied').count()) === 0);
  await page.goBack(); // browser Back to the finalized bill
  await page.goBack(); // ...and to the finalized table's screen
  await page.waitForTimeout(2500);
  const sheet2 = await (await fetch(BACKEND + '/__sheet')).json();
  check('table: browser Back onto a finalized table does not re-create its order', sheet2.Orders.length === 1, JSON.stringify(sheet2.Orders));

  // ---------- history ----------
  await page.goto(APP + '/history');
  await page.getByText(/2 bills/).waitFor({ timeout: 8000 });
  check('history: today lists the 2 active bills (voided hidden)', true);
  mark = (await backendLog()).length;
  await page.getByPlaceholder(/Search by name/).fill('ravi');
  await page.waitForTimeout(700);
  check('history: search filters instantly, no request', (await actionsSince(mark)).length === 0 && (await page.getByText(/^1 bill$/).isVisible()));
  await page.getByPlaceholder(/Search by name/).fill('');
  await page.getByLabel('Include voided bills').check();
  await page.getByText(/3 bills/).waitFor({ timeout: 8000 });
  check('history: voided bill appears with the toggle', await page.getByText('VOIDED', { exact: true }).isVisible());
  await page.screenshot({ path: shots + '/04-history.png' });
  await page.getByRole('button', { name: /#1 Ravi/ }).click();
  await page.locator('main').getByText('Bill #1').waitFor();
  await page.reload();
  await page.locator('main').getByText('Bill #1').waitFor({ timeout: 8000 });
  check('bill view: survives a reload', true);
  mark = (await backendLog()).length;
  await page.goto(APP + '/bill/2');
  await page.locator('main').getByText('Bill #2').waitFor({ timeout: 8000 });
  const bvActions = await actionsSince(mark);
  check('bill view: opened by link fetches just that bill', bvActions.join() === 'getBill' && (await page.getByText('Reason: Customer walked out').isVisible()), bvActions);

  // ---------- reports ----------
  await page.goto(APP + '/reports');
  await page.getByText('Total Sales').waitFor({ timeout: 8000 });
  await page.waitForTimeout(500);
  const reportsText = await page.locator('main').innerText();
  // 315 + 614.26 = 929.26 (bill #2 voided)
  check('reports: total sales excludes the voided bill', /₹929\.2/.test(reportsText), reportsText);
  check('reports: UPI and Cash split shown', /UPI/.test(reportsText) && /Cash/.test(reportsText));
  await page.screenshot({ path: shots + '/05-reports.png' });

  // ---------- menu ----------
  await page.goto(APP + '/menu');
  await page.getByText('Sweet Lassi').waitFor({ timeout: 8000 });
  await page.screenshot({ path: shots + '/07-menu.png' });
  await page.getByRole('button', { name: /Add Dish/ }).click();
  await page.getByLabel(/Dish name/).fill('Masala Chai');
  await page.getByLabel(/Category/).selectOption('Beverage');
  await page.getByLabel(/Price/).fill('40');
  mark = (await backendLog()).length;
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Masala Chai').waitFor({ timeout: 8000 });
  await page.waitForTimeout(400);
  check('menu: adding a dish is one request (no full reload)', (await actionsSince(mark)).join() === 'saveDish', await actionsSince(mark));
  await page.getByRole('button', { name: /Add Dish/ }).click();
  await page.getByLabel(/Dish name/).fill('masala chai');
  await page.getByLabel(/Category/).selectOption('Beverage');
  await page.getByLabel(/Price/).fill('40');
  await page.getByRole('button', { name: 'Save' }).click();
  check('menu: duplicate name blocked', await page.getByText('A dish with this name already exists.').isVisible());
  await page.getByRole('button', { name: 'Cancel' }).click();
  await dishRow('Sweet Lassi').getByRole('button', { name: /Active — tap to deactivate/ }).click();
  await dishRow('Sweet Lassi').getByRole('button', { name: /Inactive/ }).waitFor({ timeout: 8000 });
  await tab('Billing');
  await page.getByText('Masala Chai', { exact: true }).waitFor({ timeout: 8000 });
  const cachedNames = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('restaurant-billing');
    req.onsuccess = () => {
      const tx = req.result.transaction('dishes', 'readonly');
      const all = tx.objectStore('dishes').getAll();
      all.onsuccess = () => resolve(all.result.map((d) => d.Name + ':' + d.Active));
    };
  }));
  check('menu: new dish appears in Billing, deactivated one does not', !(await page.getByText('Sweet Lassi', { exact: true }).isVisible()), JSON.stringify(cachedNames) + ' | ' + (await page.locator('main').innerText()).replace(/\n/g, ' '));
  await page.waitForTimeout(1000);
  check('menu: ...and still not after the background refresh', !(await page.getByText('Sweet Lassi', { exact: true }).isVisible()));

  // ---------- settings ----------
  await page.goto(APP + '/settings');
  await page.getByLabel(/Restaurant name/).waitFor({ timeout: 8000 });
  await page.screenshot({ path: shots + '/08-settings.png' });
  // Another device creates a bill while this form sits open.
  const tok = await page.evaluate(() => localStorage.getItem('idToken'));
  await fetch(`${BACKEND}/exec?action=createBill&idToken=${encodeURIComponent(tok)}&customerName=Other&items=${encodeURIComponent(JSON.stringify([{ dishId: 'x', name: 'Butter Naan', price: 45, qty: 1 }]))}&discount=0&paymentMethod=Cash`);
  await page.getByLabel(/Address/).fill('FC Road, Pune');
  await page.getByRole('button', { name: 'Save Settings' }).click();
  await page.getByText(/Settings saved/).waitFor({ timeout: 8000 });
  const nb = (await (await fetch(BACKEND + '/__sheet')).json()).Settings.find((r) => r[0] === 'NextBillNumber')[1];
  check('settings: saving does not rewind the bill counter (next is #5)', String(nb) === '5', nb);

  // ---------- backend unreachable mid-shift ----------
  await fetch(BACKEND + '/__mode?m=forbidden');
  await page.goto(APP + '/history');
  const errShown = await page.getByText(/Couldn't reach the billing server/).waitFor({ timeout: 8000 }).then(() => true, () => false);
  check('outage: History shows the error with Try again (no endless spinner)', errShown && (await page.getByRole('button', { name: 'Try again' }).isVisible()));
  await page.screenshot({ path: shots + '/06-outage.png' });
  await fetch(BACKEND + '/__mode?m=ok');
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByText(/^\d+ bills?$/).waitFor({ timeout: 8000 });
  check('outage: Try again recovers once the backend is back', !(await page.getByText(/Couldn't reach/).isVisible()));
  await fetch(BACKEND + '/__mode?m=forbidden');
  await page.goto(APP + '/tables');
  const tablesErr = await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 8000 }).then(() => true, () => false);
  check('outage: Tables shows Try again', tablesErr);
  await fetch(BACKEND + '/__mode?m=ok');

  check('no uncaught errors in the page', consoleErrors.length === 0, consoleErrors.join(' | '));
  await browser.close();
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exitCode = failures ? 1 : 0;
})().catch(async (e) => {
  console.error('CRASHED:', e.message.split('\n').slice(0, 6).join('\n'));
  process.exitCode = 2;
  if (browser) await browser.close();
});
