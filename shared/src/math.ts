/** three.js に依存しない最小限のベクトルと箱。サーバーでもそのまま使う。 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  min: Vec3;
  max: Vec3;
}

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** [0,1) の乱数を返す関数。サーバーでは種つきの乱数に差し替えられる。 */
export type Rng = () => number;
