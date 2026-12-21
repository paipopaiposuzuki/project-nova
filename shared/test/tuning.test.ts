import { afterEach, describe, expect, it } from 'vitest';
import {
  ECONOMY,
  KNIFE,
  ROUND_TIME,
  SPEED,
  WEAPONS,
  applyTuning,
  resetTuning,
  roundReward,
  spreadFor,
} from '../src/index.ts';

afterEach(() => resetTuning());

describe('tuning.json', () => {
  it('数値を上書きでき、計算に効く', () => {
    const r = applyTuning({
      weapons: { rifle: { body: 40, spread: 0.01 } },
      economy: { winReward: 3300 },
      round: { buy: 15 },
    });
    expect(r.ignored).toEqual([]);
    expect(WEAPONS.rifle.body).toBe(40);
    expect(roundReward(true, 0)).toBe(3300);
    expect(ROUND_TIME.buy).toBe(15);
    expect(
      spreadFor(WEAPONS.rifle, { speed: 0, ground: true, crouch: 0, scoped: false, spray: 0 }),
    ).toBeCloseTo(0.01);
  });
  it('ファイルから消した項目は初期値に戻る', () => {
    applyTuning({ knife: { body: 70 } });
    expect(KNIFE.body).toBe(70);
    applyTuning({});
    expect(KNIFE.body).toBe(50);
  });
  it('知らない項目・数値でない値・負の値・変えてはいけない項目は無視する', () => {
    const r = applyTuning({
      foo: 1,
      weapons: { rifle: { body: 'x', slot: 2, head: -1, nope: 3 } },
      speed: { run: 7 },
      $comment: 'メモ',
    });
    expect(r.applied).toEqual(['speed.run=7']);
    expect(r.ignored.sort()).toEqual(
      ['foo', 'weapons.rifle.body', 'weapons.rifle.head', 'weapons.rifle.nope', 'weapons.rifle.slot'].sort(),
    );
    expect(WEAPONS.rifle.slot).toBe(1);
    expect(SPEED.run).toBe(7);
    expect(ECONOMY.winReward).toBe(3000);
  });
});
