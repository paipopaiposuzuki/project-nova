import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import { MOVE_DT, ROOM_NAME, SEAT_HOLD, mulberry32 } from '@nova/shared';
import { createServer } from '../src/app.ts';
import { Match } from '../src/game/Match.ts';
import { MatchRoom } from '../src/rooms/MatchRoom.ts';
import { MatchState } from '../src/rooms/MatchState.ts';

process.env.NOVA_DEBUG = '1';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
interface Conn {
  reconnection: { enabled: boolean };
  reconnectionToken: string;
  leave(consented?: boolean): Promise<number>;
}
/** 通信が切れた(自分で出たのではない)ことにする。SDK の自動再接続は止めて、戻る時機をテストで決める */
const cut = async (c: Conn) => {
  c.reconnection.enabled = false;
  const token = c.reconnectionToken;
  await c.leave(false);
  await wait(50);
  return token;
};

function setup(lobby = false) {
  const m = new Match(new MatchState(), { rng: mulberry32(1), lobby });
  const a = m.addHuman('a', 'A');
  const b = m.addHuman('b', 'B');
  const run = (sec: number) => {
    for (let i = 0; i < Math.round(sec / MOVE_DT); i++) m.tick(MOVE_DT);
  };
  return { m, a, b, run };
}

describe('切断と復帰(試合の進行)', () => {
  it('切断中は Bot が動かし、所持金は使わない。戻ると本人の入力だけで動く', () => {
    const { m, a, run } = setup();
    a.money = 5000;
    m.disconnect('a');
    expect(m.state.scores.get('a')!.connected).toBe(false);
    run(15);
    expect(a.money).toBe(5000);
    expect(a.w1).toBe(-1);
    run(8);
    const z = a.z;
    expect(z).not.toBe(26);
    m.reconnect('a');
    expect(m.state.scores.get('a')!.connected).toBe(true);
    const at = { x: a.x, z: a.z };
    run(1);
    expect({ x: a.x, z: a.z }).toEqual(at);
  });
  it('切断中に倒され、ラウンドをまたいでも、成績とチームが残り、次のラウンドで復活する', () => {
    const { m, a, run } = setup();
    a.kills = 4;
    m.disconnect('a');
    m.round.timeLeft = 0;
    run(0.1);
    m.killForTest('a');
    expect(a.alive).toBe(false);
    m.round.phase = 'end';
    m.round.timeLeft = 0;
    run(0.1);
    expect(m.round).toMatchObject({ phase: 'buy', num: 2 });
    expect(a).toMatchObject({ alive: true, kills: 4, deaths: 1, group: 0, isBot: false });
    m.reconnect('a');
    expect(m.player('a')).toBe(a);
    // 人として数えたままなので、Bot は増えない
    expect(m.state.players.size).toBe(6);
  });
  it('部屋を作った人が切れると、つながっている人が引き継ぎ、戻ると役割も戻る', () => {
    const { m } = setup(true);
    m.disconnect('a');
    expect(m.state.host).toBe('b');
    m.reconnect('a');
    expect(m.state.host).toBe('a');
    m.disconnect('a');
    m.removePlayer('a');
    expect(m.state.host).toBe('b');
  });
  it('切断している人の返事は、「もう1回」で待たない', () => {
    const { m, run } = setup();
    m.round.phase = 'matchEnd';
    m.round.timeLeft = 15;
    m.disconnect('b');
    m.voteAgain('a');
    run(0.1);
    expect(m.round.phase).toBe('buy');
  });
});

describe('切断と復帰(通信)', () => {
  let colyseus: ColyseusTestServer;
  beforeAll(async () => {
    colyseus = await boot(createServer());
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });
  beforeEach(() => {
    MatchRoom.seatHold = 5;
  });
  afterEach(async () => {
    MatchRoom.seatHold = SEAT_HOLD;
    await colyseus.cleanup();
  });

  it('合鍵で戻ると、同じ席(所持金・武器・成績・チーム)に戻り、同じ人が2人にならない', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const a = await colyseus.connectTo(room, { name: 'A' });
    const b = await colyseus.connectTo(room, { name: 'B' });
    await room.waitForNextPatch();
    a.send('debug:money', { money: 6000 });
    a.send('buy', { weapon: 'smg' });
    await wait(100);
    const id = a.sessionId;
    const p = room.state.players.get(id)!;
    Object.assign(p, { kills: 3, deaths: 1 });
    const before = { money: p.money, w1: p.w1, kills: p.kills, deaths: p.deaths, group: p.group };
    expect(before.money).toBe(4800);
    const token = await cut(a);
    expect(room.state.players.get(id)).toBe(p);
    expect(room.state.scores.get(id)!.connected).toBe(false);
    await wait(300);
    // ページを開き直したのと同じ:新しい接続で、合鍵だけを使う
    const back = await colyseus.sdk.reconnect<MatchRoom>(token);
    expect(back.sessionId).toBe(id);
    await wait(200);
    expect(room.state.players.get(id)).toMatchObject(before);
    expect(room.state.scores.get(id)!.connected).toBe(true);
    expect([...room.state.players.values()].filter((o) => !o.isBot).map((o) => o.name)).toEqual(['A', 'B']);
    expect(room.state.players.size).toBe(6);
    // 戻った人に、自分と得点表が届いている
    expect(back.state.players.get(id)?.money).toBe(before.money);
    expect(back.state.scores.size).toBe(6);
    // 使った合鍵では、もう入れない
    await expect(colyseus.sdk.reconnect(token)).rejects.toBeTruthy();
    void b;
  });

  it('戻った人にも、見えない敵は届かない', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const a = await colyseus.connectTo(room, { name: 'A' });
    const b = await colyseus.connectTo(room, { name: 'B' });
    a.send('debug:nobots');
    a.send('debug:skip');
    await wait(100);
    a.send('debug:teleport', { x: 2, z: 5 });
    b.send('debug:teleport', { x: 2, z: 0 });
    await wait(300);
    expect(a.state.players.has(b.sessionId)).toBe(true);
    const token = await cut(a);
    // いない間に、敵が壁の向こうへ移る。a の体は元の場所に戻しておく
    b.send('debug:teleport', { x: 18, z: 5 });
    await wait(700);
    Object.assign(room.state.players.get(a.sessionId)!, { x: 2, z: 5, vx: 0, vz: 0 });
    const back = await colyseus.sdk.reconnect<MatchRoom>(token);
    let leaked = false;
    back.onStateChange((s) => (leaked ||= s.players.has(b.sessionId)));
    await wait(500);
    expect(room.state.round.phase).toBe('combat');
    expect(leaked).toBe(false);
    expect(back.state.players.has(a.sessionId)).toBe(true);
  });

  it('時間を過ぎると席がなくなり、戻れない。自分で出たときは、すぐになくなる', async () => {
    expect(SEAT_HOLD).toBe(60);
    MatchRoom.seatHold = 1;
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const a = await colyseus.connectTo(room, { name: 'A' });
    const b = await colyseus.connectTo(room, { name: 'B' });
    const c = await colyseus.connectTo(room, { name: 'C' });
    const token = await cut(a);
    expect(room.state.players.has(a.sessionId)).toBe(true);
    await wait(1300);
    expect(room.state.players.has(a.sessionId)).toBe(false);
    await expect(colyseus.sdk.reconnect(token)).rejects.toBeTruthy();
    const left = b.reconnectionToken;
    await b.leave();
    await wait(100);
    expect(room.state.players.has(b.sessionId)).toBe(false);
    await expect(colyseus.sdk.reconnect(left)).rejects.toBeTruthy();
    expect(room.state.players.has(c.sessionId)).toBe(true);
  });
});
