import { describe, expect, it } from 'vitest';
import { WEAPONS, WEAPON_IDS, applyDamage, type WeaponId } from '../src/index.ts';

// 設計書の武器表と同じ値であることを確かめる
const TABLE = {
  classic: { slot: 2, price: 0, head: 50, body: 20, rate: 6.5, mag: 12 },
  sheriff: { slot: 2, price: 400, head: 85, body: 34, rate: 2.5, mag: 7 },
  smg: { slot: 1, price: 1200, head: 42, body: 20, rate: 13, mag: 25 },
  shotgun: { slot: 1, price: 1100, head: 22, body: 15, rate: 1.1, mag: 6 },
  rifle: { slot: 1, price: 2900, head: 80, body: 26, rate: 8, mag: 25 },
  sniper: { slot: 1, price: 4700, head: 255, body: 120, rate: 0.75, mag: 5 },
} as const;

describe('weapons', () => {
  it('6種類そろっている', () => {
    expect(WEAPON_IDS.sort()).toEqual(Object.keys(TABLE).sort());
  });

  it.each(Object.entries(TABLE))('%s が設計書の表と一致する', (id, row) => {
    const w = WEAPONS[id as keyof typeof TABLE];
    expect(w.id).toBe(id);
    expect({ slot: w.slot, price: w.price, head: w.head, body: w.body, rate: w.rate, mag: w.mag }).toEqual(
      row,
    );
  });

  // [胴・アーマーなし, 胴・フルアーマー, 頭・アーマーなし, 頭・フルアーマー]
  const SHOTS: Record<WeaponId, number[]> = {
    classic: [5, 8, 2, 3],
    sheriff: [3, 5, 2, 2],
    smg: [5, 8, 3, 4],
    shotgun: [1, 2, 1, 1],
    rifle: [4, 6, 2, 2],
    sniper: [1, 2, 1, 1],
  };
  it.each(Object.entries(SHOTS))('%s の倒すまでの発数が設計書の表と一致する', (id, want) => {
    const w = WEAPONS[id as WeaponId];
    const shots = (dmg: number, armor: number) => {
      let s = { hp: 100, armor };
      let n = 0;
      for (; s.hp > 0; n++) s = applyDamage(s.hp, s.armor, dmg * (w.pellets ?? 1));
      return n;
    };
    expect([shots(w.body, 0), shots(w.body, 50), shots(w.head, 0), shots(w.head, 50)]).toEqual(want);
  });

  it('ショットガンは8粒、9m超で減衰', () => {
    expect(WEAPONS.shotgun.pellets).toBe(8);
    expect(WEAPONS.shotgun).toMatchObject({ falloff: 9, falloffMult: 0.6 });
  });
  it('SMG は15m超で0.7倍。ほかの武器は減衰しない', () => {
    expect(WEAPONS.smg).toMatchObject({ falloff: 15, falloffMult: 0.7 });
    expect(WEAPON_IDS.filter((id) => WEAPONS[id].falloff).sort()).toEqual(['shotgun', 'smg']);
  });

  it('スナイパーの持ち替えは0.8秒', () => {
    expect(WEAPONS.sniper.swap).toBe(0.8);
  });
});
