/** 試合の記録から、勝率などを誤差(95%)つきで計算する */
import { MATCH, group0Attacks, matchWinner, type Side } from '@nova/shared';
import type { GameRecord, RoundRecord } from './game.ts';

export interface Rate {
  value: number;
  /** 95%の誤差(±) */
  err: number;
  /** 分母(ラウンド数や試合数) */
  n: number;
}

/**
 * 割合と誤差。同じ試合のラウンドは互いに似るので、試合ごとにまとめて誤差を出す。
 * pairs は試合ごとの [当てはまった数, 全体の数]
 */
export function rateOf(pairs: readonly (readonly [number, number])[]): Rate {
  const n = pairs.reduce((a, [, c]) => a + c, 0);
  if (!n) return { value: NaN, err: NaN, n };
  const value = pairs.reduce((a, [w]) => a + w, 0) / n;
  const used = pairs.filter(([, c]) => c > 0).length;
  const sum = pairs.reduce((a, [w, c]) => a + (w - value * c) ** 2, 0);
  const fix = used > 1 ? used / (used - 1) : 1;
  return { value, err: (1.96 * Math.sqrt(sum * fix)) / n, n };
}

/** 条件に合うラウンドの割合。of に入らないラウンドは数えない */
export const roundRate = (
  games: readonly GameRecord[],
  hit: (r: RoundRecord, g: GameRecord) => boolean,
  of: (r: RoundRecord, g: GameRecord) => boolean = () => true,
): Rate =>
  rateOf(
    games.map((g) => {
      const all = g.rounds.filter((r) => of(r, g));
      return [all.filter((r) => hit(r, g)).length, all.length] as const;
    }),
  );

export const gameRate = (games: readonly GameRecord[], hit: (g: GameRecord) => boolean): Rate =>
  rateOf(games.map((g) => [hit(g) ? 1 : 0, 1] as const));

/** 2つの割合の差(互いに別のラウンドから出したもの) */
export const diff = (a: Rate, b: Rate): Rate => ({
  value: a.value - b.value,
  err: Math.hypot(a.err, b.err),
  n: a.n + b.n,
});

/**
 * ラウンドどうしが無関係で、攻撃側がいつも確率 p で勝つとしたときの値:
 * 1ラウンド目の勝者が試合に勝つ率と、5-0 で終わる率
 */
export function independent(p: number): { firstWinner: number; shutout: number } {
  let firstWinner = 0;
  let shutout = 0;
  const go = (num: number, s: readonly [number, number], first: number, prob: number) => {
    const w = matchWinner(s);
    if (w !== null) {
      if (w === first) firstWinner += prob;
      if (Math.min(...s) === 0) shutout += prob;
      return;
    }
    const p0 = group0Attacks(num) ? p : 1 - p;
    go(num + 1, [s[0] + 1, s[1]], num === 1 ? 0 : first, prob * p0);
    go(num + 1, [s[0], s[1] + 1], num === 1 ? 1 : first, prob * (1 - p0));
  };
  go(1, [0, 0], -1, 1);
  return { firstWinner, shutout };
}

/** ピストル戦(前半と後半の最初)の結果が、lag ラウンド後の攻撃側の勝率をどれだけ動かすか */
export function pistolEffect(games: readonly GameRecord[], lag: number): Rate {
  const pistols = [1, MATCH.halfLength + 1];
  const pistolWonBy = (g: GameRecord, r: RoundRecord): Side | null => {
    const num = r.num - lag;
    // 同じ半分の中だけを比べる(後半の最初に所持金が戻る)
    if (!pistols.includes(num) || (num === 1 && r.num > MATCH.halfLength)) return null;
    return g.rounds[num - 1]!.winner;
  };
  const after = (s: Side) =>
    roundRate(
      games,
      (r) => r.winner === 'attack',
      (r, g) => pistolWonBy(g, r) === s,
    );
  return diff(after('attack'), after('defense'));
}

export const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
}
