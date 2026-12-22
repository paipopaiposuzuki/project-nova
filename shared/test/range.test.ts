import { afterEach, describe, expect, it } from 'vitest';
import {
  HITBOX,
  MOVE_DT,
  WEAPONS,
  applyDamage,
  applyTuning,
  createMoveState,
  damageFor,
  emptyCommand,
  goodRanges,
  initWeapons,
  rayHitbox,
  resetTuning,
  stepPlayer,
  type PlayerSimState,
  type WeaponId,
} from '../src/index.ts';

afterEach(() => resetTuning());

/** 止まって胴を狙い、反動を打ち消して撃ち続け、倒すまでの秒数(1発目を0秒とする) */
function killTime(weapon: WeaponId, dist: number, armor: number, seed: number): number {
  const s = { ...createMoveState(0, 0, 26) } as PlayerSimState;
  initWeapons(s, weapon, 'classic');
  s.shots = 0;
  const pitch = Math.atan2(HITBOX.body.y - 1.62, dist);
  let hp = 100;
  let first = -1;
  for (let n = 0; n < 60 * 30; n++) {
    // 弾切れのあとは、引き金を離して撃ち直す
    const fire = s.reloading <= 0;
    const c = { ...emptyCommand(), fire, pitch: pitch - s.recP, yaw: -s.recY };
    const { shot } = stepPlayer(s, c, MOVE_DT, seed);
    if (!shot) continue;
    if (first < 0) first = n;
    for (const d of shot.dirs) {
      const h = rayHitbox(shot.origin, d, { x: 0, y: 0, z: 26 - dist }, 100);
      if (h) ({ hp, armor } = applyDamage(hp, armor, damageFor(WEAPONS[weapon], h.part, h.t)));
    }
    if (hp <= 0) return (n - first) * MOVE_DT;
  }
  return Infinity;
}
const RUNS = 3000;
const mean = (w: WeaponId, dist: number, armor: number) => {
  let sum = 0;
  for (let i = 0; i < RUNS; i++) sum += killTime(w, dist, armor, (i * 2654435761 + 1) >>> 0);
  return sum / RUNS;
};

describe('SMG とライフルの得意な距離(各3,000回の平均)', () => {
  for (const armor of [0, 50]) {
    it.each([5, 10, 15])(`%dm・アーマー${armor}:SMG のほうが速く倒せる`, (d) => {
      expect(mean('smg', d, armor)).toBeLessThan(mean('rifle', d, armor));
    });
    it.each([20, 30])(`%dm・アーマー${armor}:ライフルのほうが速く倒せる`, (d) => {
      expect(mean('rifle', d, armor)).toBeLessThan(mean('smg', d, armor));
    });
  }
});

describe('得意な距離の表示', () => {
  it('武器ごとの近・中・遠', () => {
    expect(Object.fromEntries(goodRanges())).toEqual({
      classic: ['near', 'mid', 'far'],
      sheriff: ['near', 'mid', 'far'],
      smg: ['near'],
      shotgun: ['near'],
      rifle: ['mid', 'far'],
      sniper: ['far'],
    });
  });
  it('tuning.json で数値を変えると、表示も変わる', () => {
    const r = applyTuning({ weapons: { smg: { falloff: 100, falloffMult: 1, spread: 0.001, bloom: 0 } } });
    expect(r.ignored).toEqual([]);
    expect(goodRanges().get('smg')).toEqual(['near', 'mid', 'far']);
    resetTuning();
    expect(goodRanges().get('smg')).toEqual(['near']);
  });
});
