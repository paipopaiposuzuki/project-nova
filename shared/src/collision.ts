/** 自作の当たり判定:箱どうしの重なりと、箱・球・縦カプセルへのレイキャスト。 */
import type { AABB, Vec3 } from './math.ts';

export interface RayHit {
  /** レイの始点からの距離 */
  t: number;
  normal: Vec3;
}

/** 足元が pos、半径 r、高さ h の縦長の箱が b と重なっているか */
export function overlapsBox(pos: Vec3, r: number, h: number, b: AABB): boolean {
  return (
    pos.x + r > b.min.x &&
    pos.x - r < b.max.x &&
    pos.z + r > b.min.z &&
    pos.z - r < b.max.z &&
    pos.y + h > b.min.y &&
    pos.y < b.max.y
  );
}

/** 箱へのレイ(dir は長さ1)。始点が箱の中なら当たらない扱い */
export function rayAABB(o: Vec3, d: Vec3, b: AABB, far = Infinity): RayHit | null {
  let tmin = 0;
  let tmax = far;
  let axis = -1;
  let sign = 0;
  const os = [o.x, o.y, o.z];
  const ds = [d.x, d.y, d.z];
  const mins = [b.min.x, b.min.y, b.min.z];
  const maxs = [b.max.x, b.max.y, b.max.z];
  for (let i = 0; i < 3; i++) {
    const oi = os[i]!;
    const di = ds[i]!;
    if (Math.abs(di) < 1e-12) {
      if (oi < mins[i]! || oi > maxs[i]!) return null;
      continue;
    }
    const inv = 1 / di;
    let t1 = (mins[i]! - oi) * inv;
    let t2 = (maxs[i]! - oi) * inv;
    let s = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = i;
      sign = s;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (axis < 0) return null;
  const normal = { x: 0, y: 0, z: 0 };
  if (axis === 0) normal.x = sign;
  else if (axis === 1) normal.y = sign;
  else normal.z = sign;
  return { t: tmin, normal };
}

/** 球へのレイ */
export function raySphere(o: Vec3, d: Vec3, c: Vec3, r: number, far = Infinity): number | null {
  const ox = o.x - c.x;
  const oy = o.y - c.y;
  const oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  let t = -b - s;
  if (t < 0) t = -b + s;
  if (t < 0 || t > far) return null;
  return t;
}

/**
 * 縦向きカプセルへのレイ。c は中心、halfLen は円柱部分の長さの半分(three.js の
 * CapsuleGeometry(radius, length) なら length / 2)。
 */
export function rayCapsule(
  o: Vec3,
  d: Vec3,
  c: Vec3,
  r: number,
  halfLen: number,
  far = Infinity,
): number | null {
  let best: number | null = null;
  // 円柱部分(xz 平面での円との交差)
  const ox = o.x - c.x;
  const oz = o.z - c.z;
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-12) {
    const b = ox * d.x + oz * d.z;
    const cc = ox * ox + oz * oz - r * r;
    const disc = b * b - a * cc;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      for (const t of [(-b - s) / a, (-b + s) / a]) {
        if (t < 0 || t > far) continue;
        const y = o.y + d.y * t - c.y;
        if (Math.abs(y) <= halfLen) {
          best = t;
          break;
        }
      }
    }
  }
  for (const cy of [c.y - halfLen, c.y + halfLen]) {
    const t = raySphere(o, d, { x: c.x, y: cy, z: c.z }, r, far);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** 床(y=0)へのレイ */
export function rayFloor(o: Vec3, d: Vec3, far = Infinity): RayHit | null {
  if (d.y >= 0 || o.y < 0) return null;
  const t = -o.y / d.y;
  return t <= far ? { t, normal: { x: 0, y: 1, z: 0 } } : null;
}

/** 箱の一覧と床のうち、いちばん近い当たり */
export function raycastBoxes(o: Vec3, d: Vec3, boxes: readonly AABB[], far: number): RayHit | null {
  let best = rayFloor(o, d, far);
  for (const b of boxes) {
    const h = rayAABB(o, d, b, best ? best.t : far);
    if (h && (!best || h.t < best.t)) best = h;
  }
  return best;
}
