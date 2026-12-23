// 切断からの復帰の確認(往復200msの遅延つき):通信を10秒切る・読み込み直す・閉じて開き直す・倒されてラウンドをまたぐ・
// 同じ URL を2つ開く・61秒戻らない・自分で出る。使い方: node e2e/reconnect.mjs(ポート 2567 と 5173 を使う。約90秒)
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enterGame, teleport } from './duel-lib.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new globalThis.URL('..', import.meta.url);
// 撃たれたり設置の報酬が入ったりして結果が変わらないように、Bot は撃たせず、設置も終わらないようにし、戦闘を長くする
const tuning = join(tmpdir(), `nova-reconnect-${process.pid}.json`);
writeFileSync(
  tuning,
  JSON.stringify({ round: { combat: 600, plant: 900 }, bots: { easy: { reactMin: 900 } } }),
);
const run = (cwd, args, env = {}) =>
  spawn(process.execPath, args, {
    cwd: new globalThis.URL(cwd, root),
    stdio: 'ignore',
    env: { ...process.env, ...env },
  });
const procs = [
  run('server/', ['--import', 'tsx', 'src/index.ts'], {
    NOVA_DEBUG: '1',
    NOVA_TUNING: tuning,
    COLYSEUS_LATENCY: '200',
  }),
  run('client/', ['../node_modules/vite/bin/vite.js', '--strictPort']),
];
let ok = true;
const check = (name, pass, detail = '') => {
  ok &&= pass;
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const HOME = 'http://localhost:5173/?render=0';
const send = (p, t, m) => p.evaluate(([t, m]) => window.__nova.debug.room.send(t, m), [t, m]);
const phase = (p) => p.evaluate(() => window.__nova.debug.room.state.round.phase);
/** 本人から見た自分の席 */
const seat = (p) =>
  p.evaluate(() => {
    const r = window.__nova.debug.room;
    const me = r.state.players.get(r.sessionId);
    const s = r.state.scores.get(r.sessionId);
    return {
      id: r.sessionId,
      name: me.name,
      money: me.money,
      w1: me.w1,
      w2: me.w2,
      armor: me.armor,
      group: me.group,
      kills: s.kills,
      deaths: s.deaths,
    };
  });
const names = (p) =>
  p.evaluate(() =>
    [...window.__nova.debug.room.state.scores.values()]
      .filter((s) => !s.isBot)
      .map((s) => s.name)
      .sort(),
  );
const ready = (p) =>
  p.waitForFunction(() => window.__nova?.debug.selfState && window.__nova.debug.room, null, {
    timeout: 30000,
  });
const same = (a, b) => {
  const diff = Object.keys(a).filter((k) => a[k] !== b[k]);
  if (diff.length) console.log('  違い:', diff.map((k) => `${k} ${a[k]} → ${b[k]}`).join('、'));
  return diff.length === 0;
};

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
  const errors = [];
  const person = async (name) => {
    const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });
    await ctx.addInitScript((n) => {
      if (!location.protocol.startsWith('http')) return;
      localStorage.setItem('nova:hq', 'false');
      localStorage.setItem('nova:botLevel', '"easy"');
      localStorage.setItem('nova:name', JSON.stringify(n));
    }, name);
    ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(String(e))));
    return ctx;
  };
  const [ca, cb, cc, cd] = [
    await person('あき'),
    await person('びわ'),
    await person('しの'),
    await person('どい'),
  ];
  let a = await ca.newPage();
  await a.goto(HOME);
  await a.waitForSelector('#friends:enabled');
  await a.click('#friends');
  await a.waitForSelector('#lobby:not([hidden]) li.me');
  const room = await a.evaluate(() => window.__nova.debug.room.roomId);
  const url = `http://localhost:5173/?room=${room}&render=0`;
  const [b, c, d] = [await cb.newPage(), await cc.newPage(), await cd.newPage()];
  for (const p of [b, c, d]) {
    await p.goto(url);
    await p.waitForSelector('#lobby:not([hidden]) li.me');
  }

  // 待合室で読み込み直しても、部屋を作った人のまま
  await a.reload();
  await a.waitForSelector('#lobby:not([hidden]) li.me');
  await a.waitForSelector('#lbStart:visible');
  check(
    '待合室で読み込み直しても席に戻り、開始できる',
    (await names(a)).length === 4,
    (await names(a)).join('・'),
  );

  await a.click('#lbStart');
  await ready(a);
  await a.waitForFunction(() => window.__nova.debug.room.state.round.phase === 'buy');
  await enterGame(a);
  await send(a, 'debug:money', { money: 7000 });
  await a.waitForTimeout(600);
  await send(a, 'buy', { weapon: 'rifle' });
  await send(a, 'buy', { weapon: 'lightArmor' });
  await a.waitForTimeout(600);
  await send(a, 'debug:skip');
  await a.waitForFunction(() => window.__nova.debug.room.state.round.phase === 'combat');
  await a.waitForTimeout(400);

  // c は閉じたまま戻らない(61秒後に席がなくなる)。d は自分で出る(すぐなくなる)
  await c.close();
  const closedAt = Date.now();
  await d.waitForSelector('#leave:visible');
  await d.click('#leave');
  await a.waitForTimeout(700);
  const after = await names(b);
  check(
    '自分で「部屋を出る」と、席はすぐなくなる。閉じただけの人の席は残る',
    after.join() === 'あき,しの,びわ',
    after.join('・'),
  );

  // 1. 戦闘中に通信を10秒切る
  await teleport(a, 0, 18);
  await a.waitForTimeout(500);
  const s0 = await seat(a);
  await ca.setOffline(true);
  await a.waitForFunction(
    () => document.getElementById('notice').textContent.includes('つなぎ直しています'),
    null,
    {
      timeout: 6000,
    },
  );
  await b.waitForTimeout(9000);
  // 切断中の体を、サーバーの側から見る(b と a は味方とは限らないので、得点表の印だけを見る)
  const mark = await b.evaluate((id) => window.__nova.debug.room.state.scores.get(id).connected, s0.id);
  await b.waitForTimeout(1000);
  await ca.setOffline(false);
  const t0 = Date.now();
  const op = await a.evaluate(
    () =>
      new Promise((resolve) => {
        // 復帰した瞬間から、前へ進む操作が画面とサーバーに効くまで
        const n = window.__nova;
        const room = n.debug.room;
        let from = null;
        room.onReconnect.once(() => {
          room.onStateChange.once((s) => (from = s.players.get(room.sessionId).z));
          const t = performance.now();
          let z = null;
          const tick = () => {
            n.G.keys.KeyS = true;
            const me = room.state.players.get(room.sessionId);
            if (!room.reconnection.isReconnecting && n.debug.selfState) {
              z ??= n.self.view.z;
              if (Math.abs(n.self.view.z - z) > 0.3) {
                n.G.keys.KeyS = false;
                return resolve({ ms: performance.now() - t, alive: me.alive, from });
              }
            }
            if (performance.now() - t > 8000) return resolve({ ms: Infinity });
            requestAnimationFrame(tick);
          };
          tick();
        });
      }),
  );
  const back = Date.now() - t0;
  await a.waitForTimeout(800);
  const s1 = await seat(a);
  check(
    '戦闘中に通信を10秒切って戻ると、所持金・武器・成績・チームが同じ',
    same(s0, s1) && mark === false,
    `つなぎ直しまで ${back - Math.round(op.ms)}ms、所持金 ${s1.money}、武器 ${s1.w1}`,
  );
  check(
    '切断中は Bot が体を動かしていた',
    Math.abs(op.from - 18) > 3,
    `切れたとき z=18、戻ったとき z=${op.from?.toFixed(1)}`,
  );
  check('復帰してから1秒以内に、本人が操作できる', op.ms < 1000, `${Math.round(op.ms)}ms`);
  await a.waitForTimeout(700);
  const drift = await a.evaluate(() => {
    const r = window.__nova.debug.room;
    const p = r.state.players.get(r.sessionId);
    return Math.hypot(p.x - window.__nova.self.sim.x, p.z - window.__nova.self.sim.z);
  });
  check('復帰後も、予測の位置とサーバーの位置が一致する', drift < 0.05, `ずれ ${drift.toFixed(3)}m`);

  // 2. 戦闘中に読み込み直す
  await a.reload();
  await ready(a);
  await a.waitForTimeout(600);
  const s2 = await seat(a);
  check(
    '戦闘中に読み込み直しても、続きから遊べる',
    same(s0, s2) && (await phase(a)) === 'combat',
    `席 ${s2.id === s0.id}`,
  );
  check(
    '同じ人が2人にならない',
    (await names(b)).filter((n) => n === 'あき').length === 1,
    (await names(b)).join('・'),
  );

  // 3. 同じ URL をもう1つのタブで開いても、元の席は取られない
  const twin = await ca.newPage();
  await twin.goto(url);
  await ready(twin);
  const [tid, still] = [(await seat(twin)).id, await seat(a)];
  check(
    '遊んでいる最中に同じURLを別のタブで開いても、元の席は取られない',
    tid !== s0.id && still.id === s0.id,
  );
  await twin.evaluate(() => window.__nova.debug.room.leave());
  await twin.waitForTimeout(500);
  await twin.close();

  // 4. 倒されて、閉じている間にラウンドをまたぐ → 開き直す
  await send(a, 'debug:kill');
  await a.waitForTimeout(600);
  await a.close();
  await b.waitForTimeout(500);
  await send(b, 'debug:skip');
  await b.waitForFunction(() => window.__nova.debug.room.state.round.phase !== 'combat', null, {
    timeout: 8000,
  });
  await b.waitForTimeout(400);
  if ((await phase(b)) === 'end') await send(b, 'debug:skip');
  await b.waitForFunction(() => window.__nova.debug.room.state.round.num === 2, null, { timeout: 8000 });
  a = await ca.newPage();
  await a.goto(url);
  await ready(a);
  await a.waitForTimeout(600);
  const s3 = await seat(a);
  const alive = await a.evaluate(() => window.__nova.self.alive);
  check(
    '倒されたあとに閉じ、次のラウンドで開き直すと、同じ席で復活している(武器は倒されたので初期装備)',
    s3.id === s0.id && s3.group === s0.group && s3.deaths === s0.deaths + 1 && s3.w1 === -1 && alive,
    `倒された数 ${s3.deaths}、所持金 ${s0.money} → ${s3.money}`,
  );

  // 4b. ブラウザのページが急に落ちた(閉じる処理が走らない)
  const s4 = await seat(a);
  await a.waitForTimeout(1200);
  await a.goto('chrome://crash').catch(() => {});
  a = await ca.newPage();
  await a.goto(url);
  await ready(a);
  await a.waitForTimeout(500);
  check('ページが急に落ちても、開き直すと同じ席に戻る', (await seat(a)).id === s4.id);

  // 5. 61秒戻らなかった人の席
  await b.waitForTimeout(Math.max(0, 55_000 - (Date.now() - closedAt)));
  const held = (await names(b)).includes('しの');
  const heldAt = (Date.now() - closedAt) / 1000;
  await b.waitForTimeout(Math.max(0, 61_000 - (Date.now() - closedAt)));
  const gone = !(await names(b)).includes('しの');
  check('60秒までは席が残り、61秒後には席がない', held && gone, `${heldAt.toFixed(0)}秒では残っている`);
  check('ページのエラーなし', errors.length === 0, errors.join(' / '));
} catch (e) {
  console.error(e);
  ok = false;
} finally {
  await browser?.close();
  for (const p of procs) p.kill();
  rmSync(tuning, { force: true });
}
console.log(ok ? 'RECONNECT OK' : 'RECONNECT FAILED');
process.exit(ok ? 0 : 1);
