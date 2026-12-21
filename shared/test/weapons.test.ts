import { describe, expect, it } from 'vitest';
import { WEAPONS, WEAPON_IDS } from '../src/index.ts';

// 設計書の武器表と同じ値であることを確かめる
const TABLE = {
  classic: { slot: 2, price: 0, head: 75, body: 26, rate: 6.5, mag: 12 },
  sheriff: { slot: 2, price: 400, head: 140, body: 45, rate: 2.5, mag: 7 },
  smg: { slot: 1, price: 1200, head: 70, body: 27, rate: 13, mag: 25 },
  shotgun: { slot: 1, price: 1100, head: 33, body: 22, rate: 1.1, mag: 6 },
  rifle: { slot: 1, price: 2900, head: 156, body: 39, rate: 9.75, mag: 25 },
  sniper: { slot: 1, price: 4700, head: 255, body: 150, rate: 0.75, mag: 5 },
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

  it('ショットガンは8粒、9m超で減衰', () => {
    expect(WEAPONS.shotgun.pellets).toBe(8);
    expect(WEAPONS.shotgun.falloff).toBe(9);
  });

  it('スナイパーの持ち替えは0.8秒', () => {
    expect(WEAPONS.sniper.swap).toBe(0.8);
  });
});
