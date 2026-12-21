/** 弾の当たり先を求める(壁・床・体)。サーバーは巻き戻した位置、クライアントは見えている位置で使う。 */
import { BULLET_BOXES } from './map.ts';
import { raycastBoxes } from './collision.ts';
import { rayHitbox } from './hitbox.ts';
import type { Vec3 } from './math.ts';
import type { HitPart } from './combat.ts';

export const SHOT_RANGE = 300;
/** 何にも当たらなかったときの弾道の長さ(試作と同じ) */
export const SHOT_MISS_LENGTH = 150;

export interface ShotTarget {
  id: string;
  /** 足元の位置 */
  feet: Vec3;
  /** しゃがみ具合 0〜1 */
  cr?: number;
}

export interface PelletResult {
  /** 弾の止まった距離 */
  t: number;
  /** 体に当たったとき */
  target: { id: string; part: HitPart } | null;
  /** 壁や床に当たったときの面の向き */
  normal: Vec3 | null;
}

/** range を指定すると、その距離までしか届かない(ナイフ) */
export function tracePellet(
  origin: Vec3,
  dir: Vec3,
  targets: readonly ShotTarget[],
  range = SHOT_RANGE,
): PelletResult {
  const wall = raycastBoxes(origin, dir, BULLET_BOXES, range);
  let best: PelletResult = wall
    ? { t: wall.t, target: null, normal: wall.normal }
    : { t: Math.min(SHOT_MISS_LENGTH, range), target: null, normal: null };
  const far = wall ? wall.t : range;
  for (const tg of targets) {
    const h = rayHitbox(origin, dir, tg.feet, best.target ? best.t : far, tg.cr ?? 0);
    if (h && (best.target === null ? h.t < far : h.t < best.t))
      best = { t: h.t, target: { id: tg.id, part: h.part }, normal: null };
  }
  return best;
}

/** 1回の射撃で各相手に与えたダメージの合計と、頭に当たったか */
export function sumDamage(
  results: readonly PelletResult[],
  damageOf: (part: HitPart, distance: number) => number,
): Map<string, { dmg: number; head: boolean }> {
  const out = new Map<string, { dmg: number; head: boolean }>();
  for (const r of results) {
    if (!r.target) continue;
    const e = out.get(r.target.id) ?? { dmg: 0, head: false };
    e.dmg += damageOf(r.target.part, r.t);
    if (r.target.part === 'head') e.head = true;
    out.set(r.target.id, e);
  }
  return out;
}
