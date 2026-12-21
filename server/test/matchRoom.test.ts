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
