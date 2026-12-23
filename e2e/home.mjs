// ホーム・設定・練習場・待合室の入口の確認。サーバーなしで練習でき、あとから友達の部屋に入れることも見る。
// 使い方: node e2e/home.mjs(ポート 2567 と 5173 を使う)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new globalThis.URL('..', import.meta.url);
const run = (cwd, args, env = {}) =>
  spawn(process.execPath, args, {
    cwd: new globalThis.URL(cwd, root),
    stdio: 'ignore',
    env: { ...process.env, ...env },
  });
const procs = [
  run('server/', ['--import', 'tsx', 'src/index.ts'], { NOVA_DEBUG: '1' }),
  run('client/', ['../node_modules/vite/bin/vite.js', '--strictPort']),
];
let ok = true;
const check = (name, pass, detail = '') => {
  ok &&= pass;
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const visibleTexts = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('button, input, a')]
      .filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((e) => e.getAttribute('aria-label') || e.textContent.trim()),
  );

let browser;
try {
  for (const url of ['http://localhost:2567/health', 'http://localhost:5173/'])
    for (let i = 0; ; i++) {
      if (await fetch(url).catch(() => null)) break;
      if (i > 80) throw new Error(`起動しません: ${url}`);
      await new Promise((r) => setTimeout(r, 300));
    }
  browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('nova:hq', 'false'));
  await page.goto('http://localhost:5173/?render=0');
  await page.waitForFunction(() => !document.getElementById('play').disabled);
  const locked = () => page.waitForFunction(() => window.__nova.G.locked);
  const toHome = async () => {
    await page.evaluate(() => document.exitPointerLock());
    await page.waitForFunction(() => !window.__nova.G.locked);
    // ブラウザは、固定を外してすぐの再固定を断ることがある
    await page.waitForTimeout(1300);
  };

  const home = await visibleTexts(page);
  check(
    'ホームでいつも見える操作は、練習・友達と遊ぶ・すぐ対戦・ルール・設定の5つだけ',
    home.sort().join() === ['クリックで練習', '友達と遊ぶ', 'すぐ対戦', 'ルール', '設定'].sort().join(),
    home.join('・'),
  );

  // キーボードだけで、すべての操作に順に移れて、位置が見える
  const order = [];
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    order.push(
      await page.evaluate(() => {
        const e = document.activeElement;
        return getComputedStyle(e).outlineStyle === 'none' ? '(見えない)' : e.id;
      }),
    );
  }
  check(
    'Tab で5つの操作に順に移れ、選択中の位置が見える',
    [...order].sort().join() === 'friends,play,quick,rulesBtn,setBtn',
    order.join(' → '),
  );

  // 設定
  await page.click('#setBtn');
  const rows = await page.evaluate(() => document.getElementById('settings').innerText);
  const want = ['名前', 'Bot の強さ', '感度', '視野角', '音量', '画質', 'FPS', '操作'];
  await page.fill('#pname', 'テスト');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.id === 'setBtn');
  check(
    '設定に8つの項目があり、Esc で閉じると元の場所に戻る',
    want.every((w) => rows.includes(w)) && (await page.isHidden('#settings')),
  );
  const rulesOpens = [];
  await page.keyboard.press('KeyH');
  rulesOpens.push(await page.isVisible('#rules'));
  await page.keyboard.press('KeyH');
  await page.click('#rulesBtn');
  rulesOpens.push(await page.isVisible('#rules'));
  await page.keyboard.press('Escape');

  // 練習:1クリックで始まる
  await page.click('#play');
  await locked();
  check('1クリックで練習が始まる', true);
  const guide = () =>
    page.evaluate(() =>
      document.getElementById('guide').hidden ? '' : document.getElementById('guideT').textContent,
    );
  await page.waitForSelector('#guide:visible');
  const seen = [await guide()];
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__nova.self.sim.z < 23.5);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(200);
  seen.push(await guide());

  // 的5つを順に倒す(入力を作る直前に照準を合わせる)
  const downs = await page.evaluate(async () => {
    const n = window.__nova;
    const { aliveTargets } = await import('/src/practice.ts');
    const out = {};
    let id = '';
    const t0 = performance.now();
    n.debug.hooks.beforeCommand = () => {
      const list = aliveTargets();
      // ヘッドレスでは描画の間隔が揺れるので、ゲームの中の時計で測る
      const now = n.G.time;
      for (const k of Object.keys(out)) if (!out[k].up && list.some((t) => t.id === k)) out[k].up = now;
      if (id && !list.some((t) => t.id === id)) {
        out[id] ??= { down: now };
        id = '';
      }
      const t = list.find((o) => o.id === id) ?? list.find((o) => !out[o.id]);
      if (!t) return void (n.G.mouseDown = false);
      id = t.id;
      const s = n.self.sim;
      const [dx, dz] = [t.x - s.x, t.z - s.z];
      n.player.yaw = Math.atan2(-dx, -dz) - s.recY;
      n.player.pitch = Math.atan2(1 - 1.62, Math.hypot(dx, dz)) - s.recP;
      n.G.mouseDown = s.reloading <= 0;
    };
    while (performance.now() - t0 < 90000) {
      await new Promise((r) => setTimeout(r, 50));
      if (Object.keys(out).length === 5 && Object.values(out).every((o) => o.up)) break;
    }
    n.debug.hooks.beforeCommand = undefined;
    n.G.mouseDown = false;
    return Object.values(out).map((o) => o.up - o.down);
  });
  check(
    '的5つが倒せて、2秒で戻る',
    downs.length === 5 && downs.every((t) => Math.abs(t - 2) < 0.25),
    downs.map((t) => t.toFixed(2)).join('・') + '秒',
  );
  seen.push(await guide());

  await page.keyboard.press('KeyB');
  await page.click('#cards1 [data-k="smg"]');
  await locked();
  await page.waitForTimeout(200);
  seen.push(await guide());
  await page.evaluate(() => Object.assign(window.__nova.self.sim, { x: -21, y: 0, z: -12 }));
  await page.keyboard.down('KeyF');
  await page.waitForFunction(() => window.__nova.self.actKind === 1);
  await page.waitForFunction(() => document.getElementById('guide').hidden, null, { timeout: 40000 });
  await page.keyboard.up('KeyF');
  const steps = ['動く', '倒す', '買う', '置く'];
  check(
    '案内が 移動 → 射撃 → 購入 → 設置 の順に1文ずつ進み、終わると消える',
    seen.length === 4 && seen.every((s, i) => s.includes(steps[i])),
    seen.join(' → '),
  );
  await page.keyboard.press('KeyH');
  rulesOpens.push(await page.isVisible('#rules'));
  await page.keyboard.press('KeyH');
  await page.waitForTimeout(300);
  await toHome();
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('play').disabled);
  await page.click('#play');
  await locked();
  await page.waitForTimeout(300);
  check('案内を終えた人には、開き直しても出ない', (await guide()) === '');

  // 途中で飛ばす(初めての人)
  const fresh = await (await browser.newContext()).newPage();
  fresh.on('pageerror', (e) => errors.push(String(e)));
  await fresh.goto('http://localhost:5173/?render=0');
  await fresh.waitForFunction(() => !document.getElementById('play').disabled);
  await fresh.click('#play');
  await fresh.waitForFunction(() => window.__nova.G.locked && !document.getElementById('guide').hidden);
  await fresh.keyboard.press('KeyX');
  await fresh.waitForTimeout(300);
  check('案内は途中でも X で飛ばせる', await fresh.isHidden('#guide'));
  await fresh.context().close();

  // 友達と遊ぶ:1クリックで待合室。招待URLをコピーできる
  await toHome();
  await page.click('#friends');
  await page.waitForSelector('#lobby:not([hidden])');
  await page.waitForFunction(() => document.getElementById('invUrl').value.includes('?room='));
  await page.click('#invCopy');
  await page.waitForFunction(() => document.getElementById('invCopy').textContent === 'コピーしました');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  const url = await page.inputValue('#invUrl');
  check('「友達と遊ぶ」の1クリックで待合室に入り、招待URLをコピーできる', clip === url, clip);
  const me = await page.textContent('#tm0 li.me');
  check('設定で入れた名前が待合室に出る', me === 'テスト', me);
  await page.click('#rulesBtn');
  rulesOpens.push(await page.isVisible('#rules'));
  await page.keyboard.press('KeyH');

  // 試合中の H と、一時停止から部屋を出る
  await page.click('#lbStart');
  await page.waitForFunction(() => window.__nova.debug.room.state.round.phase === 'buy');
  await locked();
  await page.keyboard.press('KeyH');
  rulesOpens.push(await page.isVisible('#rules'));
  await page.keyboard.press('Escape');
  await page.waitForSelector('#leave:visible');
  const pause = await page.textContent('#play');
  check(
    'ルールが、ホーム(H と文字)・練習中・待合室・試合中のどこからでも開く',
    rulesOpens.length === 5 && rulesOpens.every(Boolean),
  );
  await page.click('#leave');
  await page.waitForFunction(() => document.getElementById('play').textContent === 'クリックで練習');
  const back = await page.evaluate(async () => {
    const { aliveTargets } = await import('/src/practice.ts');
    return {
      targets: aliveTargets().length,
      url: location.search,
      msg: document.getElementById('homeMsg').textContent,
    };
  });
  check(
    '部屋を出ると練習場のホームに戻る',
    pause === 'クリックで再開' && back.targets === 5 && !back.url.includes('room') && back.msg === '',
    `一時停止「${pause}」、的 ${back.targets}`,
  );
  check('ページのエラーなし', errors.length === 0, errors.join(' / '));
} catch (e) {
  console.error(e);
  ok = false;
} finally {
  await browser?.close();
  for (const p of procs) p.kill();
}
console.log(ok ? 'HOME OK' : 'HOME FAILED');
process.exit(ok ? 0 : 1);
