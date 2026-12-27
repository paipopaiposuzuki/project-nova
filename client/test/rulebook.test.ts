import { afterEach, describe, expect, it } from 'vitest';
import { WEAPONS, applyTuning, resetTuning, tuningDefaults } from '@nova/shared';
import { ruleSections, shotsToKill } from '../src/rulebook.ts';

afterEach(() => resetTuning());
const text = () => JSON.stringify(ruleSections());

describe('ルール画面の中身', () => {
  it('勝ち方・流れ・前後半・お金・武器・操作がそろっている', () => {
    expect(ruleSections().map((s) => s.title)).toEqual([
      '勝ち方', 'ラウンドの流れ', '前半と後半', 'お金', '武器', 'アーマーと投げ物', '操作', 'Bot',
    ]); // prettier-ignore
  });
  it('tuning.json で変えた数値がそのまま出る', () => {
    applyTuning({
      round: { buy: 17, combat: 83, detonate: 37, plant: 3.5, defuse: 6.5, defuseKeep: 2.6 },
      match: { roundsToWin: 7, halfLength: 6 },
      economy: { startMoney: 811, winReward: 3111, killReward: 222, plantReward: 333, maxMoney: 9111 },
      weapons: { rifle: { price: 2777, head: 121, body: 31, rate: 8.5, mag: 27 } },
      shop: { fullArmor: { price: 1234, armor: 44 }, smoke: { price: 321 } },
      player: { maxHp: 140, armorAbsorb: 0.6 },
      utility: { smoke: { diameter: 7, duration: 13 }, flash: { fuse: 1.2, maxBlind: 2.3, smokeClear: 1.7 } },
      terminal: { hold: 2.7, opens: 19, show: 4.5 },
      knife: { head: 97, body: 47, range: 1.9 },
    });
    const t = text();
    for (const s of [
      '購入 17秒',
      '戦闘 83秒',
      '37秒で爆発',
      '設置は3.5秒',
      '解除は6.5秒',
      '2.6秒まで進めれば',
      '戦闘開始19秒後',
      'F を2.7秒',
      '地図に4.5秒',
      '1.7秒だけ晴れる',
      '7ラウンド取った',
      '6ラウンド終わると',
      '第13ラウンド',
      '811',
      '3,111',
      '+222',
      '+333',
      '9,111',
      '2,777',
      '121 / 31',
      '8.5',
      '27',
      '1,234',
      '耐久44',
      '321',
      '体力は140',
      '60%',
      '直径7m',
      '13秒',
      '1.2秒後',
      '2.3秒',
      '頭97 / 胴47',
      '1.9m',
    ])
      // prettier-ignore
      expect(t, s).toContain(s);
  });
  it('無効にした決まりは出さない', () => {
    applyTuning({
      round: { defuseKeep: 0 },
      utility: { flash: { smokeClear: 0 } },
      terminal: { hold: 0 },
    });
    expect(text()).not.toContain('端末');
    expect(text()).not.toContain('続けられる');
    expect(text()).not.toContain('晴れる');
  });
  it('減衰の距離と倍率、得意な距離も数値から出る', () => {
    expect(text()).toContain('SMGは15mを超えるとダメージが0.7倍');
    expect(text()).toContain('ショットガンは9mを超えるとダメージが0.6倍');
    expect(text()).toContain('中・遠');
    applyTuning({ weapons: { smg: { falloff: 12, falloffMult: 0.55 } } });
    expect(text()).toContain('SMGは12mを超えるとダメージが0.55倍');
  });
  it('連敗の報酬は上限まで並ぶ', () => {
    expect(text()).toContain('+1,900 → +2,400 → +2,900');
    applyTuning({ economy: { lossStreakBonus: 0 } });
    expect(text()).toContain('"+1,900"');
  });
  it('倒すまでの発数は、体力・ダメージ・アーマーから計算する', () => {
    expect(shotsToKill(WEAPONS.rifle, 0)).toBe(4);
    expect(shotsToKill(WEAPONS.rifle, 50)).toBe(6);
    expect(shotsToKill(WEAPONS.sniper, 50)).toBe(2);
    applyTuning({ player: { maxHp: 150 } });
    expect(shotsToKill(WEAPONS.rifle, 50)).toBe(8);
    expect(shotsToKill({ body: 0 }, 0)).toBe(Infinity);
    expect(tuningDefaults().player).toMatchObject({ maxHp: 100 });
  });
});
