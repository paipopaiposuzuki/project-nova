import { afterEach, describe, expect, it } from 'vitest';
import {
  MOVE_DT,
  NAV_NODES,
  ROUND_TIME,
  UTILITY,
  applyTuning,
  emptyCommand,
  mulberry32,
  resetTuning,
  type PlayerCommand,
} from '@nova/shared';
import { BotBrain } from '../src/game/Bot.ts';
import { Match } from '../src/game/Match.ts';
import { GrenadeState, MatchState } from '../src/rooms/MatchState.ts';

afterEach(() => resetTuning());

/** 攻撃 a、防衛 b・c の3人(Bot なし)。戦闘中から始める */
function setup() {
  const state = new MatchState();
  const sounds: number[] = [];
  const m = new Match(state, { rng: mulberry32(1) }, { defuse: () => sounds.push(m.time) });
  m.botsDisabled = true;
  const a = m.addHuman('a', 'A');
  const b = m.addHuman('b', 'B');
  const c = m.addHuman('c', 'C');
  m.startMatch();
  c.group = 1;
  c.team = 'defense';
  state.round.timeLeft = 0;
  m.tick(MOVE_DT);
  /** 決めた秒数だけ、cmds の人がその入力を続ける */
  const run = (sec: number, cmds: Record<string, Partial<PlayerCommand>> = {}) => {
    for (let i = 0; i < Math.round(sec / MOVE_DT); i++) {
      for (const sid of ['a', 'b', 'c'])
        m.applyInput(sid, { ...emptyCommand(), yaw: state.players.get(sid)!.yaw, ...cmds[sid] }, MOVE_DT);
      m.tick(MOVE_DT);
    }
  };
  return { state, m, a, b, c, run, sounds };
}

function planted() {
  const s = setup();
  const n = NAV_NODES.siteA;
  Object.assign(s.a, { hasDevice: false, x: -28, z: -28 });
  Object.assign(s.state.device, {
    status: 'planted',
    site: 'A',
    x: n.x,
    y: 0,
    z: n.z,
    timeLeft: 40,
    carrier: '',
  });
  s.state.round.timeLeft = 40;
  for (const p of [s.b, s.c]) Object.assign(p, { x: n.x + 1, z: n.z });
  return s;
}
const F = { use: true };

describe('解除の半分の保存', () => {
  it('3.5秒より前に離すと最初から', () => {
    const s = planted();
    s.run(3.4, { b: F });
    s.run(0.1);
    expect(s.b.act).toBe(0);
    s.run(6.9, { b: F });
    expect(s.state.device.status).toBe('planted');
    s.run(0.2, { b: F });
    expect(s.state.device.status).toBe('defused');
  });
  it('3.5秒まで進めて離すと、次は半分から。それ以上進めても、戻るのは半分', () => {
    const s = planted();
    s.run(5, { b: F });
    s.run(1);
    expect(s.b.act).toBe(3.5);
    expect(s.b.actKind).toBe(0);
    s.run(3.3, { b: F });
    expect(s.state.device.status).toBe('planted');
    s.run(0.3, { b: F });
    expect(s.state.device.status).toBe('defused');
  });
  it('進めた人が倒されても、味方が半分から引き継げる', () => {
    const s = planted();
    s.run(3.6, { b: F });
    s.m.killForTest('b');
    s.run(0.1);
    expect(s.c.act).toBe(3.5);
    s.run(3.6, { c: F });
    expect(s.state.device.status).toBe('defused');
  });
  it('攻撃側には保存された分を見せない。次のラウンドには残らない', () => {
    const s = planted();
    s.run(4, { b: F });
    s.run(0.1);
    expect(s.a.act).toBe(0);
    s.state.round.timeLeft = 0;
    s.state.device.timeLeft = 0;
    s.run(ROUND_TIME.roundEnd + 0.2);
    expect(s.state.round.phase).toBe('buy');
    s.run(0.1);
    expect(s.b.act).toBe(0);
    expect(s.m['kept']).toBe(0);
  });
  it('tuning.json で秒数を変えられ、0 なら無効になる', () => {
    applyTuning({ round: { defuseKeep: 2 } });
    const s = planted();
    s.run(2.1, { b: F });
    s.run(0.1);
    expect(s.b.act).toBe(2);
    applyTuning({ round: { defuseKeep: 0 } });
    const t = planted();
    t.run(6, { b: F });
    t.run(0.1);
    expect(t.b.act).toBe(0);
  });
  it('音は押し始めだけ鳴り、連打しても1秒に1回まで', () => {
    const s = planted();
    s.run(3, { b: F });
    expect(s.sounds).toHaveLength(1);
    s.run(0.1);
    s.run(0.5, { b: F });
    expect(s.sounds).toHaveLength(2);
    for (let i = 0; i < 20; i++) {
      s.run(0.05);
      s.run(0.05, { b: F });
    }
    expect(s.sounds.length).toBeLessThanOrEqual(4);
  });
});

describe('フラッシュで煙が晴れる', () => {
  /** a(z=6)と b(z=-2)の間に煙。flashAt でフラッシュを炸裂させる */
  function smoked() {
    const s = setup();
    Object.assign(s.a, { x: 2, z: 6, yaw: 0 });
    Object.assign(s.b, { x: 2, z: -2, yaw: Math.PI });
    Object.assign(s.c, { x: 28, z: -28 });
    const g = new GrenadeState();
    Object.assign(g, { kind: 'smoke', state: 'smoke', x: 2, y: 0.1, z: 2, left: 10 });
    s.state.grenades.set('s', g);
    s.run(0.6);
    const flash = (x: number, y: number, z: number) => {
      s.m['throwGrenade']({ kind: 'flash', origin: { x, y, z }, vel: { x: 0, y: 0, z: 0 } });
      s.m['grenades'].get([...s.state.grenades.keys()].at(-1)!)!.t = UTILITY.flash.fuse;
      s.run(MOVE_DT);
    };
    return { ...s, g, flash };
  }
  /** 見えるか:送る判定 / Bot の視界 / 合図 が、いつも同じ答えになること */
  function sees(s: ReturnType<typeof smoked>) {
    const server = s.m.visibleTo('a').has('b');
    const brain = new BotBrain('a', s.m);
    s.a.blind = 0;
    const bot = brain['canSee'](s.b);
    const smokes = s.m.smokes().length === 0;
    expect(bot).toBe(smokes);
    return { server, bot };
  }

  it('煙の中で炸裂すると1.5秒だけ向こうが見え、また見えなくなる。煙の残り時間は延びない', () => {
    const s = smoked();
    expect(sees(s)).toEqual({ server: false, bot: false });
    s.flash(2, 1, 2);
    expect(sees(s)).toEqual({ server: true, bot: true });
    s.run(1.4);
    expect(sees(s)).toEqual({ server: true, bot: true });
    s.run(0.2);
    expect(sees(s).bot).toBe(false);
    // 見えなくなってからも0.4秒は送る(いつもと同じ)
    s.run(0.5);
    expect(sees(s)).toEqual({ server: false, bot: false });
    expect(s.g.left).toBeCloseTo(10 - 0.6 - 1.4 - 0.2 - 0.5 - MOVE_DT, 1);
    s.run(8);
    expect(s.state.grenades.size).toBe(0);
  });
  it('近くなら煙の外でも晴れ、遠ければ晴れない', () => {
    const near = smoked();
    near.flash(2, 1, 6);
    expect(near.g.clear).toBeGreaterThan(1.4);
    const far = smoked();
    far.flash(2, 1, -4.5);
    expect(far.g.clear).toBe(0);
  });
  it('tuning.json で秒数を変えられ、0 なら無効になる', () => {
    applyTuning({ utility: { flash: { smokeClear: 0.5 } } });
    const s = smoked();
    s.flash(2, 1, 2);
    expect(s.g.clear).toBeCloseTo(0.5, 1);
    applyTuning({ utility: { flash: { smokeClear: 0 } } });
    const t = smoked();
    t.flash(2, 1, 2);
    expect(sees(t)).toEqual({ server: false, bot: false });
  });
});
