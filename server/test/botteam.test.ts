import { describe, expect, it } from 'vitest';
import { MOVE_DT, NAV_NODES, mulberry32, siteAt, type BotLevel } from '@nova/shared';
import { DEFENSE_PLANS, pickPlan, sideOfMap, watchPosts, type DefensePlan } from '../src/game/BotTeam.ts';
import { Match } from '../src/game/Match.ts';
import { MatchState, type PlayerState } from '../src/rooms/MatchState.ts';

const WEIGHTS = { split: 1, stack: 1, retake: 1 };

/** 決めた守り方のラウンドを、戦闘の始めから作る。攻撃側は、敵から見えない高さに置いて動かさない */
function defenseRound(plan: DefensePlan, o: { level?: BotLevel; size?: number; botSite?: 'A' | 'B' } = {}) {
  for (let seed = 1; ; seed++) {
    const state = new MatchState();
    const m = new Match(state, { rng: mulberry32(seed), botLevel: o.level ?? 'normal', teamSize: o.size });
    m.startMatch();
    if (m.botTeam.plan !== plan) continue;
    if (o.botSite) m.botSite = o.botSite;
    const attack: PlayerState[] = [];
    const defense: [string, PlayerState][] = [];
    for (const [sid, p] of state.players)
      if (p.team === 'attack') {
        m['bots'].delete(sid);
        p.y = 200;
        attack.push(p);
      } else defense.push([sid, p]);
    state.round.phase = 'combat';
    state.round.timeLeft = 90;
    const run = (sec: number) => {
      for (let t = 0; t < sec; t += MOVE_DT) m.tick(MOVE_DT);
    };
    return { m, state, attack, defense, run };
  }
}
const plantAt = (m: Match, site: 'A' | 'B') => {
  const n = NAV_NODES[site === 'A' ? 'siteA' : 'siteB'];
  Object.assign(m.device, { status: 'planted', site, x: n.x, y: 0, z: n.z, timeLeft: 40, carrier: '' });
};
const sides = (d: [string, PlayerState][]) => d.map(([, p]) => (p.z > -22 ? sideOfMap(p.x, p.z) : null));

describe('守り方の選び方', () => {
  it('割合どおりに選び、0 のものは選ばない', () => {
    const rng = mulberry32(1);
    const n = { split: 0, stack: 0, retake: 0 };
    for (let i = 0; i < 3000; i++) n[pickPlan({ split: 0.5, stack: 0.3, retake: 0.2 }, [], rng)]++;
    expect(n.split / 3000).toBeCloseTo(0.5, 1);
    expect(n.retake / 3000).toBeCloseTo(0.2, 1);
    for (let i = 0; i < 100; i++) expect(pickPlan({ split: 0, stack: 1, retake: 0 }, [], rng)).toBe('stack');
  });
  it('同じ守り方は3回続かない(ほかに選べるものがあるとき)', () => {
    const rng = mulberry32(2);
    const h: DefensePlan[] = [];
    for (let i = 0; i < 500; i++) h.push(pickPlan(WEIGHTS, h, rng));
    for (let i = 2; i < h.length; i++) expect(new Set(h.slice(i - 2, i + 1)).size).toBeGreaterThan(1);
    expect(pickPlan({ split: 1, stack: 0, retake: 0 }, ['split', 'split'], rng)).toBe('split');
  });
});

describe('守りの持ち場', () => {
  it('1人ずつ:A と B に1人ずつ、残りは中央の奥', () => {
    const r = defenseRound('split');
    r.run(9);
    expect(sides(r.defense).sort()).toEqual(['A', 'B', null]);
  });
  it('2人+1人:片方に2人、残りは中央の奥', () => {
    const r = defenseRound('stack');
    r.run(9);
    const s = r.m.botTeam.stackSite;
    expect(sides(r.defense).filter((x) => x === s)).toHaveLength(2);
    expect(sides(r.defense).filter((x) => x === null)).toHaveLength(1);
  });
  it('控えて取り返す:すぐに出現位置を離れ、設置場所の外で待ち、設置されたら全員で向かう', () => {
    const r = defenseRound('retake');
    const from = r.defense.map(([, p]) => ({ x: p.x, z: p.z }));
    r.run(3);
    r.defense.forEach(([, p], i) =>
      expect(Math.hypot(p.x - from[i]!.x, p.z - from[i]!.z)).toBeGreaterThan(4),
    );
    r.run(12);
    for (const [, p] of r.defense) expect(siteAt(p.x, p.z)).toBe('');
    // 中央と、左右に1人ずつ
    const xs = r.defense.map(([, p]) => p.x).sort((a, b) => a - b);
    expect(xs[0]).toBeLessThan(-7);
    expect(Math.abs(xs[1]!)).toBeLessThan(2);
    expect(xs[2]).toBeGreaterThan(7);
    plantAt(r.m, 'A');
    r.run(1);
    expect(r.m.botTeam.go).toBe(false);
    r.run(8);
    expect(r.m.botTeam.go).toBe(true);
    for (const [, p] of r.defense) expect(Math.hypot(p.x + 20.5, p.z + 11.5)).toBeLessThan(8);
    for (let t = 0; t < 10 && r.state.round.phase === 'combat'; t += MOVE_DT) r.run(MOVE_DT);
    expect(r.state.device.status).toBe('defused');
  });
  it('2対2でも、だれもいない側だけを残して固まらない', () => {
    const r = defenseRound('stack', { size: 2 });
    r.run(9);
    expect(sides(r.defense).filter((x) => x === null)).toHaveLength(1);
  });
  it.each(DEFENSE_PLANS)('%s:攻撃側の行き先を知らずに動く(行き先が違っても、動きは同じ)', (plan) => {
    const where = (['A', 'B'] as const).map((botSite) => {
      const r = defenseRound(plan, { botSite });
      r.run(12);
      return r.defense.map(([, p]) => [p.x, p.z]);
    });
    expect(where[0]).toEqual(where[1]);
  });
});

describe('見聞きした敵への寄り', () => {
  /** 攻撃側の1人が、B の通路を走る足音を立てる */
  const stepsAtB = (r: ReturnType<typeof defenseRound>, sec: number) => {
    for (let t = 0; t < sec; t += 0.34) {
      Object.assign(r.attack[0]!, { x: 21, z: 3 });
      r.m.botTeam.onStep(r.attack[0]!);
      r.run(0.34);
    }
  };
  it('足音が続くと、遅れて寄る。1人は逆側に残る', () => {
    const r = defenseRound('split');
    r.run(8);
    stepsAtB(r, 1);
    expect(r.m.botTeam.called).toBeNull();
    stepsAtB(r, 2);
    expect(r.m.botTeam.called).toBe('B');
    r.run(5);
    expect(sides(r.defense).sort()).toEqual(['A', 'B', 'B']);
  });
  it('静かになってしばらくすると、持ち場に戻る', () => {
    const r = defenseRound('split');
    r.run(8);
    stepsAtB(r, 3);
    r.run(20);
    expect(r.m.botTeam.called).toBeNull();
    expect(sides(r.defense).sort()).toEqual(['A', 'B', null]);
  });
  it('やさしいは足音に反応しない。取り返す守り方は、設置されるまで動かない', () => {
    for (const r of [defenseRound('split', { level: 'easy' }), defenseRound('retake')]) {
      r.run(8);
      stepsAtB(r, 4);
      expect(r.m.botTeam.called).toBeNull();
    }
  });
  it('30m より遠い足音は聞こえない', () => {
    const r = defenseRound('split');
    r.run(8);
    for (let i = 0; i < 20; i++) {
      Object.assign(r.attack[0]!, { x: 21, z: 25 });
      r.m.botTeam.onStep(r.attack[0]!);
    }
    r.run(3);
    expect(r.m.botTeam.called).toBeNull();
  });
});

describe('設置後の攻撃側', () => {
  const dev = { x: 19.5, z: -11.5 };
  it.each([3, 2, 1])('%i人で、守りが来る3方向をもれなく見る', (n) => {
    const posts = watchPosts('B', n, dev);
    expect(posts).toHaveLength(n);
    const seen = new Set(posts.flatMap((p) => p.looks));
    for (const l of ['db', 'mb', 'b2'] as const) expect(seen.has(NAV_NODES[l]), l).toBe(true);
    expect(seen.has(dev)).toBe(true);
  });
  it('設置したあと、別々の位置につき、違う方向を向く', () => {
    const state = new MatchState();
    const m = new Match(state, { rng: mulberry32(3), botLevel: 'normal' });
    m.startMatch();
    for (const [sid, p] of state.players)
      if (p.team === 'defense') {
        m['bots'].delete(sid);
        p.y = 200;
      }
    state.round.phase = 'combat';
    state.round.timeLeft = 90;
    for (let t = 0; t < 30 && m.device.status !== 'planted'; t += MOVE_DT) m.tick(MOVE_DT);
    expect(m.device.status).toBe('planted');
    for (let t = 0; t < 5; t += MOVE_DT) m.tick(MOVE_DT);
    const a = [...state.players.values()].filter((p) => p.team === 'attack');
    const yaws = a.map(() => ({ min: 9, max: -9 }));
    for (let t = 0; t < 6; t += MOVE_DT) {
      m.tick(MOVE_DT);
      a.forEach((p, i) => {
        yaws[i] = {
          min: Math.min(yaws[i]!.min, Math.cos(p.yaw)),
          max: Math.max(yaws[i]!.max, Math.cos(p.yaw)),
        };
      });
    }
    // 1人は北(cos>0)、1人は南(cos<0)のほうを見る
    expect(yaws.some((y) => y.max > 0.7)).toBe(true);
    expect(yaws.some((y) => y.min < -0.3)).toBe(true);
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < i; j++)
        expect(Math.hypot(a[i]!.x - a[j]!.x, a[i]!.z - a[j]!.z)).toBeGreaterThan(1.5);
  });
  it.each([
    [15.6, 21.7],
    [-2.5, -7.1],
    [0, 16],
  ])('(%f, %f)に落ちた装置を、迷わず拾いに行く', (x, z) => {
    // prettier-ignore
    for (let seed = 1; seed <= 4; seed++) {
      const state = new MatchState();
      const m = new Match(state, { rng: mulberry32(seed), botLevel: 'normal' });
      m.startMatch();
      let i = 0;
      for (const [sid, p] of state.players)
        if (p.team === 'defense') {
          m['bots'].delete(sid);
          p.y = 200;
        } else Object.assign(p, i++ ? { x: 21 - i, z: 18, hasDevice: false } : { x: -20, z: -12, hasDevice: false });
      Object.assign(m.device, { status: 'dropped', carrier: '', x, y: 0, z });
      state.round.phase = 'combat';
      state.round.timeLeft = 90;
      let t = 0;
      for (; t < 15 && (m.device.status as string) === 'dropped'; t += MOVE_DT) m.tick(MOVE_DT);
      expect(m.device.status, `種${seed}`).toBe('carried');
    }
  });
});
