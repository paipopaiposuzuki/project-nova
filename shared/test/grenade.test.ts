import { describe, expect, it } from 'vitest';
import {
  MOVE_DT,
  createGrenade,
  flashBlindness,
  segmentThroughSmoke,
  shouldDetonate,
  stepGrenade,
} from '../src/index.ts';

const fly = (g: ReturnType<typeof createGrenade>, sec: number) => {
  let bounces = 0;
  for (let i = 0; i < sec / MOVE_DT; i++) if (stepGrenade(g, MOVE_DT)) bounces++;
  return bounces;
};

describe('投げ物の動き', () => {
  it('前へ投げると放物線で落ち、床で跳ねて止まる', () => {
    const g = createGrenade('smoke', { x: 0, y: 1.5, z: 26 }, { x: 0, y: 4, z: -12 });
    const b = fly(g, 4);
    expect(b).toBeGreaterThan(0);
    expect(g.rest).toBe(true);
    expect(g.y).toBeCloseTo(0.08, 2);
    expect(g.z).toBeLessThan(18);
  });
  it('壁に当たると跳ね返り、壁の向こうへは抜けない', () => {
    // 東の内壁(x=6〜14, z=-2〜20)へ向かって投げる
    const g = createGrenade('flash', { x: 0, y: 1.5, z: 10 }, { x: 20, y: 1, z: 0 });
    fly(g, 1);
    expect(g.x).toBeLessThan(6);
  });
  it('フラッシュは1秒、スモークは止まるか2秒で炸裂', () => {
    const f = createGrenade('flash', { x: 0, y: 5, z: 0 }, { x: 0, y: 0, z: 0 });
    fly(f, 0.9);
    expect(shouldDetonate(f)).toBe(false);
    fly(f, 0.15);
    expect(shouldDetonate(f)).toBe(true);
    const s = createGrenade('smoke', { x: 0, y: 30, z: 0 }, { x: 0, y: 0, z: 0 });
    fly(s, 1.9);
    expect(shouldDetonate(s)).toBe(false);
    fly(s, 0.2);
    expect(shouldDetonate(s)).toBe(true);
  });
});

describe('フラッシュ', () => {
  // 中央の通路の、壁と壁の間の開けた所
  const eye = { x: 0, y: 1.6, z: 6 };
  it('正面で炸裂すると2秒、真後ろなら0', () => {
    expect(flashBlindness(eye, { x: 0, y: 0, z: -1 }, { x: 0, y: 1.6, z: 1 })).toBeCloseTo(2);
    expect(flashBlindness(eye, { x: 0, y: 0, z: 1 }, { x: 0, y: 1.6, z: 1 })).toBe(0);
  });
  it('横を向いていると短い', () => {
    const t = flashBlindness(eye, { x: 1, y: 0, z: 0 }, { x: 0, y: 1.6, z: 1 });
    expect(t).toBeGreaterThan(0.2);
    expect(t).toBeLessThan(1);
  });
  it('壁の向こうなら効かない', () => {
    // 東の内壁(x=6〜14)をはさむ
    expect(flashBlindness({ x: 4, y: 1.6, z: 10 }, { x: 1, y: 0, z: 0 }, { x: 16, y: 1.6, z: 10 })).toBe(0);
  });
  it('遠いと弱まる', () => {
    // 南の端を東西に25m
    const t = flashBlindness({ x: -20, y: 1.6, z: 28 }, { x: 1, y: 0, z: 0 }, { x: 5, y: 1.6, z: 28 });
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(2);
  });
});

describe('スモーク', () => {
  it('中を通る線は見えない', () => {
    const c = { x: 0, y: 1, z: 0 };
    expect(segmentThroughSmoke({ x: 0, y: 1.6, z: 10 }, { x: 0, y: 1.6, z: -10 }, c)).toBe(true);
    expect(segmentThroughSmoke({ x: 5, y: 1.6, z: 10 }, { x: 5, y: 1.6, z: -10 }, c)).toBe(false);
  });
});
