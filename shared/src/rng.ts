/** 種つきの乱数。サーバーとクライアントが同じ弾道を計算するために使う。 */
import type { Rng } from './math.ts';

/** mulberry32:32bit の種から [0,1) の乱数列を作る */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** プレイヤーの種と何発目かから、その1発専用の乱数列を作る */
export const shotRng = (seed: number, shot: number): Rng =>
  mulberry32((seed ^ Math.imul(shot + 1, 0x9e3779b1)) >>> 0);
