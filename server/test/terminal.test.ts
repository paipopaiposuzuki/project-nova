import { afterEach, describe, expect, it } from 'vitest';
import {
  MOVE_DT,
  NAV_NODES,
  SOLIDS,
  TERMINAL,
  TERMINAL_POS,
  applyTuning,
  emptyCommand,
  findPath,
  mulberry32,
  overlapsBox,
  pathLength,
  resetTuning,
  type PlayerCommand,
  type TerminalMsg,
} from '@nova/shared';
import { Match } from '../src/game/Match.ts';
import { MatchState } from '../src/rooms/MatchState.ts';

afterEach(() => resetTuning());

/** 攻撃 a・c、防衛 b(Bot なし)。戦闘の始めから */
function setup() {
  const state = new MatchState();
  const got: { to: string[]; msg: TerminalMsg }[] = [];
  const m = new Match(state, { rng: mulberry32(1) }, { terminal: (to, msg) => got.push({ to, msg }) });
  m.botsDisabled = true;
  const [a, b, c] = ['a', 'b', 'c'].map((id) => m.addHuman(id, id.toUpperCase()));
  c!.group = 0;
  m.startMatch();
  const run = (sec: number, cmds: Record<string, Partial<PlayerCommand>> = {}) => {
    for (let i = 0; i < Math.round(sec / MOVE_DT); i++) {
      for (const sid of ['a', 'b', 'c']) m.applyInput(sid, { ...emptyCommand(), ...cmds[sid] }, MOVE_DT);
      m.tick(MOVE_DT);
    }
  };
  state.round.timeLeft = 0;
  m.tick(MOVE_DT);
  const toTerminal = (p: object, dx = 0.5) => Object.assign(p, { x: TERMINAL_POS.x + dx, z: TERMINAL_POS.z });
  return { state, m, a: a!, b: b!, c: c!, run, got, toTerminal };
}
const F = { use: true };

describe('中央の端末', () => {
  it('両チームの出現位置から同じくらいの距離で、壁やコンテナに埋まっていない', () => {
    const pos = { ...TERMINAL_POS, y: 0 };
    expect(SOLIDS.some((s) => overlapsBox(pos, 0.5, 1.8, s))).toBe(false);
    expect(findPath('atkSpawn', 'm2')).not.toBeNull();
    expect(NAV_NODES.m2).toEqual(TERMINAL_POS);
    expect(Math.abs(pathLength('atkSpawn', 'm2') - pathLength('defSpawn', 'm2'))).toBeLessThan(2);
  });
  it('戦闘開始15秒後から使える。3秒押すと、その瞬間の敵の位置が味方にだけ届く', () => {
    const s = setup();
    s.toTerminal(s.a);
    Object.assign(s.b, { x: -20.5, z: -11.5 });
    s.run(14.8, { a: F });
    expect(s.state.round.terminal).toBe('closed');
    expect(s.a.actKind).toBe(0);
    s.run(0.3);
    expect(s.state.round.terminal).toBe('ready');
    s.run(2.9, { a: F });
    expect(s.a.actKind).toBe(3);
    expect(s.got).toHaveLength(0);
    s.run(0.2, { a: F });
    expect(s.state.round.terminal).toBe('used');
    expect(s.got).toEqual([
      { to: ['a', 'c'], msg: { ally: true, at: [[-20.5, -11.5]] } },
      { to: ['b'], msg: { ally: false, at: [] } },
    ]);
  });
  it('離すと最初から。両チーム合わせて1ラウンドに1回で、次のラウンドにはまた使える', () => {
    const s = setup();
    s.run(15.1);
    s.toTerminal(s.a);
    s.toTerminal(s.b, -0.5);
    s.run(2.5, { a: F });
    s.run(0.1);
    s.run(1, { a: F });
    expect(s.got).toHaveLength(0);
    s.run(3.1, { b: F });
    expect(s.got.map((g) => g.to)).toEqual([['b'], ['a', 'c']]);
    expect(s.got[0]!.msg.at).toHaveLength(2);
    s.run(4, { a: F });
    expect(s.got).toHaveLength(2);
    expect(s.a.actKind).toBe(0);
    s.m.killForTest('b');
    s.run(5.3);
    expect(s.state.round.num).toBe(2);
    expect(s.state.round.terminal).toBe('closed');
    // 前のラウンドの経過時間を持ち越さない
    s.state.round.timeLeft = 0;
    s.run(1);
    expect(s.state.round.terminal).toBe('closed');
  });
  it('倒された敵の位置は出さず、倒された味方にも届く。遠くからは使えない', () => {
    const s = setup();
    s.run(15.1);
    Object.assign(s.b, { x: 0, z: 3 });
    s.run(3.5, { b: F });
    expect(s.got).toHaveLength(0);
    s.m.killForTest('c');
    s.toTerminal(s.b);
    s.run(3.1, { b: F });
    expect(s.got[0]!.msg.at).toHaveLength(1);
    const t = setup();
    t.run(15.1);
    t.m.killForTest('c');
    t.toTerminal(t.a);
    t.run(3.1, { a: F });
    expect(t.got[0]!.to).toEqual(['a', 'c']);
  });
  it('設置後も使え、解除の保存された分は起動の進み具合に混ざらない', () => {
    const s = setup();
    s.run(15.1);
    Object.assign(s.state.device, { status: 'planted', site: 'A', x: -20.5, y: 0, z: -11.5, timeLeft: 40 });
    s.state.round.timeLeft = 40;
    s.m['kept'] = 3.5;
    s.toTerminal(s.b);
    s.run(0.1);
    expect(s.b.act).toBe(3.5);
    s.run(2.5, { b: F });
    expect(s.got).toHaveLength(0);
    s.run(0.6, { b: F });
    expect(s.got).toHaveLength(2);
  });
  it('tuning.json で秒数を変えられ、hold が 0 なら端末はない', () => {
    applyTuning({ terminal: { hold: 1, opens: 2 } });
    const s = setup();
    s.toTerminal(s.a);
    s.run(2.1);
    s.run(1.1, { a: F });
    expect(s.got).toHaveLength(2);
    applyTuning({ terminal: { hold: 0 } });
    const t = setup();
    t.toTerminal(t.a);
    t.run(16, { a: F });
    expect(t.state.round.terminal).toBe('');
    expect(t.got).toHaveLength(0);
    expect(TERMINAL.show).toBe(3);
  });
});
