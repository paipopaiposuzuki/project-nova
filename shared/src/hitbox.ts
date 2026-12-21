/** 体の当たり形状(試作の訓練ドローンと同じ)。足元の位置からの相対値。 */
import { rayCapsule, raySphere } from './collision.ts';
import type { Vec3 } from './math.ts';
import type { HitPart } from './combat.ts';

export const HITBOX = {
  /** 胴:縦カプセル */
  body: { y: 0.725, radius: 0.32, halfLen: 0.405 },
  /** 頭:球 */
  head: { y: 1.64, radius: 0.17 },
} as const;

/** 足元が feet の体へのレイ。頭と胴の近いほう */
export function rayHitbox(o: Vec3, d: Vec3, feet: Vec3, far: number): { t: number; part: HitPart } | null {
  const b = HITBOX.body;
  const h = HITBOX.head;
  const tb = rayCapsule(o, d, { x: feet.x, y: feet.y + b.y, z: feet.z }, b.radius, b.halfLen, far);
  const th = raySphere(o, d, { x: feet.x, y: feet.y + h.y, z: feet.z }, h.radius, far);
  if (th !== null && (tb === null || th <= tb)) return { t: th, part: 'head' };
  if (tb !== null) return { t: tb, part: 'body' };
  return null;
}
