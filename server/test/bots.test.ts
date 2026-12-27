import { describe, expect, it } from 'vitest';
import { BOT_LEVEL_IDS, MOVE_DT, NAV_NODES, equipWeapon, mulberry32, type BotLevel } from '@nova/shared';
import { BotBrain } from '../src/game/Bot.ts';
import { Match } from '../src/game/Match.ts';
import { MatchState } from '../src/rooms/MatchState.ts';

/**
 * 射撃の試験:Bot 1人が、15m 先で横に往復する倒れない相手を3秒撃つ。
 * 最初の1発までの時間と命中率を、決まった種で何回も測って平均する。
 */
function shootingTest(level: BotLevel, tries = 40) {
  let shots = 0;
  let hits = 0;
  let firstShot = 0;
  let firstHit = 0;
  for (let seed = 1; seed <= tries; seed++) {
    const state = new MatchState();
    let shotAt = -1;
    let hitAt = -1;
    let t = 0;
    const m = new Match(
      state,
      { teamSize: 2, rng: mulberry32(seed), botLevel: level },
      {
        shot: () => {
          shots++;
          if (shotAt < 0) shotAt = t;
        },
        hit: () => {
          hits++;
          if (hitAt < 0) hitAt = t;
        },
      },
    );
    m.botsDisabled = true;
    const bot = m.addHuman('bot', 'BOT');
    const dummy = m.addHuman('dummy', 'D');
    m.startMatch();
    state.round.phase = 'combat';
    state.round.timeLeft = 90;
    // 中央の通路の、間に何もない2点
    Object.assign(bot, { x: 0, z: 6, yaw: 0 });
    equipWeapon(bot, 'rifle');
    bot.swapT = 0;
    const brain = new BotBrain('bot', m);
    brain.onRoundStart();
    for (; t < 3; t += MOVE_DT) {
      Object.assign(dummy, { x: Math.sin(t * 2) * 1.5, z: -9, hp: 100, armor: 0, alive: true });
      bot.ammo1 = 25;
      m.applyInput('bot', brain.think(MOVE_DT), MOVE_DT);
      m.tick(MOVE_DT);
    }
    firstShot += shotAt < 0 ? 3 : shotAt;
    firstHit += hitAt < 0 ? 3 : hitAt;
  }
  return { rate: hits / shots, firstShot: firstShot / tries, firstHit: firstHit / tries };
}

describe('Bot の強さ', () => {
  it('強い段階ほど命中率が高く、最初の1発と最初の命中が早い', () => {
    const r = Object.fromEntries(BOT_LEVEL_IDS.map((l) => [l, shootingTest(l)])) as Record<
      BotLevel,
      ReturnType<typeof shootingTest>
    >;
    for (const l of BOT_LEVEL_IDS)
      console.log(
        `${l}: 命中率 ${(r[l].rate * 100).toFixed(0)}%、最初の1発 ${r[l].firstShot.toFixed(2)}秒、最初の命中 ${r[l].firstHit.toFixed(2)}秒`,
      );
    expect(r.normal.rate).toBeGreaterThan(r.easy.rate + 0.05);
    expect(r.hard.rate).toBeGreaterThan(r.normal.rate + 0.05);
    expect(r.normal.firstShot).toBeLessThan(r.easy.firstShot - 0.1);
    expect(r.hard.firstShot).toBeLessThan(r.normal.firstShot - 0.1);
    expect(r.normal.firstHit).toBeLessThan(r.easy.firstHit);
    expect(r.hard.firstHit).toBeLessThan(r.normal.firstHit);
  });

  it.each(BOT_LEVEL_IDS.flatMap((l) => [1, 2].map((s) => [l, s] as const)))(
    '%s の Bot だけの試合が最後まで終わる(種 %i)',
    (level, seed) => {
      const state = new MatchState();
      let kills = 0;
      const m = new Match(state, { rng: mulberry32(seed), botLevel: level }, { kill: () => kills++ });
      m.startMatch();
      for (let t = 0; t < (30 * 60) / MOVE_DT && state.round.phase !== 'matchEnd'; t++) m.tick(MOVE_DT);
      expect(state.round.phase).toBe('matchEnd');
      expect(Math.max(state.round.score0, state.round.score1)).toBe(5);
      expect(kills).toBeGreaterThan(5);
    },
    // 1試合に数秒かかるので、混んでいるときのために長めに待つ
    20000,
  );

  it.each(BOT_LEVEL_IDS)('%s の Bot は、通過点のまわりを回り続けずに設置場所の近くまで進む', (level) => {
    for (let seed = 1; seed <= 5; seed++) {
      const state = new MatchState();
      const m = new Match(state, { rng: mulberry32(seed), botLevel: level });
      m.startMatch();
      // 防衛側は動かさず、見えない高さに置いて、攻撃側の動きだけを見る
      for (const [sid, p] of state.players)
        if (p.team === 'defense') {
          m['bots'].delete(sid);
          p.y = 200;
        }
      state.round.phase = 'combat';
      state.round.timeLeft = 90;
      for (let t = 0; t < 25; t += MOVE_DT) m.tick(MOVE_DT);
      for (const p of state.players.values())
        if (p.team === 'attack') expect(p.z, `種${seed} ${p.name}`).toBeLessThan(0);
      expect(state.device.status).toBe('planted');
    }
  });

  it('待合室で、部屋を作った人だけが選べる。始まったら変えられない', () => {
    const state = new MatchState();
    const m = new Match(state, { teamSize: 2, rng: mulberry32(1), lobby: true });
    m.addHuman('a', 'A');
    m.addHuman('b', 'B');
    expect(state.botLevel).toBe('normal');
    expect(m.chooseBotLevel('b', 'hard')).toBe(false);
    expect(m.chooseBotLevel('a', 'nope')).toBe(false);
    expect(m.chooseBotLevel('a', 'hard')).toBe(true);
    expect(state.botLevel).toBe('hard');
    m.startFromLobby('a');
    expect(m.chooseBotLevel('a', 'easy')).toBe(false);
    expect(state.botLevel).toBe('hard');
  });
});

describe('Bot の視認', () => {
  /** B を守る Bot と、決めた位置に立って動かない敵(倒れない)。sec 秒の間の、撃った弾と当たりを数える */
  function duel(seed: number, enemies: { x: number; z: number }[]) {
    const state = new MatchState();
    const shots = { fired: 0, hit: new Set<string>() };
    const m = new Match(
      state,
      { teamSize: 3, rng: mulberry32(seed), botLevel: 'normal' },
      { shot: () => shots.fired++, hit: (_, h) => shots.hit.add(h.id) },
    );
    m.startMatch();
    state.round.phase = 'combat';
    state.round.timeLeft = 90;
    const all = [...state.players];
    const [id, bot] = all.find(([, p]) => p.team === 'defense')!;
    const foes = all.filter(([, p]) => p.team === 'attack');
    for (const [sid, p] of all) {
      m['bots'].delete(sid);
      if (sid !== id) p.alive = false;
    }
    Object.assign(bot, { x: NAV_NODES.siteB.x, z: NAV_NODES.siteB.z, swapT: 0 });
    equipWeapon(bot, 'rifle');
    bot.swapT = 0;
    const e0 = enemies[0]!;
    bot.yaw = Math.atan2(-(e0.x - bot.x), -(e0.z - bot.z));
    const put = (i: number, at: { x: number; z: number } | null) =>
      Object.assign(foes[i]![1], at ? { ...at, y: 0, hp: 100, alive: true } : { alive: false });
    enemies.forEach((e, i) => put(i, e));
    const brain = new BotBrain(id, m);
    brain.onRoundStart();
    // 立ち位置は変えず、視点と射撃だけを見る
    brain['goal'] = () => null;
    brain['scan'] = () => {};
    const run = (sec: number) => {
      for (let t = 0; t < sec; t += MOVE_DT) {
        for (const [, p] of foes) if (p.alive) p.hp = 100;
        m.applyInput(id, brain.think(MOVE_DT), MOVE_DT);
        m.time += MOVE_DT;
      }
    };
    return { shots, foes, put, run };
  }

  it.each([
    [25.5, -7.8, 8],
    // 24m 先では頭が小さく、ぶれと反動で外れることも多い
    [19, 12, 2],
  ])('コンテナの後ろ(%f, %f)から頭だけ出している敵を、見つけて撃ち当てる', (x, z, min) => {
    let hits = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const d = duel(seed, [{ x, z }]);
      d.run(5);
      expect(d.shots.fired, `種${seed}`).toBeGreaterThan(0);
      hits += d.shots.hit.size;
    }
    expect(hits).toBeGreaterThanOrEqual(min);
  });

  it('狙っていた敵が隠れたら、待たずに別の敵を狙う', () => {
    const d = duel(1, [{ x: 19.5, z: -4 }]);
    d.run(0.2);
    // 1人目は壁の向こうへ。2人目が見える所に出る
    d.put(0, { x: 0, z: 26 });
    d.put(1, { x: 21, z: -3 });
    d.run(0.9);
    expect(d.shots.hit.has(d.foes[1]![0])).toBe(true);
  });
});
