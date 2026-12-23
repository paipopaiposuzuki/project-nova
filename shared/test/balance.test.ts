import { describe, expect, it } from 'vitest';
import { balanceTeams, mulberry32, rating } from '../src/index.ts';

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const gap = (r: number[], g: number[]) =>
  Math.abs(mean(r.filter((_, i) => g[i] === 0)) - mean(r.filter((_, i) => g[i] === 1)));

/** 別の作り方(1人ずつ割り当てる再帰)で、すべての分け方を並べる */
function all(n: number, size: number, acc: number[] = []): number[][] {
  if (acc.length === n) {
    const a = acc.filter((g) => g === 0).length;
    return Math.abs(n - 2 * a) <= 1 && a <= size && n - a <= size ? [acc] : [];
  }
  return [...all(n, size, [...acc, 0]), ...all(n, size, [...acc, 1])];
}

describe('実力', () => {
  it('直近3試合の(倒した数 − 倒された数)÷ ラウンド数。記録がなければ0', () => {
    expect(rating([])).toBe(0);
    expect(rating([{ kills: 9, deaths: 3, rounds: 6 }])).toBe(1);
    const old = { kills: 99, deaths: 0, rounds: 9 };
    const recent = [
      { kills: 5, deaths: 7, rounds: 8 },
      { kills: 8, deaths: 4, rounds: 7 },
      { kills: 3, deaths: 6, rounds: 5 },
    ];
    expect(rating([old, ...recent])).toBeCloseTo((16 - 17) / 20);
  });
});

describe('おまかせで分ける', () => {
  it.each([2, 3, 4, 5, 6])('%d人:全部の分け方を調べた最適と一致し、人数差は1以内', (n) => {
    const rng = mulberry32(n);
    for (let k = 0; k < 200; k++) {
      const r = Array.from({ length: n }, () => Math.round((rng() * 4 - 2) * 100) / 100);
      const g = balanceTeams(r, 3, rng);
      const ones = g.filter((x) => x === 1).length;
      expect(Math.abs(n - 2 * ones)).toBeLessThanOrEqual(1);
      expect(gap(r, g)).toBeCloseTo(Math.min(...all(n, 3).map((o) => gap(r, o))), 9);
    }
  });
  it('2対2の部屋では、1チーム2人まで', () => {
    const g = balanceTeams([2, 1, 0, -1], 2, () => 0);
    expect(g.filter((x) => x === 1)).toHaveLength(2);
    expect(gap([2, 1, 0, -1], g)).toBe(0);
  });
  it('記録のない人どうしなら、押すたびに分け方が変わりうる', () => {
    const seen = new Set<string>();
    const rng = mulberry32(3);
    for (let i = 0; i < 50; i++) seen.add(balanceTeams([0, 0, 0, 0], 3, rng).join(''));
    expect(seen.size).toBeGreaterThan(3);
  });
});
