// 動作確認の自動化:サーバー(往復200msの遅延を模擬)とクライアントを起動し、ヘッドレスブラウザ2つで確かめる。
//  1. 同じルームに入れる
//  2. 遅延があっても自分の動きはすぐ反映され(予測)、サーバーと食い違わない
//  3. 止まっている相手を撃ち続けると倒せ、3秒後に復活する
//  4. 横に走り続ける相手を、画面に見えている位置で撃つと当たる(巻き戻し判定)
//  5. 購入した武器がサーバーに反映される
// 使い方: npm run e2e(ポート 2567 と 5173 を使う)
import { spawn } from 'node:child_process';
import { openPair, sid, teleport, startAiming, serverPlayer, stats } from './duel-lib.mjs';

const LATENCY = Number(process.env.LATENCY ?? 200);
const procs = [];
const run = (cmd, args, env = {}) => {
  const p = spawn(cmd, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    env: { ...process.env, ...env },
  });
  p.stdout.on('data', (d) => process.env.E2E_VERBOSE && process.stdout.write(d));
  p.stderr.on('data', (d) => process.env.E2E_VERBOSE && process.stderr.write(d));
  procs.push(p);
};
const stopAll = () =>
  procs.forEach((p) => {
    try {
      process.kill(-p.pid, 'SIGTERM');
    } catch {
      /* 終了済み */
    }
  });
async function waitFor(url, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).status < 500) return;
    } catch {
      /* まだ */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`timeout waiting for ${url}`);
}

const results = [];
const check = (name, ok, detail) => {
  results.push(ok);
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};

let browser;
try {
  run('npm', ['run', 'start', '-w', 'server'], { NOVA_DEBUG: '1', COLYSEUS_LATENCY: String(LATENCY) });
  run('npm', ['run', 'dev', '-w', 'client', '--', '--strictPort']);
  await waitFor('http://localhost:2567/matchmake/');
  await waitFor('http://localhost:5173/');

  const pair = await openPair();
  browser = pair.browser;
  const [a, b] = pair.pages;
  const [ida, idb] = [await sid(a), await sid(b)];
  const ids = await Promise.all(pair.pages.map((p) => p.evaluate(() => window.__nova.debug.room.roomId)));
  check('1. 2つのブラウザが同じルームに入れる', ids[0] === ids[1], `room ${ids[0]}`);

  // 2. 予測
  await teleport(a, 0, 18);
  await teleport(b, 0, 8);
  await a.waitForTimeout(1500);
  const rtt = Number(await a.textContent('#rtt'));
  const z0 = await a.evaluate(() => window.__nova.self.view.z);
  await a.keyboard.down('KeyS');
  await a.waitForTimeout(120);
  const z1 = await a.evaluate(() => window.__nova.self.view.z);
  await a.waitForTimeout(400);
  await a.keyboard.up('KeyS');
  check(
    '2a. 往復の遅延より早く、自分の動きが画面に出る',
    z1 - z0 > 0.05,
    `往復${rtt}ms、押して120ms後に ${(z1 - z0).toFixed(2)}m 動いた`,
  );
  await a.waitForTimeout(1200);
  const pred = await a.evaluate(() => window.__nova.self.sim.z);
  const truth = (await serverPlayer(a, ida)).z;
  check(
    '2b. 止まったあと、予測の位置とサーバーの位置が一致する',
    Math.abs(pred - truth) < 0.01,
    `予測 ${pred.toFixed(3)} / サーバー ${truth.toFixed(3)}`,
  );

  // 3. 止まった相手を倒す
  await teleport(a, 0, 18);
  await a.waitForTimeout(800);
  await startAiming(a, idb);
  await a.evaluate(() => (window.__nova.G.mouseDown = true));
  const killed = await a
    .waitForFunction((id) => !window.__nova.debug.room.state.players.get(id).alive, idb, { timeout: 15000 })
    .then(
      () => true,
      () => false,
    );
  await a.evaluate(() => (window.__nova.G.mouseDown = false));
  const kills = (await serverPlayer(a, ida)).kills;
  const seenShots = await b.evaluate(() => window.__nova.debug.remoteShotCount.n);
  check('3c. 撃たれた側にも相手の射撃(弾道と音)が届く', seenShots > 0, `${seenShots}回`);
  check('3a. 止まっている相手を撃ち続けると倒せる', killed && kills === 1, `A の撃破数 ${kills}`);
  const bDead = await b.evaluate(() => !window.__nova.self.alive);
  await a.waitForTimeout(3500);
  const respawned = (await serverPlayer(a, idb)).alive;
  check('3b. 倒された側は自分の死亡を知り、3秒後に復活する', bDead && respawned);

  // 4. 動く相手(巻き戻し判定)
  await teleport(b, 0, 8);
  await a.evaluate(() => {
    window.__nova.G.pend.fire = false;
  });
  await a.waitForTimeout(800);
  let stop = false;
  const strafe = (async () => {
    let k = 'KeyD';
    while (!stop) {
      await b.keyboard.down(k);
      await b.waitForTimeout(800);
      await b.keyboard.up(k);
      await b.evaluate(() => window.__nova.debug.room.send('debug:heal'));
      k = k === 'KeyD' ? 'KeyA' : 'KeyD';
    }
  })();
  await a.waitForTimeout(800);
  const s0 = await stats(a);
  for (let i = 0; i < 20; i++) {
    await a.evaluate(() => (window.__nova.G.pend.fire = true));
    await a.waitForTimeout(500);
  }
  await a.waitForTimeout(600);
  stop = true;
  await strafe;
  const s1 = await stats(a);
  const shots = s1.shots - s0.shots;
  const hits = s1.hits - s0.hits;
  check(
    '4. 走っている相手を、見えている位置で撃つと当たる(巻き戻し判定)',
    shots >= 18 && hits / shots >= 0.9,
    `${shots}発中${hits}発命中、往復${rtt}ms`,
  );

  // 5. 購入
  await b.evaluate(() => window.__nova.debug.room.send('buy', { weapon: 'sniper' }));
  await b.waitForTimeout(800);
  const w1 = await b.evaluate((id) => window.__nova.debug.room.state.players.get(id).w1, idb);
  const held = await b.evaluate(() => document.getElementById('sl1').textContent);
  check(
    '5. 購入した武器がサーバーと画面に反映される',
    held.includes('スナイパー'),
    `w1=${w1}、表示「${held}」`,
  );

  check('ページのエラーなし', pair.errors.length === 0, pair.errors.join(' / '));
} catch (e) {
  console.error(e);
  results.push(false);
} finally {
  await browser?.close();
  stopAll();
}
const ok = results.length > 0 && results.every(Boolean);
console.log(ok ? 'E2E OK' : 'E2E FAILED');
process.exit(ok ? 0 : 1);
