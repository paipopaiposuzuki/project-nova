/** 実力でのチーム分け(待合室の「おまかせで分ける」)。人だけを対象にし、Bot は数えない。 */

/** 1試合ぶんの成績 */
export interface MatchRecord {
  kills: number;
  deaths: number;
  /** 参加したラウンド数 */
  rounds: number;
}
/** 実力の計算に使う試合の数(新しいほうから) */
export const RATING_MATCHES = 3;

/** 実力:直近3試合の(倒した数 − 倒された数)÷ ラウンド数。記録がなければ0 */
export function rating(records: readonly MatchRecord[]): number {
  const last = records.slice(-RATING_MATCHES);
  const rounds = last.reduce((s, r) => s + r.rounds, 0);
  return rounds ? last.reduce((s, r) => s + r.kills - r.deaths, 0) / rounds : 0;
}

/**
 * 人数の差が1以内で、チームの平均の差がいちばん小さい分け方を選ぶ。返すのは各人のチーム(0 / 1)。
 * 全部の分け方を調べる(6人でも最大50通り)。同じ差の分け方がいくつかあれば、その中から rng で選ぶ。
 */
export function balanceTeams(ratings: readonly number[], teamSize: number, rng: () => number): (0 | 1)[] {
  const n = ratings.length;
  const mean = (g: number, mask: number) => {
    const r = ratings.filter((_, i) => ((mask >> i) & 1) === g);
    return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0;
  };
  let best: number[] = [];
  let bestDiff = Infinity;
  for (let mask = 0; mask < 1 << n; mask++) {
    let ones = 0;
    for (let i = 0; i < n; i++) ones += (mask >> i) & 1;
    if (Math.abs(n - ones * 2) > 1 || Math.max(ones, n - ones) > teamSize) continue;
    const diff = Math.abs(mean(0, mask) - mean(1, mask));
    if (diff < bestDiff - 1e-9) {
      best = [];
      bestDiff = diff;
    }
    if (diff <= bestDiff + 1e-9) best.push(mask);
  }
  const pick = best[Math.min(best.length - 1, Math.floor(rng() * best.length))] ?? 0;
  return ratings.map((_, i) => ((pick >> i) & 1) as 0 | 1);
}
