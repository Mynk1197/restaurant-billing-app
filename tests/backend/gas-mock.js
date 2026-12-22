// In-memory stand-in for the Apps Script services Code.gs uses, so the real
// backend file can run under Node. Counts every spreadsheet service call
// (the expensive part on real Apps Script) per request.
'use strict';
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');

function toSigned(buf) {
  return Array.from(buf, (b) => (b > 127 ? b - 256 : b));
}
function toBuf(x) {
  if (typeof x === 'string') return Buffer.from(x, 'utf8');
  return Buffer.from(x.map((b) => (b < 0 ? b + 256 : b)));
}

function createEnv(opts = {}) {
  const counts = {};
  const bump = (k) => (counts[k] = (counts[k] || 0) + 1);
  const resetCounts = () => Object.keys(counts).forEach((k) => delete counts[k]);
  const now = opts.now || (() => new Date());

  // Emulates Sheets' value coercion: a numeric-looking string becomes a
  // Number unless the cell is formatted as plain text ('@').
  function coerce(v, fmt) {
    if (fmt === '@') return v === null || v === undefined ? '' : String(v);
    if (typeof v === 'string' && v.trim() !== '' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
    return v === null || v === undefined ? '' : v;
  }

  class Sheet {
    constructor(name) {
      this.name = name;
      this.rows = []; // array of arrays (row 1 = rows[0])
      this.formats = []; // parallel formats
    }
    getName() { return this.name; }
    getLastRow() { bump('getLastRow'); return this.rows.length; }
    getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); }
    _ensure(r, c) {
      while (this.rows.length < r) { this.rows.push([]); this.formats.push([]); }
      const row = this.rows[r - 1];
      while (row.length < c) row.push('');
      const f = this.formats[r - 1];
      while (f.length < c) f.push('');
    }
    getRange(a, b, c, d) {
      bump('getRange');
      if (typeof a === 'string') {
        const m = /^([A-Z]+)(\d*):([A-Z]+)(\d*)$/.exec(a);
        if (!m) throw new Error('mock: unsupported A1 ' + a);
        const col = (s) => s.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
        const r1 = m[2] ? Number(m[2]) : 1;
        const r2 = m[4] ? Number(m[4]) : Math.max(this.rows.length, 1);
        return new Range(this, r1, col(m[1]), r2 - r1 + 1, col(m[3]) - col(m[1]) + 1);
      }
      return new Range(this, a, b, c || 1, d || 1);
    }
    appendRow(values) {
      bump('appendRow');
      const r = this.rows.length + 1;
      this._ensure(r, values.length);
      values.forEach((v, i) => { this.rows[r - 1][i] = coerce(v, this.formats[r - 1][i]); });
      return this;
    }
    deleteRow(r) {
      bump('deleteRow');
      this.rows.splice(r - 1, 1);
      this.formats.splice(r - 1, 1);
    }
    insertRowsAfter() { return this; }
  }

  class Range {
    constructor(sheet, row, col, nr, nc) {
      if (row < 1 || col < 1 || nr < 1 || nc < 1) throw new Error(`mock: bad range ${row},${col},${nr},${nc}`);
      Object.assign(this, { sheet, row, col, nr, nc });
    }
    getRow() { return this.row; }
    getColumn() { return this.col; }
    getNumRows() { return this.nr; }
    getValues() {
      bump('getValues');
      counts.cellsRead = (counts.cellsRead || 0) + this.nr * this.nc;
      const out = [];
      for (let r = 0; r < this.nr; r++) {
        const src = this.sheet.rows[this.row - 1 + r] || [];
        const line = [];
        for (let c = 0; c < this.nc; c++) {
          const v = src[this.col - 1 + c];
          line.push(v === undefined ? '' : v);
        }
        out.push(line);
      }
      return out;
    }
    getDisplayValues() { return this.getValues().map((r) => r.map(String)); }
    getValue() { bump('getValue'); const v = (this.sheet.rows[this.row - 1] || [])[this.col - 1]; return v === undefined ? '' : v; }
    setValue(v) {
      bump('setValue');
      this.sheet._ensure(this.row, this.col);
      this.sheet.rows[this.row - 1][this.col - 1] = coerce(v, this.sheet.formats[this.row - 1][this.col - 1]);
      return this;
    }
    setValues(vals) {
      bump('setValues');
      if (vals.length !== this.nr || vals.some((r) => r.length !== this.nc)) throw new Error('mock: setValues dimension mismatch');
      this.sheet._ensure(this.row + this.nr - 1, this.col + this.nc - 1);
      vals.forEach((line, r) => line.forEach((v, c) => {
        this.sheet.rows[this.row - 1 + r][this.col - 1 + c] = coerce(v, this.sheet.formats[this.row - 1 + r][this.col - 1 + c]);
      }));
      return this;
    }
    setNumberFormat(f) {
      bump('setNumberFormat');
      this.sheet._ensure(this.row + this.nr - 1, this.col + this.nc - 1);
      for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) this.sheet.formats[this.row - 1 + r][this.col - 1 + c] = f;
      return this;
    }
    getNumberFormats() {
      bump('getNumberFormats');
      const out = [];
      for (let r = 0; r < this.nr; r++) {
        const f = this.sheet.formats[this.row - 1 + r] || [];
        const line = [];
        for (let c = 0; c < this.nc; c++) line.push(f[this.col - 1 + c] || 'General');
        out.push(line);
      }
      return out;
    }
    setNumberFormats(fs) {
      bump('setNumberFormats');
      this.sheet._ensure(this.row + this.nr - 1, this.col + this.nc - 1);
      fs.forEach((line, r) => line.forEach((f, c) => { this.sheet.formats[this.row - 1 + r][this.col - 1 + c] = f; }));
      return this;
    }
    createTextFinder(text) {
      bump('createTextFinder');
      const range = this;
      let entire = false;
      const finder = {
        matchEntireCell(b) { entire = b; return finder; },
        findNext() {
          bump('findNext');
          for (let r = 0; r < range.nr; r++) for (let c = 0; c < range.nc; c++) {
            const v = String((range.sheet.rows[range.row - 1 + r] || [])[range.col - 1 + c] ?? '');
            if (entire ? v === String(text) : v.includes(String(text))) return new Range(range.sheet, range.row + r, range.col + c, 1, 1);
          }
          return null;
        },
      };
      return finder;
    }
  }

  const sheets = new Map();
  const ss = {
    getSheetByName(n) { bump('getSheetByName'); return sheets.get(n) || null; },
    insertSheet(n) { const s = new Sheet(n); sheets.set(n, s); return s; },
  };

  const cache = new Map();
  const props = new Map();
  const tokeninfoCalls = [];

  const ctx = {
    console,
    JSON, Math, Date, Object, Array, String, Number, Error, parseInt, parseFloat, isNaN, encodeURIComponent, decodeURIComponent,
    SpreadsheetApp: { getActiveSpreadsheet() { bump('getActiveSpreadsheet'); return ss; }, flush() { bump('flush'); } },
    CacheService: { getScriptCache: () => ({
      get: (k) => { bump('cache.get'); const e = cache.get(k); return e && e.exp > Date.now() ? e.v : null; },
      put: (k, v, s) => { bump('cache.put'); cache.set(k, { v, exp: Date.now() + (s || 600) * 1000 }); },
      remove: (k) => { bump('cache.remove'); cache.delete(k); },
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => { bump('props.get'); return props.has(k) ? props.get(k) : null; },
      setProperty: (k, v) => { bump('props.set'); props.set(k, String(v)); },
    }) },
    UrlFetchApp: { fetch(url) {
      bump('UrlFetchApp.fetch');
      const tok = decodeURIComponent(new URL(url).searchParams.get('id_token') || '');
      tokeninfoCalls.push(tok);
      if (tok.startsWith('test:')) {
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ email: tok.slice(5), email_verified: 'true' }) };
      }
      return { getResponseCode: () => 400, getContentText: () => '{"error":"invalid_token"}' };
    } },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => toSigned(crypto.createHash(alg).update(toBuf(s)).digest()),
      computeHmacSha256Signature: (v, k) => toSigned(crypto.createHmac('sha256', toBuf(k)).update(toBuf(v)).digest()),
      base64EncodeWebSafe: (x) => toBuf(x).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: (s) => toSigned(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
      newBlob: (bytes) => ({ getDataAsString: () => toBuf(bytes).toString('utf8') }),
      getUuid: () => crypto.randomUUID(),
      formatDate(d, tz, fmt) {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
          .formatToParts(d).map((x) => [x.type, x.value]));
        return fmt.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour === '24' ? '00' : p.hour).replace('mm', p.minute).replace('ss', p.second);
      },
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return s; } }) },
  };
  // Lets tests pin "now" for date-window logic.
  if (opts.now) {
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...a) { if (a.length === 0) super(opts.now().getTime()); else super(...a); }
      static now() { return opts.now().getTime(); }
    }
    ctx.Date = FakeDate;
  }
  vm.createContext(ctx);
  return { ctx, sheets, counts, resetCounts, cache, props, tokeninfoCalls, ss };
}

function loadBackend(file, opts) {
  const env = createEnv(opts);
  vm.runInContext(fs.readFileSync(file, 'utf8'), env.ctx, { filename: file });
  env.ctx.setupSheets();
  env.call = (params) => {
    env.resetCounts();
    const out = env.ctx.doGet({ parameter: params });
    const json = JSON.parse(out.getContent());
    return { json, counts: { ...env.counts } };
  };
  return env;
}

module.exports = { loadBackend };
