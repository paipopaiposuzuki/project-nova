// 本番の形での通し確認:npm run build のあと、NODE_ENV=production で npm start し、テスト用の命令を使わず、
// 画面の操作だけで、待合室 → 購入 → 戦闘 → 得点表 → 試合の結果 → もう1回 → 読み込み直し → チーム替え → 退出 まで進める。
// 使い方: node e2e/prod.mjs(ポート 2567 を使う。client/dist を作り直す。約1分)
import { spawn, spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new globalThis.URL('..', import.meta.url));
const SITE = 'http://localhost:2567';
// 時間のかかる段階だけを短くする(数値の上書きは、本番でも使う仕組み)
const tuning = join(tmpdir(), `nova-prod-${process.pid}.json`);
writeFileSync(
  tuning,
  JSON.stringify({
    round: { buy: 7, combat: 12, roundEnd: 2, detonate: 10 },
    match: { roundsToWin: 2, halfLength: 1 },
  }),
);
let ok = true;
const check = (name, pass, detail = '') => {
  ok &&= pass;
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const built = spawnSync('npm', ['run', 'build'], {
  cwd: root,
  shell: true,
  env: { ...process.env, VITE_SERVER_URL: '' },
});
check('npm run build が通る', built.status === 0, built.status === 0 ? '' : String(built.stderr).slice(-400));
const server = spawn('npm', ['start'], {
  cwd: root,
  stdio: 'ignore',
  detached: true,
  env: { ...process.env, NODE_ENV: 'production', NOVA_TUNING: tuning, NOVA_DEBUG: '' },
});

let browser;
try {
  let health = null;
  for (let i = 0; !health; i++) {
    health = await fetch(`${SITE}/health`)
      .then((r) => r.json())
      .catch(() => null);
    if (i > 60) throw new Error('サーバーが起動しません');
    await new Promise((r) => setTimeout(r, 300));
  }
  browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  const open = async (name, url) => {
    const page = await (await browser.newContext({ viewport: { width: 480, height: 270 } })).newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
    await page.addInitScript((n) => {
      localStorage.setItem('nova:hq', 'false');
      localStorage.setItem('nova:name', JSON.stringify(n));
    }, name);
    await page.goto(url);
    return page;
  };
  const text = (p, id) => p.evaluate((id) => document.getElementById(id).textContent, id);
  const phaseIs = (p, t, ms = 60000) =>
    p.waitForFunction((t) => document.getElementById('phL').textContent === t, t, {
      timeout: ms,
      polling: 100,
    });

  const a = await open('ホスト', SITE);
  await a.waitForSelector('#play:enabled');
  check('テスト用の入口が、本番の画面に残っていない', await a.evaluate(() => !('__nova' in window)));
  await a.waitForSelector('#friends:enabled');
  await a.click('#friends');
  await a.waitForFunction(() => document.getElementById('invUrl').value.includes('?room='));
  const invite = new globalThis.URL(await a.inputValue('#invUrl'));
  const b = await open('ともだち', `${SITE}/${invite.search}`);
  await b.waitForSelector('#lobby li.me');
  await a.waitForFunction(() => document.querySelectorAll('#lobby li:not(.bot)').length === 2);
  check('招待URLで友達が待合室に入る', true, (await a.locator('#lobby li').allTextContents()).join('・'));

  await a.click('#lbStart');
  await phaseIs(a, '購入');
  // 購入:初期資金800で、キーボードからアーマーを買う
  await a.waitForFunction(() => document.pointerLockElement);
  await a.keyboard.press('KeyB');
  await a.waitForSelector('#buy:not([hidden])');
  await a.focus('[data-k="lightArmor"]');
  await a.keyboard.press('Enter');
  await a.waitForFunction(() => document.getElementById('buyMoney').textContent === '400', null, {
    timeout: 4000,
  });
  await a.keyboard.press('KeyB');
  await a.waitForSelector('#buy', { state: 'hidden' });
  check(
    '購入できる',
    (await text(a, 'arN')) === '25' || (await text(a, 'buyMoney')) === '400',
    '所持金 800 → 400',
  );

  await phaseIs(a, '');
  await a.keyboard.down('Tab');
  await a.waitForSelector('#board:not([hidden])');
  const rows = await a.locator('#boardRows tbody tr').count();
  await a.keyboard.up('Tab');
  check('戦闘に入り、得点表に6人が出る', rows === 6);

  for (const p of [a, b]) await p.waitForSelector('#again:visible', { timeout: 120000 });
  check(
    '試合が最後まで進み、結果が出る',
    /試合に(勝利|敗北)/.test(await text(a, 'boardT')),
    `${await text(a, 'scU')} - ${await text(a, 'scE')}`,
  );
  await a.click('#again');
  await b.click('#again');
  await phaseIs(a, '購入', 5000);
  check(
    '全員の「もう1回」で、次の試合が始まる',
    (await text(a, 'scU')) === '0' && (await text(a, 'scE')) === '0',
  );

  await a.reload();
  await a.waitForFunction(() => !document.getElementById('rnd').hidden);
  await b.waitForTimeout(500);
  await a.click('#play');
  await a.waitForFunction(() => document.pointerLockElement);
  await a.keyboard.down('Tab');
  await a.waitForSelector('#board:not([hidden])');
  const names = await a.locator('#boardRows tbody th').allTextContents();
  await a.keyboard.up('Tab');
  check(
    '試合中に読み込み直しても、同じ席に戻る',
    names.length === 6 &&
      names.filter((n) => n.startsWith('ホスト')).length === 1 &&
      !names.some((n) => n.includes('切断中')),
    names.join('・'),
  );

  for (const p of [a, b]) await p.waitForSelector('#teams:visible', { timeout: 120000 });
  await b.click('#teams');
  for (const p of [a, b]) await p.waitForSelector('#lobby:not([hidden])');
  await b.click('#lbLeave');
  await b.waitForSelector('#friends:visible');
  check('チーム替えで待合室へ戻り、部屋を出ると練習場に戻る', (await text(b, 'play')) === 'クリックで練習');
  check('ページと通信のエラーなし', errors.length === 0, errors.join(' / '));
} catch (e) {
  console.error(e);
  ok = false;
} finally {
  await browser?.close();
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill();
  }
  rmSync(tuning, { force: true });
}
console.log(ok ? 'PROD OK' : 'PROD FAILED');
process.exit(ok ? 0 : 1);
