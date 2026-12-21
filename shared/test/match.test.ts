import { describe, expect, it } from 'vitest';
import {
  SHOP_ITEMS,
  addMoney,
  applyDamage,
  armorAfterBuy,
  isHalfStart,
  matchWinner,
  priceOf,
  roundReward,
  roundWinner,
  sideOf,
} from '../src/index.ts';

describe('攻守と試合の勝敗', () => {
  it('1〜4ラウンドはグループ0が攻撃、5ラウンド目から入れ替わる', () => {
    expect([1, 2, 3, 4].map((r) => sideOf(0, r))).toEqual(['attack', 'attack', 'attack', 'attack']);
    expect([5, 8, 9].map((r) => sideOf(0, r))).toEqual(['defense', 'defense', 'defense']);
    expect(sideOf(1, 1)).toBe('defense');
    expect(isHalfStart(5)).toBe(true);
    expect(isHalfStart(4)).toBe(false);
  });
  it('先に5ラウンド取った方の勝ち(4-4なら第9ラウンドで決まる)', () => {
    expect(matchWinner([4, 4])).toBeNull();
    expect(matchWinner([5, 4])).toBe(0);
    expect(matchWinner([2, 5])).toBe(1);
  });
});

describe('roundWinner', () => {
  const base = {
    attackersAlive: 3,
    defendersAlive: 3,
    planted: false,
    exploded: false,
    defused: false,
    timeUp: false,
  };
  it('まだ決まらない', () => expect(roundWinner(base)).toBeNull());
  it('防衛側の全滅で攻撃側の勝ち', () =>
    expect(roundWinner({ ...base, defendersAlive: 0 })).toEqual({ winner: 'attack', reason: 'eliminated' }));
  it('設置前に攻撃側が全滅すると防衛側の勝ち', () =>
    expect(roundWinner({ ...base, attackersAlive: 0 })).toEqual({ winner: 'defense', reason: 'eliminated' }));
  it('設置後は攻撃側が全滅しても続く', () =>
    expect(roundWinner({ ...base, attackersAlive: 0, planted: true })).toBeNull());
  it('時間切れは防衛側の勝ち、ただし設置後は爆発か解除まで続く', () => {
    expect(roundWinner({ ...base, timeUp: true })).toEqual({ winner: 'defense', reason: 'timeout' });
    expect(roundWinner({ ...base, timeUp: true, planted: true })).toBeNull();
  });
  it('爆発は攻撃側、解除は防衛側の勝ち', () => {
    expect(roundWinner({ ...base, planted: true, exploded: true })?.winner).toBe('attack');
    expect(roundWinner({ ...base, planted: true, defused: true, attackersAlive: 0 })?.winner).toBe('defense');
  });
});

describe('経済', () => {
  it('勝ち3000、負けは1900から連敗ごとに+500、上限2900', () => {
    expect(roundReward(true, 0)).toBe(3000);
    expect([1, 2, 3, 4].map((n) => roundReward(false, n))).toEqual([1900, 2400, 2900, 2900]);
  });
  it('所持金は0〜9000', () => {
    expect(addMoney(8900, 300)).toBe(9000);
    expect(addMoney(100, -400)).toBe(0);
  });
  it('売っているもの:6武器・アーマー2種・投げ物2種', () => {
    expect(SHOP_ITEMS).toHaveLength(10);
    expect(SHOP_ITEMS).toContain('smoke');
    expect(SHOP_ITEMS).toContain('flash');
    expect(priceOf('smoke')).toBe(300);
    expect(priceOf('flash')).toBe(200);
  });
  it('値段', () => {
    expect(priceOf('rifle')).toBe(2900);
    expect(priceOf('classic')).toBe(0);
    expect(priceOf('lightArmor')).toBe(400);
    expect(priceOf('fullArmor')).toBe(1000);
  });
  it('アーマーは今より多くなるときだけ買える', () => {
    expect(armorAfterBuy('lightArmor', 0)).toBe(25);
    expect(armorAfterBuy('lightArmor', 25)).toBeNull();
    expect(armorAfterBuy('fullArmor', 25)).toBe(50);
    expect(armorAfterBuy('fullArmor', 50)).toBeNull();
  });
});

describe('applyDamage(アーマーが半分を引き受ける)', () => {
  it('アーマーなし', () => expect(applyDamage(100, 0, 39)).toEqual({ hp: 61, armor: 0 }));
  it('フルアーマーならライフルの胴3発(117)に耐える', () => {
    let s = { hp: 100, armor: 50 };
    for (let i = 0; i < 3; i++) s = applyDamage(s.hp, s.armor, 39);
    expect(s.hp).toBeGreaterThan(0);
    expect(s).toEqual({ hp: 33, armor: 0 });
  });
  it('アーマーが足りない分は体力で受ける', () =>
    expect(applyDamage(100, 10, 60)).toEqual({ hp: 50, armor: 0 }));
});
