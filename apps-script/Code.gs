/**
 * QuickTab backend. Bind this script to the billing Google Sheet.
 * Deploy: Deploy > New deployment > Web app > Execute as "Me", Access "Anyone".
 *
 * Every request already pays a fixed ~2s of Apps Script overhead before
 * this code runs, so the rules here are: read only the rows a request
 * needs, and write each row in one batch instead of cell by cell.
 */

var SHEET_STAFF = 'Staff';
var SHEET_DISHES = 'Dishes';
var SHEET_SETTINGS = 'Settings';
var SHEET_BILLS = 'Bills';
var SHEET_ORDERS = 'Orders';

// All dates the app shows or filters by are Indian calendar dates.
var TZ = 'Asia/Kolkata';

var STAFF_HEADERS = ['Email', 'Name'];
var DISHES_HEADERS = ['Id', 'Name', 'Category', 'Price', 'Active'];
var SETTINGS_HEADERS = ['Key', 'Value'];
var BILLS_HEADERS = [
  'BillNo', 'DateTime', 'CustomerName', 'CustomerPhone',
  'Subtotal', 'Discount', 'SGST', 'CGST', 'Total', 'PaymentMethod', 'ItemsJSON',
  'Status', 'VoidReason', 'VoidedAt', 'TableNumber'
];
// An open dine-in order (a "tab" for a table) -- rows here exist only while
// a table's order is unfinished. Finalizing moves it into Bills and deletes
// the row; cancelling just deletes the row. Presence in this sheet is what
// "occupied" means, so there's no separate Status column.
var ORDERS_HEADERS = [
  'OrderId', 'TableNumber', 'CustomerName', 'CustomerPhone',
  'PaymentMethod', 'Discount', 'ItemsJSON', 'UpdatedAt'
];

// Columns written as plain text ('@'), so Sheets doesn't turn a phone
// number like 0912345678 or a table number into a Number (dropping the
// leading zero, and breaking jsPDF, which throws on non-string text).
var BILL_TEXT_COLUMNS = ['CustomerName', 'CustomerPhone', 'ItemsJSON', 'VoidReason', 'TableNumber'];
var ORDER_TEXT_COLUMNS = ['OrderId', 'TableNumber', 'CustomerName', 'CustomerPhone', 'ItemsJSON'];

var DEFAULT_SETTINGS = {
  RestaurantName: 'My Restaurant',
  Address: '',
  Phone: '',
  SGSTRate: '2.5',
  CGSTRate: '2.5',
  NextBillNumber: '1',
  TableCount: '12'
};

// What the Settings screen may change. NextBillNumber is deliberately not
// here: the screen sends back the whole form it loaded, so accepting it
// would rewind the counter to whatever it was when the screen was opened,
// and every bill created since then would have its number reused.
var EDITABLE_SETTINGS = ['RestaurantName', 'Address', 'Phone', 'SGSTRate', 'CGSTRate', 'TableCount'];

// Actions that read-then-write shared state. createBill reads
// NextBillNumber and writes it back incremented, and saveOrder checks
// whether a table already has an open order before appending one -- two
// devices doing either at the same moment could both read the same value
// and produce duplicate bill numbers or two open orders for one table.
// They (and the other writes, which find a row by index and then write to
// it) run one at a time under the script lock. Reads don't need it.
var LOCKED_ACTIONS = {
  saveDish: true,
  saveSettings: true,
  createBill: true,
  voidBill: true,
  saveOrder: true,
  cancelOrder: true,
  finalizeOrder: true
};
var LOCK_WAIT_MS = 15000;

function doGet(e) {
  return handle(e);
}

function doPost(e) {
  return handle(e);
}

function handle(e) {
  var started = new Date().getTime();
  var params = e.parameter || {};
  var action = params.action;
  var result;
  var lock = null;
  try {
    var staff = requireAuth(params);
    if (LOCKED_ACTIONS[action]) {
      lock = LockService.getScriptLock();
      if (!lock.tryLock(LOCK_WAIT_MS)) {
        lock = null;
        throw new Error('The server is busy saving another change. Please try again.');
      }
    }
    switch (action) {
      case 'login':
        result = login(staff);
        break;
      case 'getDishes':
        result = getDishes(params);
        break;
      case 'saveDish':
        result = saveDish(params);
        break;
      case 'getSettings':
        result = getSettings();
        break;
      case 'getMenuAndSettings':
        result = { dishes: getDishes({ activeOnly: 'true' }), settings: getSettings() };
        break;
      case 'saveSettings':
        result = saveSettings(params);
        break;
      case 'createBill':
        result = createBill(params);
        break;
      case 'getBills':
        result = getBills(params);
        break;
      case 'getBill':
        result = getBill(params);
        break;
      case 'getReports':
        result = getReports(params);
        break;
      case 'voidBill':
        result = voidBill(params);
        break;
      case 'getOpenOrders':
        result = getOpenOrders();
        break;
      case 'getTables':
        result = { tableCount: Number(getSettings().TableCount) || 0, orders: getOpenOrders() };
        break;
      case 'getOrder':
        result = getOrder(params);
        break;
      case 'saveOrder':
        result = saveOrder(params);
        break;
      case 'cancelOrder':
        result = cancelOrder(params);
        break;
      case 'finalizeOrder':
        result = finalizeOrder(params);
        break;
      default:
        throw new Error('Unknown action: ' + action);
    }
    return jsonOut({ ok: true, data: result, ms: new Date().getTime() - started });
  } catch (err) {
    return jsonOut({ ok: false, error: err.message, ms: new Date().getTime() - started });
  } finally {
    if (lock) {
      // Commit pending sheet writes before letting the next request in, so
      // it reads the updated NextBillNumber / Orders rows rather than a
      // stale buffered view.
      SpreadsheetApp.flush();
      lock.releaseLock();
    }
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Auth ----------
//
// Sign-in uses a Google ID token, but those expire after ~1 hour, which
// used to sign staff out every hour in the middle of service. So login
// trades the Google token for this app's own session token, valid for
// SESSION_DAYS and signed with a per-script secret, and every other call
// sends that instead. Checking it needs no call out to Google. The Staff
// sheet is still checked on every request (cached for STAFF_CACHE_SECONDS),
// so removing someone from it locks them out within that window.

var SESSION_PREFIX = 'qt1.';
var SESSION_DAYS = 30;
var STAFF_CACHE_SECONDS = 300;
var AUTH_CACHE_SECONDS = 300;

function requireAuth(params) {
  var token = params.idToken;
  if (!token) throw new Error('Missing idToken');
  var email = token.indexOf(SESSION_PREFIX) === 0 ? verifySessionToken(token) : verifyGoogleTokenCached(token);
  var staff = getStaffByEmail(email);
  if (!staff) throw new Error('Not authorized: ' + email);
  return staff;
}

function login(staff) {
  var expiresAt = new Date().getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  return {
    name: staff.name,
    email: staff.email,
    sessionToken: createSessionToken(staff.email, expiresAt),
    sessionExpiresAt: new Date(expiresAt).toISOString()
  };
}

// The Google-token path, now only used by login itself (and by any client
// still holding a token from before session tokens existed). Verifying
// means a round trip out to Google, so the result is cached (keyed by a
// hash of the token, which is too long for a cache key).
function verifyGoogleTokenCached(idToken) {
  var cache = CacheService.getScriptCache();
  var cacheKey = 'gtok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken));
  var cached = cache.get(cacheKey);
  if (cached) return cached;
  var email = verifyIdTokenAndGetEmail(idToken);
  cache.put(cacheKey, email, AUTH_CACHE_SECONDS);
  return email;
}

function verifyIdTokenAndGetEmail(idToken) {
  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), {
    muteHttpExceptions: true
  });
  if (resp.getResponseCode() !== 200) throw new Error('Invalid Google token');
  var payload = JSON.parse(resp.getContentText());
  if (!payload.email || payload.email_verified !== 'true') throw new Error('Email not verified');
  return payload.email.toLowerCase();
}

function getSessionSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('SESSION_SECRET');
  if (secret) return secret;
  // First login ever: create the secret under the lock, so two logins
  // arriving together can't each create (and sign with) a different one.
  var lock = LockService.getScriptLock();
  lock.waitLock(LOCK_WAIT_MS);
  try {
    secret = props.getProperty('SESSION_SECRET');
    if (!secret) {
      secret = Utilities.getUuid() + Utilities.getUuid();
      props.setProperty('SESSION_SECRET', secret);
    }
  } finally {
    lock.releaseLock();
  }
  return secret;
}

function signSession(payload) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, getSessionSecret()));
}

function createSessionToken(email, expiresAt) {
  var payload = Utilities.base64EncodeWebSafe(JSON.stringify({ e: email, x: expiresAt }));
  return SESSION_PREFIX + payload + '.' + signSession(payload);
}

function verifySessionToken(token) {
  var parts = token.slice(SESSION_PREFIX.length).split('.');
  if (parts.length !== 2 || signSession(parts[0]) !== parts[1]) throw new Error('Invalid session');
  var data;
  try {
    data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
  } catch (e) {
    throw new Error('Invalid session');
  }
  if (!data.e || !data.x || data.x < new Date().getTime()) throw new Error('Session expired');
  return String(data.e).toLowerCase();
}

// Emails are compared trimmed and lowercased: one typed into the Staff
// sheet as "Priya@Gmail.com " is the same account Google reports as
// "priya@gmail.com".
function getStaffByEmail(email) {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('staff_v1');
  var byEmail;
  if (cached) {
    byEmail = JSON.parse(cached);
  } else {
    byEmail = {};
    sheetToObjects(SHEET_STAFF, STAFF_HEADERS).forEach(function (row) {
      var key = String(row.Email).trim().toLowerCase();
      if (key) byEmail[key] = String(row.Name).trim();
    });
    cache.put('staff_v1', JSON.stringify(byEmail), STAFF_CACHE_SECONDS);
  }
  var key = String(email).trim().toLowerCase();
  return byEmail.hasOwnProperty(key) ? { email: key, name: byEmail[key] } : null;
}

// ---------- Sheet helpers ----------

var spreadsheet_ = null;

function getSheet(name) {
  if (!spreadsheet_) spreadsheet_ = SpreadsheetApp.getActiveSpreadsheet();
  var sh = spreadsheet_.getSheetByName(name);
  if (!sh) throw new Error('Missing sheet: ' + name);
  return sh;
}

// A Date cell (e.g. a timestamp Sheets parsed on its own) comes back as an
// ISO string, the same shape the app writes, so callers see one format.
function cellOut(cell) {
  return cell instanceof Date ? cell.toISOString() : cell;
}

function rowToObject(headers, row) {
  var obj = {};
  headers.forEach(function (h, i) { obj[h] = cellOut(row[i]); });
  return obj;
}

function sheetToObjects(name, headers) {
  var sh = getSheet(name);
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  return sh.getRange(2, 1, lastRow - 1, headers.length).getValues().map(function (row) {
    return rowToObject(headers, row);
  });
}

// Writes a whole row in one batch instead of a call per cell. rowIdx past
// the last row appends. Text columns are switched to plain-text format
// first (only when not already), keeping any other formatting the sheet's
// owner has applied to the remaining columns.
function writeRow(sh, rowIdx, headers, obj, textColumns) {
  var range = sh.getRange(rowIdx, 1, 1, headers.length);
  var formats = range.getNumberFormats()[0];
  var formatsChanged = false;
  headers.forEach(function (h, i) {
    if (textColumns.indexOf(h) >= 0 && formats[i] !== '@') {
      formats[i] = '@';
      formatsChanged = true;
    }
  });
  if (formatsChanged) range.setNumberFormats([formats]);
  range.setValues([headers.map(function (h) {
    var v = obj[h] === undefined || obj[h] === null ? '' : obj[h];
    return textColumns.indexOf(h) >= 0 && v !== '' ? String(v) : v;
  })]);
}

// Finds the sheet row (1-indexed) whose keyHeader column exactly equals
// keyValue, without reading the column into the script.
function findRow(sh, headers, keyHeader, keyValue) {
  if (keyValue === undefined || keyValue === null || String(keyValue) === '') return -1;
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return -1;
  var col = headers.indexOf(keyHeader) + 1;
  var hit = sh.getRange(2, col, lastRow - 1, 1).createTextFinder(String(keyValue)).matchEntireCell(true).findNext();
  return hit ? hit.getRow() : -1;
}

function readRow(sh, headers, rowIdx) {
  return rowToObject(headers, sh.getRange(rowIdx, 1, 1, headers.length).getValues()[0]);
}

// Indian calendar date (yyyy-MM-dd) of a stored timestamp. Bills are
// stored as UTC ISO strings, so slicing the string directly would file a
// bill made at 00:30 IST under the previous day.
function istDateKey(value) {
  if (value === '' || value === null || value === undefined) return '';
  var d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return String(value).slice(0, 10);
  return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
}

// ---------- Dishes ----------

function getDishes(params) {
  var all = sheetToObjects(SHEET_DISHES, DISHES_HEADERS);
  if (params.activeOnly === 'true') {
    all = all.filter(function (d) { return String(d.Active) === 'Y'; });
  }
  return all;
}

// Returns the saved dish, so the Menu screen can update its list in place
// instead of re-fetching every dish after each save.
function saveDish(params) {
  var dish = JSON.parse(params.dish);
  var sh = getSheet(SHEET_DISHES);
  if (dish.Id) {
    var rowIdx = findRow(sh, DISHES_HEADERS, 'Id', dish.Id);
    if (rowIdx < 0) throw new Error('Dish not found');
    var merged = readRow(sh, DISHES_HEADERS, rowIdx);
    DISHES_HEADERS.forEach(function (h) { if (dish[h] !== undefined) merged[h] = dish[h]; });
    writeRow(sh, rowIdx, DISHES_HEADERS, merged, ['Id', 'Name', 'Category', 'Active']);
    return { id: merged.Id, dish: merged };
  }
  dish.Id = 'D' + new Date().getTime() + Math.floor(Math.random() * 1000);
  if (dish.Active === undefined) dish.Active = 'Y';
  writeRow(sh, sh.getLastRow() + 1, DISHES_HEADERS, dish, ['Id', 'Name', 'Category', 'Active']);
  return { id: dish.Id, dish: rowToObject(DISHES_HEADERS, DISHES_HEADERS.map(function (h) { return dish[h] === undefined ? '' : dish[h]; })) };
}

// ---------- Settings ----------

// One read of the Settings tab, keeping each key's row so writes can go
// straight to it.
function readSettings_() {
  var sh = getSheet(SHEET_SETTINGS);
  var lastRow = sh.getLastRow();
  var values = {};
  var rows = {};
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) { values[k] = DEFAULT_SETTINGS[k]; });
  if (lastRow >= 2) {
    sh.getRange(2, 1, lastRow - 1, 2).getValues().forEach(function (row, i) {
      if (row[0]) {
        values[row[0]] = row[1];
        rows[row[0]] = i + 2;
      }
    });
  }
  return { sheet: sh, values: values, rows: rows };
}

function getSettings() {
  return readSettings_().values;
}

function writeSetting_(s, key, value) {
  var rowIdx = s.rows[key];
  if (!rowIdx) {
    rowIdx = s.sheet.getLastRow() + 1;
    s.sheet.getRange(rowIdx, 1).setValue(key);
    s.rows[key] = rowIdx;
  }
  s.sheet.getRange(rowIdx, 2).setNumberFormat('@').setValue(String(value));
  s.values[key] = String(value);
}

function saveSettings(params) {
  var fields = JSON.parse(params.settings);
  var s = readSettings_();
  EDITABLE_SETTINGS.forEach(function (key) {
    if (fields[key] !== undefined) writeSetting_(s, key, fields[key]);
  });
  return s.values;
}

// ---------- Bills ----------

function round2(n) {
  return Math.round(n * 100) / 100;
}

function createBill(params) {
  var items = typeof params.items === 'string' ? JSON.parse(params.items) : params.items; // [{dishId, name, category, price, qty}]
  if (!items || !items.length) throw new Error('Bill has no items');

  var s = readSettings_();
  var settings = s.values;
  var sgstRate = parseFloat(settings.SGSTRate) || 0;
  var cgstRate = parseFloat(settings.CGSTRate) || 0;
  var discount = parseFloat(params.discount) || 0;

  var subtotal = 0;
  var lineItems = items.map(function (it) {
    var qty = parseFloat(it.qty) || 0;
    var price = parseFloat(it.price) || 0;
    var lineTotal = qty * price;
    subtotal += lineTotal;
    return { dishId: it.dishId, name: it.name, category: it.category || '', price: price, qty: qty, lineTotal: lineTotal };
  });

  var taxableAmount = Math.max(subtotal - discount, 0);
  var sgst = round2(taxableAmount * sgstRate / 100);
  var cgst = round2(taxableAmount * cgstRate / 100);
  var total = round2(taxableAmount + sgst + cgst);

  var billNo = parseInt(settings.NextBillNumber, 10) || 1;
  writeSetting_(s, 'NextBillNumber', billNo + 1);

  var dateTime = new Date().toISOString();
  var bill = {
    BillNo: billNo,
    DateTime: dateTime,
    CustomerName: params.customerName || '',
    CustomerPhone: params.customerPhone || '',
    Subtotal: round2(subtotal),
    Discount: round2(discount),
    SGST: sgst,
    CGST: cgst,
    Total: total,
    PaymentMethod: params.paymentMethod || 'Cash',
    ItemsJSON: JSON.stringify(lineItems),
    Status: 'Active',
    TableNumber: params.tableNumber || ''
  };
  var sh = getSheet(SHEET_BILLS);
  writeRow(sh, sh.getLastRow() + 1, BILLS_HEADERS, bill, BILL_TEXT_COLUMNS);

  var out = billRowToBill(bill, settings);
  out.sgstRate = sgstRate;
  out.cgstRate = cgstRate;
  return out;
}

// Rows written before the Status column existed come back with it blank --
// treated as Active so old bills don't vanish from History/Reports.
function billStatus(row) {
  return row.Status || 'Active';
}

function billRowToBill(row, settings) {
  var items = [];
  try { items = typeof row.ItemsJSON === 'string' ? JSON.parse(row.ItemsJSON || '[]') : []; } catch (e) { items = []; }
  return {
    billNo: row.BillNo,
    dateTime: row.DateTime,
    customerName: row.CustomerName,
    customerPhone: row.CustomerPhone === '' ? '' : String(row.CustomerPhone),
    items: items,
    subtotal: row.Subtotal,
    discount: row.Discount,
    sgst: row.SGST,
    cgst: row.CGST,
    total: row.Total,
    paymentMethod: row.PaymentMethod,
    restaurantName: settings.RestaurantName,
    address: settings.Address,
    phone: settings.Phone,
    sgstRate: parseFloat(settings.SGSTRate) || 0,
    cgstRate: parseFloat(settings.CGSTRate) || 0,
    status: billStatus(row),
    voidReason: row.VoidReason || '',
    voidedAt: row.VoidedAt || '',
    tableNumber: row.TableNumber === '' || row.TableNumber === undefined ? '' : String(row.TableNumber)
  };
}

// Bills in an IST date range, reading only the rows that can match.
// Only the DateTime column is read in full; the matching rows always sit
// between the first and last row whose date is in range (true even if a
// row was ever added out of order), so just that block is read -- e.g.
// "today" on a sheet with years of bills reads a few dozen rows, not all
// of them. With no range at all, every row is read.
function readBillsInRange(dateFrom, dateTo) {
  var sh = getSheet(SHEET_BILLS);
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  if (!dateFrom && !dateTo) return sheetToObjects(SHEET_BILLS, BILLS_HEADERS);

  var dtCol = BILLS_HEADERS.indexOf('DateTime') + 1;
  var dates = sh.getRange(2, dtCol, lastRow - 1, 1).getValues();
  var inRange = function (key) {
    return key !== '' && (!dateFrom || key >= dateFrom) && (!dateTo || key <= dateTo);
  };
  var first = -1;
  var last = -1;
  for (var i = 0; i < dates.length; i++) {
    if (inRange(istDateKey(dates[i][0]))) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return [];
  return sh.getRange(first + 2, 1, last - first + 1, BILLS_HEADERS.length).getValues()
    .map(function (row) { return rowToObject(BILLS_HEADERS, row); })
    .filter(function (b) { return inRange(istDateKey(b.DateTime)); });
}

function getBills(params) {
  var search = String(params.search || '').toLowerCase();
  var includeVoided = params.includeVoided === 'true';

  var filtered = readBillsInRange(params.dateFrom, params.dateTo).filter(function (b) {
    if (!includeVoided && billStatus(b) === 'Voided') return false;
    if (search) {
      var haystack = (String(b.CustomerName) + ' ' + String(b.CustomerPhone) + ' ' + String(b.BillNo)).toLowerCase();
      if (haystack.indexOf(search) < 0) return false;
    }
    return true;
  });

  filtered.sort(function (a, b) { return Number(b.BillNo) - Number(a.BillNo); });

  var settings = getSettings();
  return filtered.map(function (row) { return billRowToBill(row, settings); });
}

// One bill by number (the bill page opened by URL, e.g. after a reload),
// found directly rather than by scanning every bill.
function getBill(params) {
  var sh = getSheet(SHEET_BILLS);
  var rowIdx = findRow(sh, BILLS_HEADERS, 'BillNo', params.billNo);
  if (rowIdx < 0) return null;
  return billRowToBill(readRow(sh, BILLS_HEADERS, rowIdx), getSettings());
}

function voidBill(params) {
  var reason = String(params.reason || '').trim();
  if (!reason) throw new Error('A reason is required to void a bill.');
  var sh = getSheet(SHEET_BILLS);
  var rowIdx = findRow(sh, BILLS_HEADERS, 'BillNo', params.billNo);
  if (rowIdx < 0) throw new Error('Bill not found');
  var row = readRow(sh, BILLS_HEADERS, rowIdx);
  if (row.Status === 'Voided') throw new Error('This bill is already voided.');
  var voidedAt = new Date().toISOString();
  // Status, VoidReason and VoidedAt are adjacent columns: one write.
  var statusCol = BILLS_HEADERS.indexOf('Status') + 1;
  sh.getRange(rowIdx, statusCol + 1).setNumberFormat('@');
  sh.getRange(rowIdx, statusCol, 1, 3).setValues([['Voided', reason, voidedAt]]);
  return { billNo: params.billNo, status: 'Voided', voidReason: reason, voidedAt: voidedAt };
}

// ---------- Dine-in orders (tables) ----------

function orderRowToOrder(row) {
  var items = [];
  try { items = JSON.parse(row.ItemsJSON || '[]'); } catch (e) { items = []; }
  return {
    orderId: String(row.OrderId),
    tableNumber: String(row.TableNumber),
    customerName: row.CustomerName,
    customerPhone: row.CustomerPhone === '' ? '' : String(row.CustomerPhone),
    paymentMethod: row.PaymentMethod,
    discount: Number(row.Discount) || 0,
    items: items,
    updatedAt: row.UpdatedAt
  };
}

// Every open order at once, for the Tables grid to know which table numbers
// are occupied.
function getOpenOrders() {
  return sheetToObjects(SHEET_ORDERS, ORDERS_HEADERS).map(orderRowToOrder);
}

function getOrder(params) {
  var sh = getSheet(SHEET_ORDERS);
  var rowIdx = params.orderId
    ? findRow(sh, ORDERS_HEADERS, 'OrderId', params.orderId)
    : findRow(sh, ORDERS_HEADERS, 'TableNumber', params.tableNumber);
  return rowIdx < 0 ? null : orderRowToOrder(readRow(sh, ORDERS_HEADERS, rowIdx));
}

// The order row for this request: by orderId, else the table's existing
// open order (guards a double-tap, or two devices, starting the same
// table twice), else -1.
function findOrderRow_(sh, params) {
  var rowIdx = findRow(sh, ORDERS_HEADERS, 'OrderId', params.orderId);
  if (rowIdx < 0) rowIdx = findRow(sh, ORDERS_HEADERS, 'TableNumber', params.tableNumber);
  return rowIdx;
}

// Upserts a table's draft order -- called repeatedly (debounced client-side)
// as items/customer/payment/discount change, so the current state of an
// in-progress order is never lost and any device can see it.
function saveOrder(params) {
  if (!params.tableNumber) throw new Error('Missing table number');
  var sh = getSheet(SHEET_ORDERS);
  var rowIdx = findOrderRow_(sh, params);
  var orderId = rowIdx >= 0 ? String(sh.getRange(rowIdx, 1).getValue()) : '';
  if (!orderId) orderId = 'O' + new Date().getTime() + Math.floor(Math.random() * 1000);

  writeRow(sh, rowIdx >= 0 ? rowIdx : sh.getLastRow() + 1, ORDERS_HEADERS, {
    OrderId: orderId,
    TableNumber: params.tableNumber,
    CustomerName: params.customerName || '',
    CustomerPhone: params.customerPhone || '',
    PaymentMethod: params.paymentMethod || 'Cash',
    Discount: params.discount || '0',
    ItemsJSON: params.items || '[]',
    UpdatedAt: new Date().toISOString()
  }, ORDER_TEXT_COLUMNS);
  return { orderId: orderId };
}

// Frees a table without creating a bill -- e.g. an accidental tap, or a
// guest who leaves without ordering.
function cancelOrder(params) {
  var sh = getSheet(SHEET_ORDERS);
  var rowIdx = findRow(sh, ORDERS_HEADERS, 'OrderId', params.orderId);
  if (rowIdx < 0) throw new Error('Order not found');
  sh.deleteRow(rowIdx);
  return { ok: true };
}

// Converts a table's order into a real bill (same createBill logic, so
// totals/tax are computed the same way and it shows up in History/Reports
// normally), then frees the table. The app sends the order exactly as
// shown on screen, so finalizing is one request rather than "save the
// latest edits, then finalize". Without items it falls back to the saved
// draft (older clients).
function finalizeOrder(params) {
  var sh = getSheet(SHEET_ORDERS);
  var rowIdx = findOrderRow_(sh, params);
  var source;
  if (params.items) {
    source = params;
  } else {
    if (rowIdx < 0) throw new Error('Order not found');
    var row = readRow(sh, ORDERS_HEADERS, rowIdx);
    source = {
      customerName: row.CustomerName,
      customerPhone: row.CustomerPhone,
      items: row.ItemsJSON,
      discount: row.Discount,
      paymentMethod: row.PaymentMethod,
      tableNumber: row.TableNumber
    };
  }
  var items = typeof source.items === 'string' ? JSON.parse(source.items || '[]') : source.items;
  if (!items || !items.length) throw new Error('Add at least one dish before finalizing.');

  var bill = createBill({
    customerName: source.customerName,
    customerPhone: source.customerPhone === '' || source.customerPhone === undefined ? '' : String(source.customerPhone),
    items: items,
    discount: source.discount,
    paymentMethod: source.paymentMethod,
    tableNumber: source.tableNumber === undefined ? '' : String(source.tableNumber)
  });
  if (rowIdx >= 0) sh.deleteRow(rowIdx);
  return bill;
}

function getReports(params) {
  var all = readBillsInRange(params.dateFrom, params.dateTo).filter(function (b) {
    return billStatus(b) !== 'Voided';
  });

  var totalSales = 0;
  var gstCollected = 0;
  var byPaymentMethod = {};
  var byItemMap = {};

  all.forEach(function (b) {
    totalSales += Number(b.Total) || 0;
    gstCollected += (Number(b.SGST) || 0) + (Number(b.CGST) || 0);
    var method = b.PaymentMethod || 'Cash';
    byPaymentMethod[method] = round2((byPaymentMethod[method] || 0) + (Number(b.Total) || 0));

    var items = [];
    try { items = JSON.parse(b.ItemsJSON || '[]'); } catch (e) { items = []; }
    items.forEach(function (it) {
      var key = it.name;
      if (!byItemMap[key]) byItemMap[key] = { name: key, qty: 0, amount: 0 };
      byItemMap[key].qty += Number(it.qty) || 0;
      byItemMap[key].amount = round2(byItemMap[key].amount + (Number(it.lineTotal) || 0));
    });
  });

  var byItem = Object.keys(byItemMap).map(function (k) { return byItemMap[k]; });
  byItem.sort(function (a, b) { return b.amount - a.amount; });

  return {
    totalSales: round2(totalSales),
    billCount: all.length,
    gstCollected: round2(gstCollected),
    byPaymentMethod: byPaymentMethod,
    byItem: byItem
  };
}

// ---------- One-time setup helper ----------
// Run this once from the Apps Script editor to create sheet tabs with headers.
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var defs = [
    [SHEET_STAFF, STAFF_HEADERS],
    [SHEET_DISHES, DISHES_HEADERS],
    [SHEET_SETTINGS, SETTINGS_HEADERS],
    [SHEET_BILLS, BILLS_HEADERS],
    [SHEET_ORDERS, ORDERS_HEADERS]
  ];
  defs.forEach(function (def) {
    var name = def[0], headers = def[1];
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  });

  // Backfills any DEFAULT_SETTINGS key not already present (e.g. TableCount
  // added after a Sheet was already set up), instead of only seeding
  // defaults the very first time this runs.
  var settingsSheet = ss.getSheetByName(SHEET_SETTINGS);
  var presentKeys = {};
  if (settingsSheet.getLastRow() >= 2) {
    settingsSheet.getRange(2, 1, settingsSheet.getLastRow() - 1, 1).getValues().forEach(function (row) {
      if (row[0]) presentKeys[row[0]] = true;
    });
  }
  Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
    if (!presentKeys[key]) settingsSheet.appendRow([key, DEFAULT_SETTINGS[key]]);
  });
}
