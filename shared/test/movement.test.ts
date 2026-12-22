import { describe, expect, it } from 'vitest';
import {
  MOVE_DT,
  SOLIDS,
  SPEED,
  createMoveState,
  horizontalSpeed,
  stepMove,
  type AABB,
  type MoveInput,
} from '../src/index.ts';

const idle: MoveInput = { forward: 0, strafe: 0, jump: false, crouch: false, walk: false, yaw: 0 };
const run = (
  s: ReturnType<typeof createMoveState>,
  inp: Partial<MoveInput>,
  sec: number,
  solids: readonly AABB[] = [],
) => {
  let landed = false;
  for (let i = 0; i < Math.round(sec / MOVE_DT); i++)
    landed = stepMove(s, { ...idle, ...inp }, MOVE_DT, solids).landed || landed;
  return landed;
};

describe('stepMove', () => {
  it('前へ走ると -z へ進み、最高速 6.75m/s に近づく', () => {
    const s = createMoveState();
    run(s, { forward: 1 }, 1);
    expect(s.z).toBeLessThan(-5);
    expect(Math.abs(s.x)).toBeLessThan(1e-9);
    expect(horizontalSpeed(s)).toBeCloseTo(SPEED.run, 2);
  });
  it('向き(yaw)に合わせて進む:yaw=+90°で前へ進むと -x', () => {
    const s = createMoveState();
    run(s, { forward: 1, yaw: Math.PI / 2 }, 0.5);
    expect(s.x).toBeLessThan(-2);
    expect(Math.abs(s.z)).toBeLessThan(1e-9);
  });
  it('斜め移動でも速さは同じ', () => {
    const s = createMoveState();
    run(s, { forward: 1, strafe: 1 }, 1);
    expect(horizontalSpeed(s)).toBeCloseTo(SPEED.run, 2);
  });
  it('歩き・しゃがみは遅い', () => {
    const w = createMoveState();
    run(w, { forward: 1, walk: true }, 1);
    expect(horizontalSpeed(w)).toBeCloseTo(SPEED.walk, 2);
    const c = createMoveState();
    run(c, { forward: 1, crouch: true }, 1);
    expect(horizontalSpeed(c)).toBeCloseTo(SPEED.crouch, 2);
    expect(c.cr).toBe(1);
  });
  it('壁で止まる', () => {
    const wall: AABB = { min: { x: -5, y: 0, z: -3 }, max: { x: 5, y: 4, z: -2 } };
    const s = createMoveState();
    run(s, { forward: 1 }, 2, [wall]);
    expect(s.z).toBeCloseTo(-2 + 0.35 + 0.001, 5);
    expect(s.vz).toBe(0);
  });
  it('ジャンプして着地する(高さは約1.2m)', () => {
    const s = createMoveState();
    let top = 0;
    stepMove(s, { ...idle, jump: true }, MOVE_DT, []);
    for (let i = 0; i < 120; i++) {
      stepMove(s, idle, MOVE_DT, []);
      top = Math.max(top, s.y);
    }
    expect(top).toBeGreaterThan(1.1);
    expect(top).toBeLessThan(1.3);
    expect(s.ground).toBe(true);
    expect(s.y).toBe(0);
  });
  it('高い所から落ちると強い着地になる', () => {
    const s = createMoveState(0, 3, 0);
    s.ground = false;
    expect(run(s, {}, 1)).toBe(true);
  });
  it('コンテナの上に乗れる', () => {
    const crate: AABB = { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 1, z: 1 } };
    const s = createMoveState(0, 1.5, 0);
    s.ground = false;
    run(s, {}, 1, [crate]);
    expect(s.y).toBe(1);
    expect(s.ground).toBe(true);
  });
  it('攻撃側の出現位置からまっすぐ走ると、通路の梁をくぐり、中央の壁のすきまを抜けられる', () => {
    const s = createMoveState(3.7, 0, 26);
    run(s, { forward: 1 }, 3, SOLIDS);
    expect(s.z).toBeLessThan(10);
  });
});
