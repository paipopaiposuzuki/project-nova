import { afterEach, describe, expect, it } from 'vitest';
import {
  BOT_LEVELS,
  BOT_LEVEL_IDS,
  BOT_LEVEL_NAMES,
  applyTuning,
  resetTuning,
  toBotLevel,
} from '../src/index.ts';

afterEach(() => resetTuning());

describe('Bot の強さの設定', () => {
  it('強い段階ほど、反応が速く、照準のずれが小さく、振り向きが速い', () => {
    const [e, n, h] = [BOT_LEVELS.easy, BOT_LEVELS.normal, BOT_LEVELS.hard];
    for (const [weak, strong] of [
      [e, n],
      [n, h],
    ] as const) {
      expect(strong.reactMin + strong.reactRange).toBeLessThan(weak.reactMin + weak.reactRange);
      expect(strong.errYaw).toBeLessThan(weak.errYaw);
      expect(strong.errDecay).toBeGreaterThan(weak.errDecay);
      expect(strong.turnSpeed).toBeGreaterThan(weak.turnSpeed);
      expect(strong.fov).toBeGreaterThan(weak.fov);
    }
  });
  it('tuning.json で上書きでき、消すと元に戻る', () => {
    const before = BOT_LEVELS.hard.reactMin;
    expect(applyTuning({ bots: { hard: { reactMin: 0.5 }, nope: {} } }).ignored).toEqual(['bots.nope']);
    expect(BOT_LEVELS.hard.reactMin).toBe(0.5);
    applyTuning({});
    expect(BOT_LEVELS.hard.reactMin).toBe(before);
  });
  it('知らない段階は「ふつう」になる。どの段階にも名前がある', () => {
    expect(toBotLevel('hard')).toBe('hard');
    for (const v of ['x', undefined, null, 3, 'toString']) expect(toBotLevel(v)).toBe('normal');
    for (const id of BOT_LEVEL_IDS) expect(BOT_LEVEL_NAMES[id]).toBeTruthy();
  });
});
