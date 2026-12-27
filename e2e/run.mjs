// 動作確認の自動化:サーバー(往復200msの遅延を模擬)とクライアントを起動し、ヘッドレスブラウザ2つで確かめる。
// 使い方: npm run e2e(ポート 2567 と 5173 を使う。LATENCY=0 で遅延なし、E2E_VERBOSE=1 でログ)
import { spawn } from 'node:child_process';
import { openPair, sid, teleport, startAiming, serverPlayer, stats, enterGame } from './duel-lib.mjs';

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
      size: s.round.humans + s.round.bots,
      bots: s.round.bots,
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
  // 中央の通路の、壁と壁の間の開けた所を使う
  await teleport(a, 0, 0);
  await teleport(b, 0, -9);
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
  await teleport(a, 0, 5.5);
  await teleport(b, 0, -3.5);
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

  // 4b. ナイフ:近くの相手を振る
  await a.evaluate(() => (window.__nova.debug.hooks.beforeCommand = null));
  await teleport(a, 0, 10);
  await teleport(b, 0, 8.8);
  await a.evaluate(() => {
    const n = window.__nova;
    n.player.yaw = 0;
    n.player.pitch = Math.atan2(0.725 - 1.62, 1.2);
    n.G.pend.slot = 3;
  });
  await a.waitForTimeout(1200);
  const knifeHeld = await a.textContent('#mag');
  await send(b, 'debug:heal');
  await a.waitForTimeout(400);
  await a.evaluate(() => (window.__nova.G.pend.fire = true));
  await a.waitForTimeout(1200);
  const hpAfterKnife = (await serverPlayer(a, idb)).hp;
  check(
    '4b. 3 でナイフに持ち替え、近くの相手を振ると50',
    knifeHeld === '—' && hpAfterKnife === 50,
    `弾数表示「${knifeHeld}」、相手の体力 ${hpAfterKnife}`,
  );
  await send(b, 'debug:heal');

  // 主武器に戻す(投げ物は次の購入フェーズで買って 5e で確かめる)
  await a.evaluate(() => (window.__nova.G.pend.slot = 1));
  await a.waitForTimeout(600);

  // 4d. 壁の向こうの敵は送られない。足音は聞こえる
  await teleport(a, 2, 5);
  await teleport(b, 18, 10);
  await a.waitForTimeout(1200);
  const hidden = await a.evaluate((id) => !window.__nova.debug.room.state.players.has(id), idb);
  const steps0 = await a.evaluate(() => window.__nova.debug.stepCount.n);
  await b.keyboard.down('KeyW');
  await b.waitForTimeout(1500);
  await b.keyboard.up('KeyW');
  await a.waitForTimeout(400);
  const steps = (await a.evaluate(() => window.__nova.debug.stepCount.n)) - steps0;
  await teleport(b, 2, -2);
  await a.waitForTimeout(1200);
  const shownAgain = await a.evaluate((id) => window.__nova.debug.room.state.players.has(id), idb);
  check(
    '4d. 壁の向こうの敵は送られず(足音は届く)、見える所に出ると送られる',
    hidden && steps > 0 && shownAgain,
    `隠れている間 ${hidden}、足音 ${steps}回、見えると ${shownAgain}`,
  );
  // 4e. 合図:見えている敵は「敵」、壁の向こうの敵は「ここ」。敵のチームには届かない
  const middle = (p) =>
    p.evaluate(() =>
      document
        .querySelector('#game canvas')
        .dispatchEvent(new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true })),
    );
  const marksOf = (p) =>
    p.evaluate(() => [...document.querySelectorAll('#marks div')].map((e) => e.className));
  const markAt = async (ax, az, bx, bz) => {
    await teleport(a, ax, az);
    await teleport(b, bx, bz);
    await a.waitForTimeout(900);
    await a.evaluate(
      ([dx, dz]) => {
        const n = window.__nova;
        n.debug.hooks.beforeCommand = null;
        n.player.yaw = Math.atan2(-dx, -dz);
        n.player.pitch = Math.atan2(1 - 1.62, Math.hypot(dx, dz));
      },
      [bx - ax, bz - az],
    );
    await a.waitForTimeout(700);
    await middle(a);
    await a.waitForTimeout(700);
    const [mine, theirs] = [await marksOf(a), await marksOf(b)];
    await a.waitForTimeout(500);
    return { mine: mine.join(), theirs: theirs.length };
  };
  const open = await markAt(2, 5, 2, -2);
  const wall = await markAt(2, 5, 18, 5);
  check(
    '4e. 合図は、見えている敵なら「敵」、壁の向こうの敵なら「ここ」になり、敵のチームには届かない',
    open.mine === 'enemy' && wall.mine === 'here' && open.theirs === 0 && wall.theirs === 0,
    `見えている ${open.mine}、壁の向こう ${wall.mine}`,
  );
  await teleport(a, 0, 5.5);
  await teleport(b, 0, -3.5);
  await a.waitForTimeout(1000);

  // 5. 倒す → ラウンド終了 → 次のラウンド
  await startAiming(a, idb);
  // 5g. 撃たれた方向:b が4つの向きを向いて撃たれ、弧の向きと実際の方向を比べる
  const errs = [];
  for (const yaw of [Math.PI, Math.PI / 2, 0, -Math.PI / 2]) {
    await send(b, 'debug:heal');
    await b.evaluate((y) => (window.__nova.player.yaw = y), yaw);
    await b.waitForFunction(() => !document.querySelector('#hurt svg'));
    await a.evaluate(() => (window.__nova.G.pend.fire = true));
    const angle = await b
      .waitForFunction(() => document.querySelector('#hurt svg')?.style.transform, null, { timeout: 5000 })
      .then((h) => h.jsonValue())
      .catch(() => null);
    // a は b の真南(+z)にいる:方向の yaw は π
    const want = yaw - Math.PI;
    const d = angle === null ? Math.PI : parseFloat(angle.match(/rotate\((.+)rad/)[1]) - want;
    errs.push((Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180) / Math.PI);
    await a.waitForTimeout(300);
  }
  check(
    '5g. 撃たれると、中央のまわりに方向が15度以内の誤差で出る(前・右・後ろ・左)',
    errs.every((e) => e < 15),
    `誤差 ${errs.map((e) => e.toFixed(1)).join('・')}度`,
  );

  const moneyA = await a.evaluate(() => window.__nova.self.money);
  await send(b, 'debug:heal');
  await b.evaluate(() => {
    const el = document.getElementById('death');
    window.__deathAt = 0;
    new MutationObserver(() => {
      if (!el.hidden && !window.__deathAt) window.__deathAt = Date.now();
    }).observe(el, { attributes: true });
  });
  // 1発ずつ撃ち、最後の1発から、倒された側に理由が出るまでの時間を測る
  let killed = false;
  let lastShot = 0;
  for (let i = 0; i < 15 && !killed; i++) {
    lastShot = await a.evaluate(() => {
      window.__nova.G.pend.fire = true;
      return Date.now();
    });
    await a.waitForTimeout(700);
    killed = await a.evaluate((id) => !window.__nova.debug.room.state.players.get(id).alive, idb);
  }
  const death = await b.evaluate(() => ({
    at: window.__deathAt,
    name: document.getElementById('deathN').textContent,
    text: document.getElementById('deathS').textContent,
  }));
  const nameA = await a.evaluate((id) => window.__nova.debug.room.state.players.get(id).name, ida);
  const onA = await a.isVisible('#death');
  check(
    '5h. 倒されると、0.5秒以内に相手・武器・頭か胴か・距離・残り体力が本人にだけ出る',
    death.at - lastShot > 0 &&
      death.at - lastShot < 500 &&
      death.name === nameA &&
      death.text === 'ライフル ・ 胴 ・ 9m ・ 残り体力 100' &&
      !onA,
    `最後の1発から ${death.at - lastShot}ms、「${death.name}」「${death.text}」`,
  );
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
  await b.waitForTimeout(500);
  check('5i. 次のラウンドが始まると、倒された理由は消える', await b.isHidden('#death'));
  const r2 = await round(a);
  const bAlive = (await serverPlayer(b, idb)).alive;
  const moneyA2 = await a.evaluate(() => window.__nova.self.money);
  check(
    '5c. 次のラウンドが始まり、全員が復活、勝った側は+3000と撃破の+200',
    r2.num === 2 && bAlive && moneyA2 === moneyA + 3200,
    `ラウンド${r2.num}、所持金 ${moneyA} → ${moneyA2}`,
  );
  const keptRifle = await a.evaluate(() => document.getElementById('sl1').textContent);
  check('5d. 生き残った人は武器を持ち越す', keptRifle.includes('ライフル'), `「${keptRifle}」`);

  // 5e. 投げ物:購入フェーズに買い、戦闘でフラッシュとスモークを投げる
  await send(a, 'debug:money', { money: 2000 });
  await a.waitForTimeout(500);
  await send(a, 'buy', { weapon: 'flash' });
  await send(a, 'buy', { weapon: 'flash' });
  await send(a, 'buy', { weapon: 'smoke' });
  await a.waitForTimeout(800);
  const slots = await a.evaluate(() =>
    [4, 5].map((i) => document.getElementById('sl' + i).textContent).join(' / '),
  );
  await skipTo(a, 'combat');
  await teleport(a, 0, 6);
  await teleport(b, 0, -10);
  await a.waitForTimeout(1200);
  // b は南(a の方)を向く
  await b.evaluate(() => (window.__nova.player.yaw = Math.PI));
  await a.evaluate(() => {
    const n = window.__nova;
    n.player.yaw = 0;
    n.player.pitch = 0.1;
    n.G.pend.slot = 5;
  });
  await a.waitForTimeout(1000);
  // 近くへ投げる(b の手前で炸裂させる)
  await a.evaluate(() => (window.__nova.G.pend.scope = true));
  await b.waitForFunction(() => window.__nova.self.blind > 0.5, null, { timeout: 6000 }).catch(() => {});
  const blind = await b.evaluate(() => ({
    t: window.__nova.self.blind,
    op: Number(document.getElementById('blind').style.opacity),
  }));
  check(
    '5e. フラッシュを投げると、向いていた相手が盲目になり画面が白くなる',
    blind.t > 0.5 && blind.op > 0.5,
    `所持「${slots}」、盲目 ${blind.t.toFixed(2)}秒、白さ ${blind.op.toFixed(2)}`,
  );
  await a.evaluate(() => (window.__nova.G.pend.slot = 4));
  await a.waitForTimeout(1000);
  await a.evaluate(() => (window.__nova.G.pend.scope = true));
  const smoke = await a
    .waitForFunction(
      () => [...window.__nova.debug.room.state.grenades.values()].some((g) => g.state === 'smoke'),
      null,
      { timeout: 8000 },
    )
    .then(
      () => true,
      () => false,
    );
  check('5f. スモークを右クリックで投げると、止まって広がる', smoke);

  // 5j. 煙の近くでフラッシュが光ると、1.5秒だけ向こうの敵が届き、また届かなくなる
  const seesB = () => a.evaluate((id) => window.__nova.debug.room.state.players.has(id), idb);
  await a.waitForTimeout(800);
  const before = !(await seesB());
  await a.evaluate(() => (window.__nova.G.pend.slot = 5));
  await a.waitForTimeout(1000);
  await a.evaluate(() => (window.__nova.G.pend.scope = true));
  const cleared = await a
    .waitForFunction(
      (id) => {
        const s = window.__nova.debug.room.state;
        return [...s.grenades.values()].some((g) => g.clear > 0.2) && s.players.has(id);
      },
      idb,
      { timeout: 6000, polling: 20 },
    )
    .then(
      () => true,
      () => false,
    );
  await a.waitForTimeout(2600);
  const afterClear = !(await seesB());
  check(
    '5j. 煙の近くでフラッシュが光ると、少しの間だけ向こうの敵が見え、また見えなくなる',
    before && cleared && afterClear,
    `前 ${before ? '見えない' : '見える'} → 光ったあと ${cleared ? '見える' : '見えない'} → ${afterClear ? '見えない' : '見える'}`,
  );

  // 5k. 中央の端末:F を3秒押すと、敵の位置が自分のチームにだけ届く
  await teleport(a, 0.5, -1);
  await teleport(b, -20, -12);
  await a
    .waitForFunction(() => window.__nova.debug.room.state.round.terminal === 'ready', null, {
      timeout: 20000,
    })
    .catch(() => {});
  await a.waitForTimeout(800);
  const termHint = await a.textContent('#hint');
  await a.keyboard.down('KeyF');
  await a.waitForTimeout(1200);
  const termText = await a.textContent('#actL');
  await a.waitForFunction(() => window.__nova.debug.stepCount.scan, null, { timeout: 6000 }).catch(() => {});
  await a.keyboard.up('KeyF');
  await b.waitForTimeout(400);
  const scans = await Promise.all(
    [a, b].map((p) =>
      p.evaluate(() => ({
        m: window.__nova.debug.stepCount.scan,
        feed: document.getElementById('feed').textContent,
      })),
    ),
  );
  check(
    '5k. 中央の端末を F で起動すると、敵の位置が自分のチームにだけ届き、全員に知らせが出る',
    scans[0].m?.at.length === 1 &&
      Math.hypot(scans[0].m.at[0][0] + 20, scans[0].m.at[0][1] + 12) < 0.5 &&
      scans[0].feed.includes('味方が端末') &&
      scans[1].m?.at.length === 0 &&
      scans[1].feed.includes('敵が端末'),
    `案内「${termHint}」、途中「${termText}」、味方に届いた位置 ${JSON.stringify(scans[0].m?.at)}、敵に届いた位置 ${JSON.stringify(scans[1].m?.at)}`,
  );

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
  // 半分を過ぎてから離す(解除のふり)。残りは半分になり、相手には始めた音だけが届く
  const beeps = await a.evaluate(() => window.__nova.debug.stepCount.defuse);
  await b.keyboard.down('KeyF');
  await b.waitForFunction(() => window.__nova.self.act > 4, null, { timeout: 10000 }).catch(() => {});
  const keptText = await b.textContent('#actL');
  await b.keyboard.up('KeyF');
  await b.waitForTimeout(1000);
  const keptHint = await b.textContent('#hint');
  const fake = await a.evaluate(() => ({
    act: window.__nova.self.act,
    beeps: window.__nova.debug.stepCount.defuse,
    status: window.__nova.debug.room.state.device.status,
  }));
  check(
    '6c. 解除を半分過ぎて離すと、次は残り3.5秒から。相手には始めた音が1回だけ届く',
    keptHint.includes('残り3.5秒') && fake.beeps === beeps + 1 && fake.act === 0 && fake.status === 'planted',
    `途中「${keptText}」、案内「${keptHint}」、音 ${fake.beeps - beeps}回`,
  );
  const resumed = Date.now();
  await b.keyboard.down('KeyF');
  await b
    .waitForFunction(() => window.__nova.debug.room.state.round.phase !== 'combat', null, { timeout: 15000 })
    .catch(() => {});
  await b.keyboard.up('KeyF');
  const r3 = await round(b);
  check(
    '6b. 防衛側が近くで F を長押しすると解除して勝つ',
    r3.winner === 'defense' && r3.reason === 'defused' && Date.now() - resumed < 6000,
    `${r3.winner} ${r3.reason}、押し直してから ${((Date.now() - resumed) / 1000).toFixed(1)}秒`,
  );

  // 7. 武器を捨てる・拾う
  await skipTo(a, 'buy');
  await skipTo(a, 'combat');
  await teleport(a, 0, 3);
  await teleport(b, 0, 0);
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
  const matchText = await a.textContent('#boardT');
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

  // 9. 待合室:部屋を作り、招待 URL で入り、チームを選んで開始。倒されたら味方を観戦
  const ctx = async () => {
    const p = await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage();
    p.on('pageerror', (e) => pair.errors.push(String(e)));
    await p.addInitScript(() => localStorage.setItem('nova:hq', 'false'));
    return p;
  };
  const host = await ctx();
  await host.goto('http://localhost:5173/?render=0');
  await host.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 30000 });
  await host.click('#friends');
  await host.waitForFunction(() => !document.getElementById('lobby').hidden, null, { timeout: 15000 });
  // 待合室で名前と人数を変える
  await host.fill('#lbName', 'ホスト');
  await host.press('#lbName', 'Enter');
  await host.click('#lbSize [data-n="2"]');
  await host.waitForFunction(() => document.querySelectorAll('#tm0 li').length === 2, null, {
    timeout: 5000,
  });
  const invite = await host.inputValue('#invUrl');
  const guest = await ctx();
  // 招待 URL は LAN の IP に置き換わっていることがあるので、テストでは localhost で開く
  const inv = new URL(invite);
  await guest.goto(`http://localhost:5173/?room=${inv.searchParams.get('room')}&render=0`);
  await guest.waitForFunction(() => !document.getElementById('lobby').hidden, null, { timeout: 15000 });
  await guest.click('#tm0 button');
  await host.waitForFunction(() => document.querySelectorAll('#tm0 li:not(.bot)').length === 2, null, {
    timeout: 5000,
  });
  const seen = await guest.evaluate(() => ({
    names: [...document.querySelectorAll('#tm0 li')].map((e) => e.textContent),
    size: document.querySelector('#lbSize [aria-pressed="true"]').textContent,
    locked: [...document.querySelectorAll('#lbSize button')].every((b) => b.disabled),
  }));
  check(
    '9f. 待合室で変えた名前と人数が友達にも出て、人数は部屋を作った人だけが変えられる',
    seen.names.includes('ホスト') && seen.size === '2対2' && seen.locked,
    `${seen.names.join('・')}、${seen.size}`,
  );
  const startVisible = [await host.isVisible('#lbStart'), await guest.isVisible('#lbStart')];
  check(
    '9a. 部屋を作ると待合室と招待 URL が出て、URL で友達が入りチームを選べる',
    invite.includes('?room=') && startVisible[0] && !startVisible[1],
    `URL ${invite}、開始ボタン(作った人 / 友達)${startVisible.join(' / ')}`,
  );
  // 9d. Bot の強さ:部屋を作った人だけが選べ、全員に見える
  const level = (p) =>
    p.evaluate(() => {
      const bs = [...document.querySelectorAll('#lv button')];
      return {
        on: bs
          .filter((x) => x.getAttribute('aria-pressed') === 'true')
          .map((x) => x.dataset.lv)
          .join(),
        enabled: bs.every((x) => !x.disabled),
      };
    });
  for (const p of [host, guest]) await p.click('#setBtn');
  await host.click('#lv [data-lv="hard"]');
  for (const p of [host, guest])
    await p
      .waitForFunction(
        () => document.querySelector('#lv [data-lv="hard"]').getAttribute('aria-pressed') === 'true',
        null,
        { timeout: 5000 },
      )
      .catch(() => {});
  const lv = [await level(host), await level(guest)];
  for (const p of [host, guest]) await p.keyboard.press('Escape');
  check(
    '9d. 待合室で部屋を作った人が Bot の強さを選ぶと、友達の画面にも出る',
    lv[0].on === 'hard' && lv[1].on === 'hard' && lv[0].enabled && !lv[1].enabled,
    `作った人 ${lv[0].on}、友達 ${lv[1].on}(押せる ${lv[1].enabled})`,
  );
  // 9e. ルール画面:待合室ではボタンで開いて閉じられる
  await guest.click('#rulesBtn');
  const rulesLobby = await guest.textContent('#rulesBody');
  await guest.keyboard.press('Escape');
  const lobbyBack = (await guest.isHidden('#rules')) && (await guest.isVisible('#lobby'));
  await host.click('#lbStart');
  await host.waitForFunction(() => window.__nova.debug.room.state.round.phase === 'buy', null, {
    timeout: 10000,
  });
  const lbInfo = await host.evaluate(() => {
    const s = window.__nova.debug.room.state;
    return {
      size: s.round.humans + s.round.bots,
      bots: [...s.players.values()].filter((p) => p.isBot).map((p) => p.group),
    };
  });
  await host.waitForTimeout(500);
  const hostLocked = await host.evaluate(() => window.__nova.G.locked);
  check('9g. 開始を押した人は、遅延があってもそのまま操作できる', hostLocked);
  await enterGame(guest);
  const guestLocked = await guest.evaluate(() => window.__nova.G.locked);
  check(
    '9b. 開始すると足りない分を Bot で埋めて2対2が始まり、友達も入れる',
    lbInfo.size === 4 && lbInfo.bots.every((g) => g === 1) && guestLocked,
    `${lbInfo.size}人、Bot のチーム ${lbInfo.bots.join(',')}`,
  );
  await guest.keyboard.press('KeyH');
  await guest.waitForFunction(() => !window.__nova.G.locked, null, { timeout: 5000 }).catch(() => {});
  const inGame = {
    rules: await guest.isVisible('#rules'),
    pause: await guest.isVisible('#home'),
    text: await guest.textContent('#rulesBody'),
    // 小さい画面でも、最後の項目までスクロールして見られる
    bottom: await guest.evaluate(() => {
      const body = document.getElementById('rulesBody');
      body.scrollTop = body.scrollHeight;
      return body.lastElementChild.getBoundingClientRect().bottom <= innerHeight;
    }),
  };
  await guest.keyboard.press('KeyH');
  await guest.waitForFunction(() => window.__nova.G.locked, null, { timeout: 5000 }).catch(() => {});
  const back = await guest.evaluate(() => window.__nova.G.locked);
  check(
    '9e. ルール画面は待合室のボタンとゲーム中の H で開き、H で閉じるとゲームに戻る',
    rulesLobby.includes('勝ち方') &&
      lobbyBack &&
      inGame.rules &&
      !inGame.pause &&
      inGame.bottom &&
      inGame.text.includes('この部屋の Bot は「つよい」') &&
      back &&
      (await guest.isHidden('#rules')),
    `待合室 ${lobbyBack}、ゲーム中 ${inGame.rules}、戻る ${back}`,
  );
  // 9h. 合図:味方の画面に0.5秒以内に出て、5秒で消える。連打しても1秒に1回まで
  await guest.evaluate(() => {
    window.__marks = [];
    new MutationObserver((list) => {
      for (const r of list) {
        for (const e of r.addedNodes) window.__marks.push(['出た', Date.now(), e.className]);
        for (const e of r.removedNodes) window.__marks.push(['消えた', Date.now(), e.className]);
      }
    }).observe(document.getElementById('marks'), { childList: true });
  });
  if (!(await host.evaluate(() => window.__nova.G.locked))) await enterGame(host);
  await host.evaluate(() => (window.__nova.player.pitch = -0.5));
  await host.waitForTimeout(600);
  const pressed = await host.evaluate(() => {
    const press = () =>
      document
        .querySelector('#game canvas')
        .dispatchEvent(new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true }));
    const at = Date.now();
    press();
    // 0.9秒の間に、さらに8回押す
    for (let i = 1; i <= 8; i++) setTimeout(press, i * 100);
    return at;
  });
  await guest.waitForTimeout(6500);
  const log = await guest.evaluate(() => window.__marks);
  const [shown, gone] = [log.filter((x) => x[0] === '出た'), log.filter((x) => x[0] === '消えた')];
  const life = shown[0] && gone[0] ? gone[0][1] - shown[0][1] : NaN;
  check(
    '9h. 合図は味方に0.5秒以内に出て、5秒で消える。連打しても1秒に1回まで',
    shown.length === 1 && shown[0][1] - pressed < 500 && Math.abs(life - 5000) < 400,
    `${shown[0]?.[1] - pressed}ms で出て、${(life / 1000).toFixed(1)}秒で消えた。9回押して ${shown.length}回`,
  );
  await send(guest, 'debug:kill');
  await guest
    .waitForFunction(() => !document.getElementById('spec').hidden, null, { timeout: 5000 })
    .catch(() => {});
  const specText = await guest.textContent('#spec');
  check('9c. 倒されると生きている味方を観戦する', specText.includes('ホスト'), `「${specText}」`);

  // 10. 得点表・もう1回・チーム替え・おまかせ
  const board = (p) =>
    p.evaluate(() => {
      const st = window.__nova.debug.room.state.scores;
      return {
        shown: [...document.querySelectorAll('#boardRows tbody tr')]
          .map((tr) => [...tr.children].map((c) => c.textContent).join('/'))
          .sort(),
        state: [...st.values()].map((s) => `${s.name}/${s.kills}/${s.deaths}`).sort(),
      };
    });
  await enterGame(host);
  await host.keyboard.down('Tab');
  await host.waitForSelector('#board:not([hidden])');
  const tab = await board(host);
  await host.keyboard.up('Tab');
  await host.waitForTimeout(300);
  check(
    '10a. Tab を押している間だけ得点表が出て、サーバーの記録と一致する',
    tab.shown.length === 4 && tab.shown.join() === tab.state.join() && (await host.isHidden('#board')),
    tab.shown.join('、'),
  );
  const toEnd = async () => {
    for (let i = 0; i < 60 && (await round(host)).phase !== 'matchEnd'; i++) {
      await send(host, 'debug:skip');
      await host.waitForTimeout(400);
    }
    for (const p of [host, guest]) await p.waitForSelector('#again:visible', { timeout: 8000 });
  };
  await toEnd();
  const groupsBefore = await host.evaluate(() =>
    [...window.__nova.debug.room.state.scores.values()].map((s) => s.group).join(),
  );
  await host.click('#again');
  await guest.waitForTimeout(500);
  const still = (await round(host)).phase;
  const t0 = Date.now();
  await guest.click('#again');
  await host.waitForFunction(() => window.__nova.debug.room.state.round.phase === 'buy', null, {
    timeout: 5000,
  });
  const ms = Date.now() - t0;
  const next = await round(host);
  const groupsAfter = await host.evaluate(() =>
    [...window.__nova.debug.room.state.scores.values()].map((s) => s.group).join(),
  );
  check(
    '10b. 全員が「もう1回」を選ぶと、3秒以内に同じチームで次の試合が始まる',
    still === 'matchEnd' && ms < 3000 && next.num === 1 && groupsBefore === groupsAfter,
    `${ms}ms`,
  );
  await toEnd();
  await guest.click('#teams');
  for (const p of [host, guest]) await p.waitForSelector('#lobby:not([hidden])', { timeout: 5000 });
  check('10c. 1人が「チーム替え」を選ぶと、全員が待合室へ戻る', true);
  const canBalance = [await host.isVisible('#lbBalance'), await guest.isVisible('#lbBalance')];
  // 2人は前の試合から同じチームにいる。おまかせで分ける
  await host.waitForFunction(() => document.querySelectorAll('#tm0 li:not(.bot)').length === 2);
  await host.click('#lbBalance');
  await guest
    .waitForFunction(() => document.querySelectorAll('#tm0 li:not(.bot)').length === 1, null, {
      timeout: 5000,
    })
    .catch(() => {});
  const split = await guest.evaluate(() =>
    [0, 1].map((g) => document.querySelectorAll(`#tm${g} li:not(.bot)`).length),
  );
  check(
    '10d. 「おまかせで分ける」は部屋を作った人にだけ出て、押すと人が均等に分かれる',
    canBalance[0] && !canBalance[1] && split.join() === '1,1',
    `${split.join(' 対 ')}`,
  );
  await host.close();
  await guest.close();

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
