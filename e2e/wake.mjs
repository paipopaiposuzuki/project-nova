// 起動待ちの確認:本番と同じ形(画面は静的サイト、サーバーは別)で、サーバーが眠っているところから試す。
// 使い方: node e2e/wake.mjs(ポート 2567 と 5180 を使う。client/dist を作り直す)
//   DELAY=60 … サーバーを起こすまでの秒数(既定は8秒)。本番の起動は約1分
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const DELAY = Number(process.env.DELAY ?? 8);
const SITE = 'http://localhost:5180';
const SERVER = 'http://localhost:2567';
const root = new globalThis.URL('..', import.meta.url);
const client = new globalThis.URL('client/', root);
const VITE = '../node_modules/vite/bin/vite.js';
const dist = mkdtempSync(join(tmpdir(), 'nova-site-'));
const build = (args, env) => {
  const r = spawnSync(process.execPath, [VITE, 'build', ...args], {
    cwd: client,
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) throw new Error(String(r.stderr));
};
const procs = [];
const start = (cwd, args, env = {}) =>
  procs.push(spawn(process.execPath, args, { cwd, stdio: 'ignore', env: { ...process.env, ...env } }));
let ok = true;
const check = (name, pass, detail = '') => {
  ok &&= pass;
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const text = (page, id) => page.evaluate((id) => document.getElementById(id).textContent, id);
const waitText = (page, id, part, ms) =>
  page.waitForFunction(([id, part]) => document.getElementById(id).textContent.includes(part), [id, part], {
    timeout: ms,
    polling: 100,
  });

let browser;
try {
  // 静的サイト用(サーバーの住所を埋め込む)と、サーバーが配る用(今までの URL)
  build(['--outDir', dist, '--emptyOutDir'], { VITE_SERVER_URL: SERVER });
  build([], { VITE_SERVER_URL: '' });
  start(client, [VITE, 'preview', '--outDir', dist, '--port', '5180', '--strictPort']);
  for (let i = 0; !(await fetch(SITE).catch(() => null)); i++) {
    if (i > 50) throw new Error('画面が起動しません');
    await new Promise((r) => setTimeout(r, 200));
  }
  if (await fetch(`${SERVER}/health`).catch(() => null))
    throw new Error('2567 番で別のサーバーが動いています');
  browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  const open = async (url) => {
    const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => errors.push(String(e)));
    page.navs = 0;
    page.on('domcontentloaded', () => page.navs++);
    await page.addInitScript(() => localStorage.setItem('nova:hq', 'false'));
    page.bytes = 0;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.loadingFinished', (e) => (page.bytes += e.encodedDataLength));
    await page.goto(url, { waitUntil: 'commit' });
    return page;
  };

  // 1. サーバーが止まっていても、すぐ練習できる
  const t0 = Date.now();
  const a = await open(SITE);
  await a.waitForFunction(() => document.getElementById('play') && !document.getElementById('play').disabled);
  await a.click('#play');
  await a.waitForFunction(() => document.pointerLockElement);
  const sec = (Date.now() - t0) / 1000;
  check('サーバーが止まっていても、開いて5秒以内に練習を始められる', sec < 5, `${sec.toFixed(1)}秒`);
  await waitText(a, 'notice', 'サーバーを起動しています', 10000);
  check('練習中に「サーバーを起動しています」と出る', true);
  await a.waitForLoadState('networkidle').catch(() => {});
  check('最初の読み込みが、フォントを含めて8MB以下', a.bytes < 8e6, `${(a.bytes / 1e6).toFixed(2)}MB`);

  // 2. 招待 URL(部屋は、サーバーが眠ったときに消えている)を2人が開く
  const b = await open(`${SITE}/?room=Invite_01`);
  const c = await open(`${SITE}/?room=Invite_01`);
  await waitText(b, 'homeMsg', '待合室に入ります', 40000);
  check('招待URLで開いた人に、起動後に待合室へ入ることを知らせる', true, await text(b, 'homeMsg'));

  // 3. サーバーを遅れて起動する
  const wait = Math.max(0, DELAY * 1000 - (Date.now() - t0));
  await a.waitForTimeout(wait);
  start(new globalThis.URL('server/', root), ['--import', 'tsx', 'src/index.ts'], {
    NODE_ENV: 'production',
    NOVA_PUBLIC_URL: SITE,
  });
  await waitText(a, 'notice', '準備ができました', 30000);
  check(`サーバーが${DELAY}秒後に起きると、読み込み直さずに知らせが出る`, a.navs === 1);
  for (const p of [b, c]) await p.waitForSelector('#lobby:not([hidden])', { timeout: 20000 });
  await b.waitForFunction(() => document.querySelectorAll('#lobby li:not(.bot)').length === 2);
  const inv = await b.inputValue('#invUrl');
  check(
    '招待URLで開いた2人が、自動で同じ待合室に入る。招待URLは静的サイトの住所のまま',
    inv === `${SITE}/?room=Invite_01` && inv === (await c.inputValue('#invUrl')) && b.navs === 1,
    inv,
  );

  // 4. 練習していた人が、そのまま対戦に入れる
  await a.evaluate(() => document.exitPointerLock());
  await a.click('#quick');
  await a.waitForFunction(() => !document.getElementById('rnd').hidden);
  check('練習していた人が、読み込み直さずに「すぐ対戦」に入れる', a.navs === 1);

  for (const p of [a, b, c]) await p.context().close();

  // 5. 今までの URL(サーバーが画面も配る)でも遊べる
  const d = await open(SERVER);
  await d.waitForFunction(() => document.getElementById('play') && !document.getElementById('play').disabled);
  await d.click('#friends');
  await d.waitForFunction(() => document.getElementById('invUrl').value.includes('?room='));
  const old = await d.inputValue('#invUrl');
  check(
    '今までのURLでも待合室に入れ、招待URLは静的サイトの住所になる',
    old.startsWith(`${SITE}/?room=`),
    old,
  );

  // 6. 練習しているうちにサーバーがまた眠っても、押せば起きるのを待って入る
  await d.click('#lbLeave');
  await d.waitForSelector('#friends:visible');
  procs.pop().kill();
  await new Promise((r) => setTimeout(r, 1000));
  await d.click('#friends');
  await waitText(d, 'homeMsg', '待合室に入ります', 15000);
  start(new globalThis.URL('server/', root), ['--import', 'tsx', 'src/index.ts'], { NODE_ENV: 'production' });
  await d.waitForSelector('#lobby:not([hidden])', { timeout: 30000 });
  check('遊んでいる途中でサーバーが眠っても、起きるのを待って待合室に入れる', d.navs === 1);
  check('ページのエラーなし', errors.length === 0, errors.join(' / '));
} catch (e) {
  console.error(e);
  ok = false;
} finally {
  await browser?.close();
  for (const p of procs) p.kill();
  rmSync(dist, { recursive: true, force: true });
}
console.log(ok ? 'WAKE OK' : 'WAKE FAILED');
process.exit(ok ? 0 : 1);
