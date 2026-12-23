import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import { MOVE_DT, ROOM_NAME, emptyCommand, mulberry32, yawTo, type MarkMsg } from '@nova/shared';
import { createServer } from '../src/app.ts';
import { Match } from '../src/game/Match.ts';
import type { MatchRoom } from '../src/rooms/MatchRoom.ts';
import { GrenadeState, MatchState } from '../src/rooms/MatchState.ts';

process.env.NOVA_DEBUG = '1';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** a・c が攻撃側、b・d が防衛側。戦闘中 */
function setup() {
  const got: { to: string[]; m: MarkMsg }[] = [];
  const m = new Match(new MatchState(), { rng: mulberry32(1) }, { mark: (to, x) => got.push({ to, m: x }) });
  m.botsDisabled = true;
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((s) => m.addHuman(s, s.toUpperCase()));
  m.startMatch();
  m.round.timeLeft = 0;
  m.tick(MOVE_DT);
  const put = (p: typeof a, x: number, z: number) => Object.assign(p!, { x, y: 0, z, vx: 0, vz: 0 });
  put(c, -20, 25);
  put(d, 20, -25);
  /** a が (x, y, z) を見る */
  const look = (x: number, y: number, z: number) => {
    const yaw = yawTo(a!, { x, z });
    const pitch = Math.atan2(y - 1.62, Math.hypot(x - a!.x, z - a!.z));
    m.applyInput('a', { ...emptyCommand(), yaw, pitch }, MOVE_DT);
  };
  const run = (sec: number) => {
    for (let i = 0; i < Math.round(sec / MOVE_DT); i++) m.tick(MOVE_DT);
  };
  return { m, a: a!, b: b!, c: c!, got, put, look, run };
}

describe('合図', () => {
  it('見えている敵を指すと「敵」、床や壁を指すと「ここ」。味方(と本人)だけに届く', () => {
    const { m, a, b, got, put, look, run } = setup();
    put(a, 2, 6);
    put(b, 2, -2);
    look(2, 1, -2);
    expect(m.mark('a')).toBe(true);
    expect(got[0]).toEqual({ to: ['a', 'c'], m: { id: 'a', kind: 'enemy', x: 2, y: 1, z: -2 } });
    run(1);
    look(4, 0, 2);
    expect(m.mark('a')).toBe(true);
    expect(got[1]!.m.kind).toBe('here');
    expect(got[1]!.m.x).toBeCloseTo(4, 1);
    expect(got[1]!.m.z).toBeCloseTo(2, 1);
    expect(got[1]!.to).toEqual(['a', 'c']);
  });

  it('壁・煙の向こうの敵や、盲目の間は、敵がいないときとまったく同じ「ここ」になる', () => {
    const pointAt = (enemyThere: boolean, kind: 'wall' | 'smoke' | 'blind') => {
      const { m, a, b, got, put, look } = setup();
      put(a, 2, 5);
      const at = kind === 'wall' ? { x: 18, z: 5 } : { x: 2, z: -3 };
      if (enemyThere) put(b, at.x, at.z);
      else put(b, -20, -25);
      if (kind === 'smoke') {
        const g = new GrenadeState();
        Object.assign(g, { kind: 'smoke', state: 'smoke', x: 2, y: 0.1, z: 1, left: 10 });
        m.state.grenades.set('s', g);
      }
      look(at.x, 1, at.z);
      if (kind === 'blind') a.blind = 1;
      m.mark('a');
      return got[0]?.m;
    };
    for (const kind of ['wall', 'smoke', 'blind'] as const) {
      const there = pointAt(true, kind);
      expect(there?.kind, kind).toBe('here');
      expect(there, kind).toEqual(pointAt(false, kind));
    }
  });

  it('1人1秒に1回まで。空・倒されている間・待合室や結果の間は出せない', () => {
    const { m, a, got, put, look, run } = setup();
    put(a, 2, 6);
    look(2, 0, 2);
    for (let i = 0; i < 180; i++) {
      m.mark('a');
      m.tick(MOVE_DT);
    }
    expect(got).toHaveLength(3);
    run(1);
    m.applyInput('a', { ...emptyCommand(), pitch: 1.4 }, MOVE_DT);
    expect(m.mark('a')).toBe(false);
    look(2, 0, 2);
    m.round.phase = 'end';
    expect(m.mark('a')).toBe(false);
    m.round.phase = 'combat';
    m.killForTest('a');
    expect(m.mark('a')).toBe(false);
    expect(m.mark('nobody')).toBe(false);
  });
});

describe('合図の届け先(通信)', () => {
  let colyseus: ColyseusTestServer;
  beforeAll(async () => {
    colyseus = await boot(createServer());
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });
  it('敵のチームには届かない', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const got: string[] = [];
    const join = async (name: string) => {
      const c = await colyseus.connectTo(room, { name });
      c.onMessage('mark', (m: MarkMsg) => got.push(`${name}:${m.kind}`));
      return c;
    };
    const a = await join('A');
    for (const n of ['B', 'C', 'D']) await join(n);
    await room.waitForNextPatch();
    // 足元の床を指す。余計なものを付けて送っても、位置と種類には使われない
    const input = a.input({ mode: 'reliable' });
    Object.assign(input.data, { yaw: 0, pitch: -0.8 });
    input.send();
    await wait(100);
    for (let i = 0; i < 10; i++) a.send('mark', { kind: 'enemy', x: 0, y: 0, z: 0 });
    await wait(200);
    expect(got.sort()).toEqual(['A:here', 'C:here']);
  });
});
