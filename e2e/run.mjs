// 動作確認の自動化:サーバー(往復200msの遅延を模擬)とクライアントを起動し、ヘッドレスブラウザ2つで確かめる。
// 使い方: npm run e2e(ポート 2567 と 5173 を使う。LATENCY=0 で遅延なし、E2E_VERBOSE=1 でログ)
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

const send = (page, type, msg) => page.evaluate(([t, m]) => window.__nova.debug.room.send(t, m), [type, msg]);
const round = (page) =>
  page.evaluate(() => {
    const r = window.__nova.debug.room.state.round;
    return {
      phase: r.phase,
      num: r.num,
      s0: r.score0,
      s1: r.score1,
      winner: r.winner,
      reason: r.reason,
      mw: r.matchWinner,
    };
  });
const waitPhase = (page, phase, ms = 15000) =>
  page.waitForFunction((ph) => window.__nova.debug.room.state.round.phase === ph, phase, { timeout: ms });
/** 次の段階へ進める(残り時間を0にする) */
async function skipTo(page, phase) {
  for (let i = 0; i < 6; i++) {
    if ((await round(page)).phase === phase) return;
    await send(page, 'debug:skip');
    await page.waitForTimeout(400);
  }
  await waitPhase(page, phase);
}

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
  await send(a, 'debug:restart');
  await a.waitForTimeout(800);
  const info = await a.evaluate(() => {
    const s = window.__nova.debug.room.state;
    return {
      size: s.players.size,
      bots: [...s.players.values()].filter((p) => p.isBot).length,
      roomId: window.__nova.debug.room.roomId,
    };
  });
  const roomB = await b.evaluate(() => window.__nova.debug.room.roomId);
  check(
    '1. 同じルームに入り、足りない人数は Bot で埋まって3対3になる',
    info.roomId === roomB && info.size === 6 && info.bots === 4,
    `${info.size}人(Bot ${info.bots})`,
  );
  const teams = [
    await a.evaluate(() => window.__nova.self.team),
    await b.evaluate(() => window.__nova.self.team),
  ];
  check('   2人は別のチーム', teams[0] === 'attack' && teams[1] === 'defense', teams.join(' / '));

  // 2. 購入
  await send(a, 'debug:money', { money: 4000 });
  await a.waitForTimeout(600);
  await send(a, 'buy', { weapon: 'rifle' });
  await send(a, 'buy', { weapon: 'lightArmor' });
  await a.waitForTimeout(800);
  const bought = await a.evaluate(() => ({
    money: window.__nova.self.money,
    armor: window.__nova.self.armor,
    slot: document.getElementById('sl1').textContent,
  }));
  check(
    '2. 購入フェーズに買え、所持金が減り、画面に出る',
    bought.money === 700 && bought.armor === 25 && bought.slot.includes('ライフル'),
    `所持金 ${bought.money}、アーマー ${bought.armor}、「${bought.slot}」`,
  );

  // ここからは人2人だけで確かめる
  await send(a, 'debug:nobots');
  await skipTo(a, 'combat');

  // 3. 予測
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
    '3a. 往復の遅延より早く、自分の動きが画面に出る',
    z1 - z0 > 0.05,
    `往復${rtt}ms、押して120ms後に ${(z1 - z0).toFixed(2)}m 動いた`,
  );
  await a.waitForTimeout(1200);
  const pred = await a.evaluate(() => window.__nova.self.sim.z);
  const truth = (await serverPlayer(a, ida)).z;
  check(
    '3b. 止まったあと、予測の位置とサーバーの位置が一致する',
    Math.abs(pred - truth) < 0.01,
    `予測 ${pred.toFixed(3)} / サーバー ${truth.toFixed(3)}`,
  );

  // 4. 動く相手(巻き戻し判定)
  await teleport(a, 0, 18);
  await teleport(b, 0, 8);
  await a.waitForTimeout(800);
  await startAiming(a, idb);
  let stop = false;
  const strafe = (async () => {
    let k = 'KeyD';
    while (!stop) {
      await b.keyboard.down(k);
      await b.waitForTimeout(800);
      await b.keyboard.up(k);
      await send(b, 'debug:heal');
      k = k === 'KeyD' ? 'KeyA' : 'KeyD';
    }
  })();
  await a.waitForTimeout(800);
  const s0 = await stats(a);
  for (let i = 0; i < 16; i++) {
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
    shots >= 14 && hits / shots >= 0.9,
    `${shots}発中${hits}発命中、往復${rtt}ms`,
  );

  // 5. 倒す → ラウンド終了 → 次のラウンド
  const moneyA = await a.evaluate(() => window.__nova.self.money);
  await a.evaluate(() => (window.__nova.G.mouseDown = true));
  const killed = await a
    .waitForFunction((id) => !window.__nova.debug.room.state.players.get(id).alive, idb, { timeout: 15000 })
    .then(
      () => true,
      () => false,
    );
  await a.evaluate(() => (window.__nova.G.mouseDown = false));
  await a.waitForTimeout(800);
  const r1 = await round(a);
  const endText = await a.textContent('#rendT');
  check(
    '5a. 防衛側が全滅するとラウンド終了、攻撃側の勝ち',
    killed && r1.phase === 'end' && r1.winner === 'attack' && r1.reason === 'eliminated',
    `${r1.phase} ${r1.winner} ${r1.reason}、表示「${endText}」`,
  );
  const bDeadHint = await b.textContent('#hint');
  check(
    '5b. 倒された側は次のラウンドまで待つ',
    bDeadHint.includes('次のラウンドまで待機'),
    `「${bDeadHint}」`,
  );
  await skipTo(a, 'buy');
  const r2 = await round(a);
  const bAlive = (await serverPlayer(a, idb)).alive;
  const moneyA2 = await a.evaluate(() => window.__nova.self.money);
  check(
    '5c. 次のラウンドが始まり、全員が復活、勝った側は+3000と撃破の+200',
    r2.num === 2 && bAlive && moneyA2 === moneyA + 3200,
    `ラウンド${r2.num}、所持金 ${moneyA} → ${moneyA2}`,
  );
  const keptRifle = await a.evaluate(() => document.getElementById('sl1').textContent);
  check('5d. 生き残った人は武器を持ち越す', keptRifle.includes('ライフル'), `「${keptRifle}」`);

  // 6. 設置と解除
  await skipTo(a, 'combat');
  const hasDev = await a.evaluate(() => window.__nova.self.hasDevice);
  await teleport(a, -20.5, -11.5);
  await a.waitForTimeout(1000);
  const plantHint = await a.textContent('#hint');
  await a.keyboard.down('KeyF');
  await a.waitForTimeout(1500);
  const actText = await a.textContent('#actL');
  await a
    .waitForFunction(() => window.__nova.debug.room.state.device.status === 'planted', null, {
      timeout: 10000,
    })
    .catch(() => {});
  await a.keyboard.up('KeyF');
  const dev = await a.evaluate(() => ({ ...window.__nova.debug.room.state.device.toJSON() }));
  check(
    '6a. 装置を持った攻撃側が設置場所で F を長押しすると設置される',
    hasDev && dev.status === 'planted' && dev.site === 'A',
    `案内「${plantHint}」、途中「${actText}」、${dev.status} ${dev.site}`,
  );
  await teleport(b, dev.x + 1, dev.z);
  await b.waitForTimeout(1000);
  await b.keyboard.down('KeyF');
  await b
    .waitForFunction(() => window.__nova.debug.room.state.round.phase !== 'combat', null, { timeout: 15000 })
    .catch(() => {});
  await b.keyboard.up('KeyF');
  const r3 = await round(b);
  check(
    '6b. 防衛側が近くで F を長押しすると解除して勝つ',
    r3.winner === 'defense' && r3.reason === 'defused',
    `${r3.winner} ${r3.reason}`,
  );

  // 7. 武器を捨てる・拾う
  await skipTo(a, 'buy');
  await skipTo(a, 'combat');
  await teleport(a, 0, 10);
  await teleport(b, 0, 7);
  await a.waitForTimeout(1000);
  await a.evaluate(() => {
    window.__nova.G.pend.slot = 1;
  });
  await a.waitForTimeout(800);
  await a.keyboard.press('KeyG');
  await a.waitForTimeout(800);
  const drops = await a.evaluate(() =>
    [...window.__nova.debug.room.state.drops.values()].map((d) => ({ w: d.w, x: d.x, z: d.z })),
  );
  const aW1 = await a.evaluate((id) => window.__nova.debug.room.state.players.get(id).w1, ida);
  if (drops[0]) await teleport(b, drops[0].x, drops[0].z);
  await b.waitForTimeout(1200);
  const bW1 = await b.evaluate((id) => window.__nova.debug.room.state.players.get(id).w1, idb);
  check(
    '7. G で捨てた武器を、持っていない人は近づくだけで拾える',
    drops.length === 1 && aW1 === -1 && bW1 === drops[0]?.w,
    `落ちた武器 ${drops.length}、A の主武器 ${aW1}、B の主武器 ${bW1}`,
  );

  // 8. 試合を最後まで(時間を飛ばして)
  const sides = [];
  let last = '';
  for (let i = 0; i < 60; i++) {
    const r = await round(a);
    const key = `${r.num}/${r.phase}`;
    if (key !== last) {
      last = key;
      if (r.phase === 'buy') sides.push(await a.evaluate(() => window.__nova.self.team));
    }
    if (r.phase === 'matchEnd') break;
    await send(a, 'debug:skip');
    await a.waitForTimeout(500);
  }
  const rEnd = await round(a);
  await a.waitForTimeout(500);
  const matchText = await a.textContent('#rendT');
  check(
    '8a. 試合を最後まで進められ、どちらかが5ラウンド取って試合終了',
    rEnd.phase === 'matchEnd' && Math.max(rEnd.s0, rEnd.s1) === 5,
    `${rEnd.s0} - ${rEnd.s1}、表示「${matchText}」`,
  );
  check(
    '8b. 5ラウンド目から攻守が入れ替わる',
    sides.includes('attack') && sides.includes('defense'),
    `A の攻守 ${sides.join(',')}`,
  );
  await skipTo(a, 'buy');
  const again = await round(a);
  check(
    '8c. 試合が終わると次の試合が始まる',
    again.num === 1 && again.s0 === 0 && again.s1 === 0,
    `ラウンド${again.num} ${again.s0}-${again.s1}`,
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
