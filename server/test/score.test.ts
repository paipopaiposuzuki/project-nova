import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import { MOVE_DT, ROOM_NAME, ROUND_TIME, mulberry32 } from '@nova/shared';
import { createServer } from '../src/app.ts';
import { Match } from '../src/game/Match.ts';
import type { MatchRoom } from '../src/rooms/MatchRoom.ts';
import { MatchState } from '../src/rooms/MatchState.ts';

process.env.NOVA_DEBUG = '1';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 友達の部屋で、グループ0が最後のラウンドを取って試合終了になったところ */
function ended(n = 2, lobby = true) {
  const m = new Match(new MatchState(), { rng: mulberry32(1), lobby });
  for (let i = 0; i < n; i++) m.addHuman(`p${i}`, `P${i}`);
  if (lobby) m.startFromLobby('p0');
  finish(m);
  return m;
}
function finish(m: Match) {
  const r = m.round;
  r.score0 = 4;
  r.timeLeft = 0;
  m.tick(MOVE_DT);
  for (const p of m.state.players.values()) if (p.group === 1) p.alive = false;
  m.tick(MOVE_DT);
  expect(r.phase).toBe('matchEnd');
}
const run = (m: Match, sec: number) => {
  for (let i = 0; i < Math.round(sec / MOVE_DT); i++) m.tick(MOVE_DT);
};

describe('もう1回とチーム替え', () => {
  it('全員が「もう1回」を選ぶと、同じ部屋・同じチームですぐ次の試合が始まる', () => {
    const m = ended();
    const groups = [...m.state.players.values()].map((p) => p.group);
    m.voteAgain('p0');
    run(m, 1);
    expect(m.round.phase).toBe('matchEnd');
    m.voteAgain('p1');
    m.tick(MOVE_DT);
    expect(m.round).toMatchObject({ phase: 'buy', num: 1, score0: 0, score1: 0 });
    expect([...m.state.players.values()].map((p) => p.group)).toEqual(groups);
    m.tick(MOVE_DT);
    expect([...m.state.scores.values()].every((s) => !s.again && s.kills === 0)).toBe(true);
  });
  it('だれも押さなくても、15秒で次の試合が始まる(友達の部屋も、すぐ対戦の部屋も)', () => {
    expect(ROUND_TIME.matchEnd).toBe(15);
    for (const lobby of [true, false]) {
      const m = ended(2, lobby);
      run(m, 14.8);
      expect(m.round.phase).toBe('matchEnd');
      run(m, 0.4);
      expect(m.round).toMatchObject({ phase: 'buy', num: 1 });
    }
  });
  it('押していない人が抜けると、残った全員が押していれば始まる', () => {
    const m = ended(3);
    m.voteAgain('p0');
    m.voteAgain('p1');
    m.removePlayer('p2');
    run(m, 0.1);
    expect(m.round.phase).toBe('buy');
  });
  it('友達の部屋で1人が「チーム替え」を選ぶと、待合室へ戻る。Bot は外れる', () => {
    const m = ended();
    m.voteAgain('p0');
    expect(m.voteTeams('p1')).toBe(true);
    expect(m.round.phase).toBe('lobby');
    expect([...m.state.players.values()].some((p) => p.isBot)).toBe(false);
  });
  it('すぐ対戦の部屋では待合室へ戻れず、試合中はどちらも選べない', () => {
    expect(ended(2, false).voteTeams('p0')).toBe(false);
    const m = ended();
    run(m, 16);
    expect(m.voteAgain('p0')).toBe(false);
    expect(m.voteTeams('p0')).toBe(false);
  });
});

describe('おまかせで分ける', () => {
  it('この部屋の成績を使って分ける。押せるのは部屋を作った人だけで、待合室の間だけ', () => {
    const m = new Match(new MatchState(), { rng: mulberry32(2), lobby: true });
    for (let i = 0; i < 4; i++) m.addHuman(`p${i}`, `P${i}`);
    m.startFromLobby('p0');
    // p0・p1 が強く、p2・p3 が弱い成績にする
    const set = (id: string, kills: number, deaths: number) =>
      Object.assign(m.player(id)!, { kills, deaths });
    set('p0', 6, 0);
    set('p1', 5, 0);
    set('p2', 0, 5);
    set('p3', 0, 6);
    finish(m);
    expect(m.autoTeams('p0')).toBe(false);
    m.voteTeams('p0');
    expect(m.autoTeams('p1')).toBe(false);
    expect(m.autoTeams('p0')).toBe(true);
    const g = (id: string) => m.player(id)!.group;
    // 6 と −6、5 と −5 が組になる分け方だけが、差0
    expect(g('p0')).toBe(g('p3'));
    expect(g('p1')).toBe(g('p2'));
    expect(g('p0')).not.toBe(g('p1'));
  });
});

describe('得点表の通信', () => {
  let colyseus: ColyseusTestServer;
  beforeAll(async () => {
    colyseus = await boot(createServer());
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  it('全員の分がサーバーの記録どおりに届き、見えない敵の位置・体力・所持金は届かない', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const a = await colyseus.connectTo(room, { name: 'A' });
    const b = await colyseus.connectTo(room, { name: 'B' });
    a.send('debug:skip');
    a.send('debug:teleport', { x: 2, z: 5 });
    b.send('debug:teleport', { x: 18, z: 5 });
    await room.waitForNextPatch();
    Object.assign(room.state.players.get(b.sessionId)!, { kills: 3, deaths: 2, hp: 41, money: 4321 });
    await wait(700);
    expect(room.state.round.phase).toBe('combat');
    // 敵 b は壁の向こうで見えていないが、得点表の行は届いている
    expect(a.state.players.has(b.sessionId)).toBe(false);
    const got = a.state.scores.toJSON() as Record<string, Record<string, unknown>>;
    expect(Object.keys(got)).toHaveLength(6);
    expect(got[b.sessionId]).toEqual({
      name: 'B',
      group: 1,
      isBot: false,
      kills: 3,
      deaths: 2,
      connected: true,
      again: false,
    });
    for (const [id, p] of room.state.players)
      expect(got[id]).toMatchObject({ kills: p.kills, deaths: p.deaths, group: p.group, name: p.name });
    // 届いた状態のどこにも、見えない敵の体力と所持金がない
    const text = JSON.stringify(a.state.toJSON());
    expect(text).not.toContain('4321');
    expect(text).not.toMatch(/"hp":41\b/);
  });
});
