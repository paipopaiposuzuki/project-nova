import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import { ROOM_NAME } from '@nova/shared';
import { createServer } from '../src/app.ts';
import type { MatchRoom } from '../src/rooms/MatchRoom.ts';

describe('MatchRoom', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    colyseus = await boot(createServer());
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });
  afterEach(async () => {
    await colyseus.cleanup();
  });

  it('2人が同じルームに入り、別々のチームに分かれ、残りは Bot で3対3になる', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const a = await colyseus.connectTo(room, { name: 'A' });
    const b = await colyseus.connectTo(room, { name: 'B' });
    await room.waitForNextPatch();

    expect(room.state.players.get(a.sessionId)?.team).toBe('attack');
    expect(room.state.players.get(b.sessionId)?.team).toBe('defense');
    expect(room.state.players.size).toBe(6);
    expect([...room.state.players.values()].filter((p) => p.isBot)).toHaveLength(4);
    expect(room.state.round.phase).toBe('buy');
  });

  it('size=2 の部屋は2対2', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME, { size: 2 });
    await colyseus.connectTo(room);
    await room.waitForNextPatch();
    expect(room.state.players.size).toBe(4);
    expect(room.maxClients).toBe(4);
  });

  it('「すぐ遊ぶ」は、Bot の強さが同じ部屋にだけ相乗りする。知らない強さは「ふつう」', async () => {
    const quick = (botLevel: string) => colyseus.sdk.joinOrCreate(ROOM_NAME, { size: 3, botLevel });
    const a = await quick('hard');
    const b = await quick('easy');
    const c = await quick('hard');
    expect(c.roomId).toBe(a.roomId);
    expect(b.roomId).not.toBe(a.roomId);
    expect(colyseus.getRoomById<MatchRoom>(a.roomId).state.botLevel).toBe('hard');
    expect(colyseus.getRoomById<MatchRoom>(b.roomId).state.botLevel).toBe('easy');
    const odd = await colyseus.createRoom<MatchRoom>(ROOM_NAME, { botLevel: 'x' });
    expect(odd.state.botLevel).toBe('normal');
  });

  it('/tuning は今の数値の上書きを返す', async () => {
    const res = await colyseus.http.get('/tuning');
    expect(res.data).toEqual({ t: null });
  });

  it('6人で満員になる', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    for (let i = 0; i < 6; i++) await colyseus.connectTo(room);
    expect(room.clients.length).toBe(6);
    await expect(colyseus.connectTo(room)).rejects.toBeTruthy();
  });

  it('退室するとプレイヤーが消える', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const a = await colyseus.connectTo(room);
    const b = await colyseus.connectTo(room);
    await a.leave();
    await room.waitForNextPatch();
    expect(room.state.players.has(a.sessionId)).toBe(false);
    expect(room.state.players.has(b.sessionId)).toBe(true);
  });
});
