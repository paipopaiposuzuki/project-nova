import { describe, expect, it } from 'vitest';
import { playGame } from '../sim/game.ts';
import { independent, rateOf } from '../sim/stats.ts';

describe('測定用のスクリプト', () => {
  it('同じ種なら同じ試合になり、Math.random は元に戻る', () => {
    const before = Math.random;
    const a = playGame({ seed: 5, level: 'hard' });
    expect(playGame({ seed: 5, level: 'hard' })).toEqual(a);
    expect(Math.random).toBe(before);
    expect(Math.max(...a.score)).toBe(5);
    expect(a.rounds).toHaveLength(a.score[0] + a.score[1]);
    expect(a.rounds.filter((r) => r.group === a.winner)).toHaveLength(5);
  });
  it('ラウンドどうしが無関係なときの値', () => {
    // 五分五分なら、残り8ラウンドで先に4つ取る確率:163/256
    expect(independent(0.5).firstWinner).toBeCloseTo(163 / 256);
    expect(independent(0.5).shutout).toBeCloseTo(2 / 32);
    // 攻撃側がいつも勝つなら 4-4 から第9ラウンド。勝つのは後半に攻めるグループ1
    expect(independent(1)).toEqual({ firstWinner: 0, shutout: 0 });
  });
  it('誤差は試合ごとにまとめて出す', () => {
    // 1試合1ラウンドなら、ふつうの割合の誤差とほぼ同じ
    const r = rateOf(Array.from({ length: 400 }, (_, i) => [i % 2, 1] as const));
    expect(r.value).toBe(0.5);
    expect(r.err).toBeCloseTo(1.96 * Math.sqrt(0.25 / 400), 3);
    // 同じ試合の中で結果がそろっていると、誤差は大きくなる
    const c = rateOf(Array.from({ length: 40 }, (_, i) => [i % 2 ? 10 : 0, 10] as const));
    expect(c.err).toBeGreaterThan(r.err * 2);
  });
});
