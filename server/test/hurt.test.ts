import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import {
  KNIFE_INDEX,
  MOVE_DT,
  ROOM_NAME,
  SIM_RATE,
  emptyCommand,
  mulberry32,
  screenAngle,
  weaponIndex,
  yawTo,
  type DeathMsg,
  type HurtMsg,
  type PlayerCommand,
} from '@nova/shared';
import { createServer } from '../src/app.ts';
import { Match } from '../src/game/Match.ts';
import type { MatchRoom } from '../src/rooms/MatchRoom.ts';
import { MatchState } from '../src/rooms/MatchState.ts';

process.env.NOVA_DEBUG = '1';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** a(攻撃側)が b(防衛側)を撃つ。中央の開けた所を使う */
function setup() {
  const hurts: [string, HurtMsg][] = [];
  const deaths: [string, DeathMsg][] = [];
  const m = new Match(
    new MatchState(),
    { rng: mulberry32(1) },
    { hurt: (sid, x) => hurts.push([sid, x]), death: (sid, x) => deaths.push([sid, x]) },
  );
  m.botsDisabled = true;
  const a = m.addHuman('a', 'A');
  const b = m.addHuman('b', 'B');
  m.startMatch();
  m.round.timeLeft = 0;
  m.tick(MOVE_DT);
  const shoot = (c: Partial<PlayerCommand> = {}, height = 0.725) => {
    const pitch = Math.atan2(height - 1.62, Math.hypot(b.x - a.x, b.z - a.z));
    m.applyInput('a', { ...emptyCommand(), yaw: yawTo(a, b), pitch, fire: true, ...c }, MOVE_DT);
    m.applyInput('a', { ...emptyCommand(), yaw: yawTo(a, b), pitch }, MOVE_DT);
  };
  return { m, a, b, hurts, deaths, shoot };
}

describe('撃たれた方向と倒された理由', () => {
  it.each([
    ['正面', 0, -6, 0],
    ['右', 4, 0, 90],
    ['後ろ', 0, 4, 180],
    ['左', -4, 0, -90],
  ])('%s から撃たれると、15度以内でその方向が本人だけに届く', (_n, dx, dz, want) => {
    const { a, b, hurts, shoot } = setup();
    Object.assign(b, { x: 0, y: 0, z: 0 });
    Object.assign(a, { x: dx, y: 0, z: dz });
    for (let i = 0; i < 60 && !hurts.length; i++) shoot();
    expect(hurts.length).toBeGreaterThan(0);
    expect(hurts.every(([sid]) => sid === 'b')).toBe(true);
    // b は北(yaw 0)を向いている
    const got = screenAngle(0, hurts[0]![1].dir);
    const err = screenAngle((want * Math.PI) / 180, got);
    expect(Math.abs((err * 180) / Math.PI)).toBeLessThan(15);
  });

  it('倒されると、名前・武器・距離・残り体力・頭か胴か・位置が本人だけに届く', () => {
    const { a, b, deaths, shoot } = setup();
    Object.assign(b, { x: 0, y: 0, z: 0 });
    Object.assign(a, { x: 0, y: 0, z: -6 });
    a.hp = 37;
    for (let i = 0; i < 200 && b.alive; i++) shoot({}, 1.64);
    expect(deaths).toEqual([
      ['b', { name: 'A', w: weaponIndex('classic'), head: true, dist: 6, hp: 37, x: 0, z: -6 }],
    ]);
  });

  it('ナイフで倒されたときも届く', () => {
    const { m, a, b, deaths, shoot } = setup();
    Object.assign(b, { x: 0, y: 0, z: 0 });
    Object.assign(a, { x: 0, y: 0, z: -1.2 });
    m.applyInput('a', { ...emptyCommand(), slot: 3 }, MOVE_DT);
    for (let i = 0; i < 200 && b.alive; i++) shoot();
    expect(deaths[0]![1]).toMatchObject({ w: KNIFE_INDEX, head: false, dist: 1.2 });
  });
});

describe('MatchRoom:撃たれた情報の届け先', () => {
  let colyseus: ColyseusTestServer;
  beforeAll(async () => {
    colyseus = await boot(createServer());
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  it('撃った人にも、ほかの人にも届かない', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_NAME);
    const got: string[] = [];
    const join = async (name: string) => {
      const c = await colyseus.connectTo(room, { name });
      c.onMessage('hurt', () => got.push(`${name}:hurt`));
      c.onMessage('death', () => got.push(`${name}:death`));
      for (const t of ['shot', 'hit', 'kill', 'step', 'swing', 'nade', 'hello', 'tuning'])
        c.onMessage(t, () => {});
      return c;
    };
    // 入った順に別々のチームになる:A・C が攻撃側、B・D が防衛側
    const [a, b] = [await join('A'), await join('B')];
    await join('C');
    await join('D');
    a.send('debug:nobots');
    a.send('debug:skip');
    await room.waitForNextPatch();
    a.send('debug:teleport', { x: 0, z: 5 });
    b.send('debug:teleport', { x: 0, z: -5 });
    await room.waitForNextPatch();
    expect(room.state.round.phase).toBe('combat');
    const input = a.input({ mode: 'reliable' });
    for (let i = 0; i < SIM_RATE * 1.5; i++) {
      Object.assign(input.data, { fire: i % 2 === 0, yaw: 0, pitch: Math.atan2(0.725 - 1.62, 10) });
      input.send();
      await wait(1000 / SIM_RATE);
    }
    await wait(200);
    expect(room.state.players.get(b.sessionId)!.alive).toBe(false);
    expect(got.filter((g) => g === 'B:hurt').length).toBeGreaterThan(0);
    expect(got.filter((g) => g === 'B:death')).toHaveLength(1);
    expect(got.filter((g) => !g.startsWith('B:'))).toEqual([]);
  });
});
