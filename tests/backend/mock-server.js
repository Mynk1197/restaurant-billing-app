// Serves Code.gs over HTTP like the Apps Script /exec endpoint, on an
// in-memory sheet seeded with one staff account, settings and 5 dishes,
// for driving the real frontend in a browser (see e2e/run.js).
// Usage: node backend/mock-server.js [Code.gs] [port] [latencyMs]
// Test-only endpoints: /__reset (fresh sheet), /__mode?m=forbidden|ok
// (simulate Google's 403 page), /__log (requests so far), /__sheet (rows).
'use strict';
const http = require('http');
const path = require('path');
const { loadBackend } = require('./gas-mock');
const [fileArg, port = '8787', latency = '250'] = process.argv.slice(2);
const file = fileArg || path.join(__dirname, '../../apps-script/Code.gs');

let env;
function seed() {
env = loadBackend(file);
env.sheets.get('Staff').appendRow(['staff@example.com', 'Priya']);
const seedToken = env.call({ action: 'login', idToken: 'test:staff@example.com' }).json.data.sessionToken;
const call = (p) => env.call({ idToken: seedToken, ...p });
call({ action: 'saveSettings', settings: JSON.stringify({ RestaurantName: 'Spice Hub', Address: 'MG Road, Pune', Phone: '9876543210', SGSTRate: '2.5', CGSTRate: '2.5', TableCount: '6' }) });
for (const [n, c, p] of [['Paneer Tikka', 'Starter (Veg)', 240], ['Chicken 65', 'Starter (Non-Veg)', 280], ['Dal Makhani', 'Main Course (Veg)', 260], ['Butter Naan', 'Side Dish', 45], ['Sweet Lassi', 'Beverage', 80]]) {
  call({ action: 'saveDish', dish: JSON.stringify({ Name: n, Category: c, Price: p }) });
}
}
seed();

const log = [];
let mode = 'ok'; // 'ok' | 'forbidden' (Google's 403 HTML page, no CORS)

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/__log') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(log));
  }
  if (url.pathname === '/__reset') {
    seed();
    log.length = 0;
    mode = 'ok';
    res.writeHead(200);
    return res.end('reset');
  }
  if (url.pathname === '/__mode') {
    mode = url.searchParams.get('m') || 'ok';
    res.writeHead(200);
    return res.end(mode);
  }
  if (url.pathname === '/__sheet') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(Object.fromEntries([...env.sheets].map(([k, s]) => [k, s.rows]))));
  }
  const params = Object.fromEntries(url.searchParams);
  setTimeout(() => {
    if (mode === 'forbidden') {
      res.writeHead(403, { 'Content-Type': 'text/html' });
      return res.end('<!DOCTYPE html><html><head><title>Access denied</title></head><body>You need access</body></html>');
    }
    const { json, counts } = env.call(params);
    log.push({ action: params.action, ok: json.ok, error: json.error, cellsRead: counts.cellsRead || 0 });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(json));
  }, Number(latency));
}).listen(Number(port), () => console.log('mock backend on :' + port));
