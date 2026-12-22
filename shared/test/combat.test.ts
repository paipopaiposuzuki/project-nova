import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  WEAPONS,
  applyShotRecoil,
  createRecoil,
  damageFor,
  recoverRecoil,
  screenAngle,
  shotDirection,
  yawTo,
  spreadFor,
  spreadOffset,
  rayHitbox,
} from '../src/index.ts';

describe('shotDirection', () => {
  it.each([
    [0, 0, 0, 0],
    [0.7, 0.2, 0, 0],
    [-2.1, -0.9, 0.03, -0.02],
    [3, 1.4, -0.05, 0.08],
  ])('three.js のカメラ(YXZ)で回したのと同じ (yaw=%f pitch=%f)', (yaw, pitch, ox, oy) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    const ref = new THREE.Vector3(ox, oy, -1).normalize().applyQuaternion(q);
    const d = shotDirection(yaw, pitch, ox, oy);
    expect(d.x).toBeCloseTo(ref.x, 10);
    expect(d.y).toBeCloseTo(ref.y, 10);
    expect(d.z).toBeCloseTo(ref.z, 10);
  });
});

describe('spreadFor', () => {
  const still = { speed: 0, ground: true, crouch: 0, scoped: false, spray: 0 };
  it('止まって撃つと武器のぶれだけ', () => {
    expect(spreadFor(WEAPONS.rifle, still)).toBeCloseTo(0.0025);
  });
  it('走ると大きくぶれる', () => {
    expect(spreadFor(WEAPONS.rifle, { ...still, speed: 6.75 })).toBeCloseTo(0.0625);
  });
  it('空中は +0.1、しゃがむと 0.8 倍', () => {
    expect(spreadFor(WEAPONS.rifle, { ...still, ground: false })).toBeCloseTo(0.1025);
    expect(spreadFor(WEAPONS.rifle, { ...still, crouch: 1 })).toBeCloseTo(0.002);
  });
  it('連射で広がる(10発まで)', () => {
    expect(spreadFor(WEAPONS.rifle, { ...still, spray: 20 })).toBeCloseTo(0.0025 + 10 * 0.0035);
  });
  it('スナイパーはスコープ中だけ正確', () => {
    expect(spreadFor(WEAPONS.sniper, still)).toBeCloseTo(0.09);
    expect(spreadFor(WEAPONS.sniper, { ...still, scoped: true })).toBe(0);
  });
  it('ずれはぶれの円の中に収まる', () => {
    let seed = 1;
    const rng = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 200; i++) {
      const o = spreadOffset(rng, 0.05);
      expect(Math.hypot(o.x, o.y)).toBeLessThanOrEqual(0.05 + 1e-12);
    }
  });
});

describe('damageFor', () => {
  it('頭と胴', () => {
    expect(damageFor(WEAPONS.rifle, 'head', 10)).toBe(80);
    expect(damageFor(WEAPONS.rifle, 'body', 10)).toBe(26);
  });
  it('ショットガンは9mを超えると0.6倍', () => {
    expect(damageFor(WEAPONS.shotgun, 'body', 9)).toBe(15);
    expect(damageFor(WEAPONS.shotgun, 'body', 9.1)).toBe(9);
    expect(damageFor(WEAPONS.shotgun, 'head', 12)).toBe(13);
  });
  it('SMG は15mを超えると0.7倍', () => {
    expect(damageFor(WEAPONS.smg, 'body', 15)).toBe(20);
    expect(damageFor(WEAPONS.smg, 'body', 15.1)).toBe(14);
    expect(damageFor(WEAPONS.smg, 'head', 20)).toBe(29);
  });
  it('SMG とショットガン以外は距離で減らない', () => {
    expect(damageFor(WEAPONS.rifle, 'body', 50)).toBe(26);
    expect(damageFor(WEAPONS.sniper, 'body', 50)).toBe(120);
  });
});

describe('撃たれた方向', () => {
  it('正面・右・後ろ・左から撃たれると、上・右・下・左を指す', () => {
    const me = { x: 3, z: 4 };
    const deg = (x: number, z: number, yaw = 0) =>
      Math.round((screenAngle(yaw, yawTo(me, { x: 3 + x, z: 4 + z })) * 180) / Math.PI);
    // 北(-z)を向いている
    expect(deg(0, -10)).toBe(0);
    expect(deg(10, 0)).toBe(90);
    expect(Math.abs(deg(0, 10))).toBe(180);
    expect(deg(-10, 0)).toBe(-90);
    // 左(西)を向くと、北の相手は右に来る
    expect(deg(0, -10, Math.PI / 2)).toBe(90);
  });
  it('yawTo は、その向きに撃つと相手へ飛ぶ角度', () => {
    const d = shotDirection(yawTo({ x: 1, z: 2 }, { x: 4, z: -2 }), 0);
    expect(d.x).toBeCloseTo(0.6);
    expect(d.z).toBeCloseTo(-0.8);
  });
});

describe('recoil', () => {
  it('撃つと上に跳ね、やめると戻る', () => {
    const r = createRecoil();
    for (let i = 0; i < 5; i++) applyShotRecoil(r, WEAPONS.rifle, () => 0.5);
    expect(r.spray).toBe(5);
    expect(r.recP).toBeGreaterThan(0.07);
    expect(r.recY).toBe(0);
    const p = r.recP;
    recoverRecoil(r, 0.1);
    expect(r.recP).toBe(p);
    for (let i = 0; i < 60; i++) recoverRecoil(r, 1 / 60);
    expect(r.recP).toBeLessThan(p * 0.01 + 0.01);
    expect(r.spray).toBe(0);
  });
});

describe('rayHitbox', () => {
  const feet = { x: 0, y: 0, z: 0 };
  it('頭の高さは head', () => {
    expect(rayHitbox({ x: 0, y: 1.64, z: 10 }, { x: 0, y: 0, z: -1 }, feet, 100)?.part).toBe('head');
  });
  it('胴の高さは body', () => {
    const h = rayHitbox({ x: 0, y: 1, z: 10 }, { x: 0, y: 0, z: -1 }, feet, 100);
    expect(h?.part).toBe('body');
    expect(h?.t).toBeCloseTo(9.68);
  });
  it('横を通ると外れる', () => {
    expect(rayHitbox({ x: 0.5, y: 1, z: 10 }, { x: 0, y: 0, z: -1 }, feet, 100)).toBeNull();
  });
  it('しゃがむと頭が0.5m下がる', () => {
    expect(rayHitbox({ x: 0, y: 1.64, z: 10 }, { x: 0, y: 0, z: -1 }, feet, 100, 1)).toBeNull();
    expect(rayHitbox({ x: 0, y: 1.14, z: 10 }, { x: 0, y: 0, z: -1 }, feet, 100, 1)?.part).toBe('head');
  });
});
