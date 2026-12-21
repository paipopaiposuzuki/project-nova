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

/** しゃがむと縮む高さ(movement の BODY.crouchDrop と同じ) */
const CROUCH_DROP = 0.5;

/** 足元が feet の体へのレイ。頭と胴の近いほう。cr はしゃがみ具合(0〜1)で、頭は下がり胴は縮む */
export function rayHitbox(
  o: Vec3,
  d: Vec3,
  feet: Vec3,
  far: number,
  cr = 0,
): { t: number; part: HitPart } | null {
  const b = HITBOX.body;
  const h = HITBOX.head;
  const drop = CROUCH_DROP * cr;
  const tb = rayCapsule(
    o,
    d,
    { x: feet.x, y: feet.y + b.y - drop / 2, z: feet.z },
    b.radius,
    b.halfLen - drop / 2,
    far,
  );
  const th = raySphere(o, d, { x: feet.x, y: feet.y + h.y - drop, z: feet.z }, h.radius, far);
  if (th !== null && (tb === null || th <= tb)) return { t: th, part: 'head' };
  if (tb !== null) return { t: tb, part: 'body' };
  return null;
}
