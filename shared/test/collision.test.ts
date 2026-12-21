import { describe, expect, it } from 'vitest';
import { overlapsBox, rayAABB, rayCapsule, raycastBoxes, raySphere, type AABB } from '../src/index.ts';

const box: AABB = { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 2, z: 1 } };

describe('rayAABB', () => {
  it('正面から当たり、面の向きを返す', () => {
    const h = rayAABB({ x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, box);
    expect(h?.t).toBeCloseTo(4);
    expect(h?.normal).toEqual({ x: 0, y: 0, z: 1 });
  });
  it('横を通ると外れる', () => {
    expect(rayAABB({ x: 2, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, box)).toBeNull();
  });
  it('距離の上限より遠いと外れる', () => {
    expect(rayAABB({ x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, box, 3)).toBeNull();
  });
  it('上から当たると上向きの面', () => {
    const h = rayAABB({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, box);
    expect(h?.t).toBeCloseTo(3);
    expect(h?.normal).toEqual({ x: 0, y: 1, z: 0 });
  });
});

describe('raycastBoxes', () => {
  it('箱がなければ床に当たる', () => {
    const d = { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 };
    const h = raycastBoxes({ x: 0, y: 1, z: 0 }, d, [], 100);
    expect(h?.t).toBeCloseTo(Math.SQRT2);
    expect(h?.normal.y).toBe(1);
  });
  it('近いほうの箱を返す', () => {
    const far: AABB = { min: { x: -1, y: 0, z: -11 }, max: { x: 1, y: 2, z: -10 } };
    const h = raycastBoxes({ x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, [far, box], 100);
    expect(h?.t).toBeCloseTo(4);
  });
});

describe('raySphere / rayCapsule', () => {
  it('球の手前で当たる', () => {
    expect(raySphere({ x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 }, 1)).toBeCloseTo(4);
  });
  it('カプセルの円柱部分に横から当たる', () => {
    const t = rayCapsule({ x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, 0.3, 0.4);
    expect(t).toBeCloseTo(4.7);
  });
  it('カプセルの丸い上端に当たる', () => {
    const t = rayCapsule({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, { x: 0, y: 1, z: 0 }, 0.3, 0.4);
    expect(t).toBeCloseTo(5 - 1.7);
  });
  it('カプセルの上を通ると外れる', () => {
    expect(
      rayCapsule({ x: 0, y: 1.75, z: 5 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, 0.3, 0.4),
    ).toBeNull();
  });
});

describe('overlapsBox', () => {
  it('半径ぶん離れていれば重ならない', () => {
    expect(overlapsBox({ x: 1.36, y: 0, z: 0 }, 0.35, 1.8, box)).toBe(false);
    expect(overlapsBox({ x: 1.34, y: 0, z: 0 }, 0.35, 1.8, box)).toBe(true);
  });
});
