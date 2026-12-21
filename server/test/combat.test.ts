import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import { ROOM_NAME, SIM_RATE, type KillMsg } from '@nova/shared';
import { createServer } from '../src/app.ts';
import type { MatchRoom } from '../src/rooms/MatchRoom.ts';

process.env.NOVA_DEBUG = '1';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('MatchRoom の撃ち合い', () => {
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

  it('正面の相手を撃ち続けると倒せて、全員に kill が届く', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const a = await colyseus.connectTo(room, { name: 'A' });
    const b = await colyseus.connectTo(room, { name: 'B' });
    const kills: KillMsg[] = [];
    b.onMessage('kill', (m: KillMsg) => kills.push(m));
    a.onMessage('shot', () => {});
    a.onMessage('hit', () => {});
    a.onMessage('kill', () => {});
    b.onMessage('shot', () => {});
    a.send('debug:nobots');
    a.send('debug:skip');
    await room.waitForNextPatch();
    a.send('debug:teleport', { x: 0, z: 18 });
    b.send('debug:teleport', { x: 0, z: 8 });
    await room.waitForNextPatch();
    expect(room.state.round.phase).toBe('combat');
    const input = a.input({ mode: 'reliable' });
    for (let i = 0; i < SIM_RATE; i++) {
      // 初期装備の標準ピストルは単発なので、押して離すを繰り返す
      Object.assign(input.data, { fire: i % 2 === 0, yaw: 0, pitch: Math.atan2(0.725 - 1.62, 10) });
      input.send();
      await wait(1000 / SIM_RATE);
    }
    await wait(200);
    const pb = room.state.players.get(b.sessionId)!;
    expect(pb.alive).toBe(false);
    expect(pb.hp).toBe(0);
    expect(room.state.players.get(a.sessionId)!.kills).toBe(1);
    expect(kills).toEqual([
      expect.objectContaining({ killer: a.sessionId, victim: b.sessionId, head: false, kn: 'A', vn: 'B' }),
    ]);
  });

  it('壁の向こうの敵はクライアントに送られず、見えると送られる', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const a = await colyseus.connectTo(room, { name: 'A' });
    const b = await colyseus.connectTo(room, { name: 'B' });
    a.send('debug:nobots');
    a.send('debug:skip');
    await room.waitForNextPatch();
    // 東の内壁(x=6〜14, z=-2〜20)をはさむ
    a.send('debug:teleport', { x: 2, z: 10 });
    b.send('debug:teleport', { x: 18, z: 10 });
    await wait(400);
    expect(room.state.round.phase).toBe('combat');
    expect(a.state.players.has(b.sessionId)).toBe(false);
    expect(a.state.players.has(a.sessionId)).toBe(true);
    // 同じ通路に出ると見える
    b.send('debug:teleport', { x: 2, z: 0 });
    await wait(400);
    expect(a.state.players.has(b.sessionId)).toBe(true);
  });

  it('入力をまとめて大量に送っても、1刻みに1つずつしか進まない(速度の上限)', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const a = await colyseus.connectTo(room);
    a.send('debug:nobots');
    a.send('debug:skip');
    await room.waitForNextPatch();
    a.send('debug:teleport', { x: 0, z: 18 });
    await room.waitForNextPatch();
    const z0 = room.state.players.get(a.sessionId)!.z;
    const input = a.input({ mode: 'reliable' });
    for (let i = 0; i < 300; i++) {
      Object.assign(input.data, { forward: 1, yaw: 0 });
      input.send();
    }
    await wait(250);
    const moved = z0 - room.state.players.get(a.sessionId)!.z;
    // 0.25秒 + 追いつき分(8刻み)で、最高速 6.75m/s でも 2.6m 以下
    expect(moved).toBeGreaterThan(0.2);
    expect(moved).toBeLessThan(2.6);
  });
});
