import { describe, expect, it } from 'vitest';
import { MOVE_DT, emptyCommand, mulberry32, type NadeMsg, type PlayerCommand } from '@nova/shared';
import { Match } from '../src/game/Match.ts';
import { GrenadeState, MatchState } from '../src/rooms/MatchState.ts';

function setup(opts: { lobby?: boolean } = {}) {
  const state = new MatchState();
  const nades: NadeMsg[] = [];
  const m = new Match(state, { teamSize: 3, rng: mulberry32(2), ...opts }, { nade: (n) => nades.push(n) });
  m.botsDisabled = true;
  const a = m.addHuman('a', 'A');
  const b = m.addHuman('b', 'B');
  if (!opts.lobby) m.startMatch();
  const step = (sid: string, c: Partial<PlayerCommand> = {}, n = 1) => {
    for (let i = 0; i < n; i++) {
      m.applyInput(sid, { ...emptyCommand(), ...c }, MOVE_DT);
      m.tick(MOVE_DT);
    }
  };
  const toCombat = () => {
    state.round.timeLeft = 0;
    m.tick(MOVE_DT);
  };
  return { state, m, a, b, step, toCombat, nades };
}

describe('ナイフ', () => {
  it('2m以内の相手を振ると胴50、頭100', () => {
    const { a, b, step, toCombat } = setup();
    toCombat();
    Object.assign(a, { x: 0, z: 10 });
    Object.assign(b, { x: 0, z: 8.6 });
    step('a', { slot: 3 });
    step('a', {}, 30);
    step('a', { fire: true, yaw: 0, pitch: Math.atan2(0.725 - 1.62, 1.4) }, 1);
    expect(b.hp).toBe(50);
  });
  it('遠い相手には届かない', () => {
    const { a, b, step, toCombat } = setup();
    toCombat();
    Object.assign(a, { x: 0, z: 4 });
    Object.assign(b, { x: 0, z: 0 });
    step('a', { slot: 3 });
    step('a', {}, 30);
    step('a', { fire: true, yaw: 0 }, 40);
    expect(b.hp).toBe(100);
  });
});

describe('投げ物', () => {
  it('購入フェーズにスモーク1つ・フラッシュ2つまで買える', () => {
    const { m, a } = setup();
    a.money = 9000;
    expect(m.buy('a', 'smoke')).toBe(true);
    expect(m.buy('a', 'smoke')).toBe(false);
    expect(m.buy('a', 'flash')).toBe(true);
    expect(m.buy('a', 'flash')).toBe(true);
    expect(m.buy('a', 'flash')).toBe(false);
    expect(a.money).toBe(9000 - 300 - 400);
  });
  it('スモークは投げると飛び、炸裂して15秒残り、消える', () => {
    const { state, a, step, toCombat, nades, m } = setup();
    a.nSmoke = 1;
    toCombat();
    step('a', { slot: 4 });
    step('a', {}, 30);
    step('a', { fire: true, yaw: 0, pitch: 0.2 });
    expect(state.grenades.size).toBe(1);
    expect(a.nSmoke).toBe(0);
    for (let i = 0; i < 3 / MOVE_DT; i++) m.tick(MOVE_DT);
    const g = [...state.grenades.values()][0]!;
    expect(g.state).toBe('smoke');
    expect(nades.map((n) => n.e)).toContain('smoke');
    for (let i = 0; i < 15.5 / MOVE_DT; i++) m.tick(MOVE_DT);
    expect(state.grenades.size).toBe(0);
  });
  it('フラッシュは1秒後に炸裂し、向いていた相手と自分を盲目にする', () => {
    const { state, a, b, step, toCombat, m } = setup();
    a.nFlash = 1;
    toCombat();
    // a(攻撃側、北を向く)が前へ投げる。b(防衛側)は a の方(南)を向いている
    Object.assign(a, { x: 0, z: 6 });
    Object.assign(b, { x: 0, z: -10, yaw: Math.PI });
    step('a', { slot: 5 });
    step('a', {}, 30);
    step('a', { scope: true, yaw: 0, pitch: 0.1 }); // 近くへ
    for (let i = 0; i < 1.05 / MOVE_DT; i++) m.tick(MOVE_DT);
    expect(state.grenades.size).toBe(0);
    expect(b.blind).toBeGreaterThan(1);
    expect(a.blind).toBeGreaterThan(0);
  });
});

describe('待合室(友達と遊ぶ部屋)', () => {
  it('集まってチームを選び、部屋を作った人が開始すると Bot で埋めて始まる', () => {
    const { state, m, a, b } = setup({ lobby: true });
    m.botsDisabled = false;
    expect(state.round.phase).toBe('lobby');
    expect(state.host).toBe('a');
    expect(a.group).toBe(0);
    expect(b.group).toBe(1);
    expect(m.chooseTeam('b', 0)).toBe(true);
    expect(b.group).toBe(0);
    expect(m.startFromLobby('b')).toBe(false); // 部屋を作った人だけ
    expect(m.startFromLobby('a')).toBe(true);
    expect(state.round.phase).toBe('buy');
    expect(state.players.size).toBe(6);
    expect([...state.players.values()].filter((p) => p.group === 0 && !p.isBot)).toHaveLength(2);
  });
  it('試合が終わると待合室に戻り、Bot は外れる', () => {
    const { state, m } = setup({ lobby: true });
    m.botsDisabled = false;
    m.startFromLobby('a');
    state.round.score0 = 4;
    // 次のラウンドを攻撃側(グループ0)が全滅で取って試合終了にする
    state.round.timeLeft = 0;
    m.tick(MOVE_DT);
    for (const p of state.players.values()) if (p.group === 1) p.alive = false;
    m.tick(MOVE_DT);
    expect(state.round.phase).toBe('matchEnd');
    for (let i = 0; i < 10.5 / MOVE_DT; i++) m.tick(MOVE_DT);
    expect(state.round.phase).toBe('lobby');
    expect([...state.players.values()].some((p) => p.isBot)).toBe(false);
  });
  it('部屋を作った人が抜けると、残った人が引き継ぐ', () => {
    const { state, m } = setup({ lobby: true });
    m.removePlayer('a');
    expect(state.host).toBe('b');
  });
});

describe('見えている相手', () => {
  it('壁の向こうの敵は見えず、スモークの向こうも見えない。味方と自分はいつも見える', () => {
    const { state, m, a, b, toCombat } = setup();
    toCombat();
    Object.assign(a, { x: 2, z: 6 });
    Object.assign(b, { x: 18, z: 6 });
    expect(m.visibleTo('a').has('b')).toBe(false);
    expect(m.visibleTo('a').has('a')).toBe(true);
    Object.assign(b, { x: 2, z: -2 });
    expect(m.visibleTo('a').has('b')).toBe(true);
    // 間にスモーク
    const g = new GrenadeState();
    Object.assign(g, { kind: 'smoke', state: 'smoke', x: 2, y: 0.1, z: 2, left: 10 });
    state.grenades.set('s', g);
    // 見えなくなっても少しの間(0.4秒)は送る
    expect(m.visibleTo('a').has('b')).toBe(true);
    for (let i = 0; i < 0.5 / MOVE_DT; i++) m.tick(MOVE_DT);
    expect(m.visibleTo('a').has('b')).toBe(false);
  });
  it('ラウンドの終わりは全員見える', () => {
    const { state, m, a, b } = setup();
    Object.assign(a, { x: 2, z: 6 });
    Object.assign(b, { x: 18, z: 6 });
    state.round.phase = 'end';
    expect(m.visibleTo('a').has('b')).toBe(true);
  });
});
