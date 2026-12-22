// One command for the browser walkthrough: builds the app pointed at the
// mock backend, starts the mock backend and a static server for the build,
// runs walkthrough.js, and stops both servers whatever happens.
// Usage (from tests/): npm run test:e2e
// Needs web/ dependencies installed (cd web && npm ci).
'use strict';
const { spawn, spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const WEB = path.join(ROOT, 'web');
const OUT = path.join(__dirname, '.dist');
const BACKEND_PORT = 8787;
const APP_PORT = 5199;
const children = [];

function stopAll() {
  for (const c of children) if (c.exitCode === null) c.kill();
}
process.on('exit', stopAll);
process.on('SIGINT', () => process.exit(130));

async function waitFor(url, label) {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${label} did not start (${url})`);
}

(async () => {
  console.log('Building the app against the mock backend...');
  const build = spawnSync('npx', ['vite', 'build', '--outDir', OUT, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: WEB,
    stdio: 'inherit',
    env: {
      ...process.env,
      // Real env vars take precedence over web/.env, so the real backend
      // URL never ends up in this build (or vice versa).
      VITE_APPS_SCRIPT_URL: `http://localhost:${BACKEND_PORT}/exec`,
      VITE_GOOGLE_CLIENT_ID: 'test-client',
    },
  });
  if (build.status !== 0) throw new Error('build failed');

  children.push(
    spawn('node', [path.join(__dirname, '../backend/mock-server.js'), path.join(ROOT, 'apps-script/Code.gs'), String(BACKEND_PORT), '250'], { stdio: 'ignore' }),
    spawn('npx', ['vite', 'preview', '--outDir', OUT, '--port', String(APP_PORT), '--strictPort'], { cwd: WEB, stdio: 'ignore' }),
  );
  await waitFor(`http://localhost:${BACKEND_PORT}/__log`, 'mock backend');
  await waitFor(`http://localhost:${APP_PORT}/`, 'app server');

  const run = spawnSync('node', [path.join(__dirname, 'walkthrough.js')], { stdio: 'inherit' });
  stopAll();
  process.exit(run.status ?? 1);
})().catch((e) => {
  console.error(e.message);
  stopAll();
  process.exit(1);
});
