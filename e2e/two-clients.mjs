// サーバーとクライアントを起動し、ヘッドレスブラウザ2つが同じルームに入れるかを確かめる。
// 使い方: npm run e2e
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const SERVER_PORT = 2567;
const CLIENT_URL = 'http://localhost:5173/';

const procs = [];
function run(cmd, args) {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  p.stdout.on('data', (d) => process.env.E2E_VERBOSE && process.stdout.write(d));
  p.stderr.on('data', (d) => process.stderr.write(d));
  procs.push(p);
  return p;
}
function stopAll() {
  for (const p of procs) {
    try {
      process.kill(-p.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  }
}

async function waitFor(url, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`timeout waiting for ${url}`);
}

let ok = false;
try {
  run('npm', ['run', 'start', '-w', 'server']);
  run('npm', ['run', 'dev', '-w', 'client', '--', '--strictPort']);
  await waitFor(`http://localhost:${SERVER_PORT}/matchmake/`);
  await waitFor(CLIENT_URL);

  const browser = await chromium.launch();
  const pageErrors = [];
  const pages = [];
  for (let i = 0; i < 2; i++) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.goto(CLIENT_URL);
    await page.getByTestId('status').filter({ hasText: '接続しました' }).waitFor({ timeout: 10000 });
    pages.push(page);
  }
  for (const page of pages)
    await page.getByTestId('players').filter({ hasText: /^2$/ }).waitFor({ timeout: 10000 });

  const ids = await Promise.all(pages.map((p) => p.getByTestId('room-id').textContent()));
  const counts = await Promise.all(
    pages.map(async (p) => Number(await p.getByTestId('players').textContent())),
  );
  const errors = pageErrors.length;
  if (errors) console.error('page errors:', pageErrors);
  console.log('room ids:', ids, 'players seen:', counts);
  ok = ids[0] === ids[1] && counts.every((c) => c === 2) && errors === 0;
  await browser.close();
} catch (e) {
  console.error(e);
} finally {
  stopAll();
}
console.log(ok ? 'E2E OK: 2つのブラウザが同じルームに入れた' : 'E2E FAILED');
process.exit(ok ? 0 : 1);
