/**
 * 投げ物の動き(サーバーが計算して配信する)と効果の計算。
 * 壁・コンテナ・床で跳ね、フラッシュは1秒後、スモークは止まるか2秒後に炸裂する。
 */
import type { GrenadeKind } from '../config/weapons.ts';
import { raycastBoxes } from './collision.ts';
import { BULLET_BOXES } from './map.ts';
import { clamp, type Vec3 } from './math.ts';
import { UTILITY } from './rules.ts';

export const GRENADE_PHYS = {
  radius: 0.08,
  gravity: 15,
  /** 壁に当たったときに残る速さ */
  bounce: 0.45,
  /** 床で跳ねたときに残る速さ(上下) */
  floorBounce: 0.35,
  /** 床を転がるときの減り方(1秒あたり) */
  friction: 3,
} as const;

export interface GrenadeSim {
  kind: GrenadeKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 投げてからの秒数 */
  t: number;
  /** 止まった */
  rest: boolean;
}

export function createGrenade(kind: GrenadeKind, origin: Vec3, vel: Vec3): GrenadeSim {
  return { kind, x: origin.x, y: origin.y, z: origin.z, vx: vel.x, vy: vel.y, vz: vel.z, t: 0, rest: false };
}

const hitsBox = (g: GrenadeSim) => {
  const r = GRENADE_PHYS.radius;
  for (const b of BULLET_BOXES)
    if (
      g.x + r > b.min.x &&
      g.x - r < b.max.x &&
      g.y + r > b.min.y &&
      g.y - r < b.max.y &&
      g.z + r > b.min.z &&
      g.z - r < b.max.z
    )
      return true;
  return false;
};

/** 1刻み進める。跳ねたら true(音を出すため) */
export function stepGrenade(g: GrenadeSim, dt: number): boolean {
  g.t += dt;
  if (g.rest) return false;
  const P = GRENADE_PHYS;
  let bounced = false;
  // 速いので半分ずつ進める
  for (let i = 0; i < 2; i++) {
    const h = dt / 2;
    g.vy -= P.gravity * h;
    g.x += g.vx * h;
    if (hitsBox(g)) {
      g.x -= g.vx * h;
      g.vx = -g.vx * P.bounce;
      bounced = true;
    }
    g.z += g.vz * h;
    if (hitsBox(g)) {
      g.z -= g.vz * h;
      g.vz = -g.vz * P.bounce;
      bounced = true;
    }
    g.y += g.vy * h;
    const onBox = hitsBox(g);
    if (onBox || g.y < P.radius) {
      if (onBox) g.y -= g.vy * h;
      else g.y = P.radius;
      if (g.vy < 0) {
        // 下向きに当たった:跳ねて、横の速さも落ちる
        if (g.vy < -1.5) bounced = true;
        g.vy = -g.vy * P.floorBounce;
        g.vx *= 0.75;
        g.vz *= 0.75;
        if (g.vy < 1) g.vy = 0;
      } else g.vy = -g.vy * P.bounce;
    }
    // 地面を転がる
    if (g.vy === 0) {
      const k = Math.exp(-P.friction * h);
      g.vx *= k;
      g.vz *= k;
      if (Math.hypot(g.vx, g.vz) < 0.15) {
        g.vx = g.vz = 0;
        g.rest = true;
      }
    }
  }
  return bounced;
}

/** 炸裂する時か */
export function shouldDetonate(g: GrenadeSim): boolean {
  if (g.kind === 'flash') return g.t >= UTILITY.flash.fuse;
  return g.rest || g.t >= UTILITY.smoke.maxFuse;
}

/**
 * フラッシュで盲目になる秒数。向いていた(視野の中央に近い)ほど長く、離れるほど短い。
 * 壁で見えない位置なら0。味方や投げた本人にも効く。
 */
export function flashBlindness(eye: Vec3, view: Vec3, at: Vec3): number {
  const dx = at.x - eye.x;
  const dy = at.y - eye.y;
  const dz = at.z - eye.z;
  const dist = Math.hypot(dx, dy, dz);
  const F = UTILITY.flash;
  if (dist > F.far) return 0;
  const d = { x: dx / dist, y: dy / dist, z: dz / dist };
  const wall = raycastBoxes(eye, d, BULLET_BOXES, dist);
  if (wall && wall.t < dist - 0.2) return 0;
  const cos = d.x * view.x + d.y * view.y + d.z * view.z;
  // 正面〜45度は全力、真横で約2割、後ろは0
  const facing = clamp((cos + 0.2) / 0.9, 0, 1);
  const near = dist <= F.full ? 1 : clamp(1 - ((dist - F.full) / (F.far - F.full)) * 0.7, 0.3, 1);
  return F.maxBlind * facing * near;
}

/** 線分 a→b がスモーク(中心 c、直径 UTILITY.smoke.diameter)の中を通るか(Bot の視界と、壁の向こうの敵を送らない処理で使う) */
export function segmentThroughSmoke(a: Vec3, b: Vec3, c: Vec3): boolean {
  const r = UTILITY.smoke.diameter / 2;
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  const t = len2 > 0 ? clamp(((c.x - a.x) * abx + (c.y - a.y) * aby + (c.z - a.z) * abz) / len2, 0, 1) : 0;
  const px = a.x + abx * t - c.x;
  const py = a.y + aby * t - c.y;
  const pz = a.z + abz * t - c.z;
  return px * px + py * py + pz * pz < r * r;
}

/** フラッシュが at で炸裂したとき、中心 c の煙が晴れるか(煙の中なら必ず。外なら、近くて間に壁がないとき) */
export function flashClearsSmoke(at: Vec3, c: Vec3): boolean {
  const F = UTILITY.flash;
  if (F.smokeClear <= 0) return false;
  const r = UTILITY.smoke.diameter / 2;
  // 煙は床に広がるので、床すれすれの物に遮られないよう少し上を見る
  const to = { x: c.x, y: c.y + 1, z: c.z };
  if (Math.hypot(at.x - c.x, at.y - c.y, at.z - c.z) <= r) return true;
  if (Math.hypot(at.x - c.x, at.y - c.y, at.z - c.z) > r + F.smokeReach) return false;
  const d = { x: to.x - at.x, y: to.y - at.y, z: to.z - at.z };
  const dist = Math.hypot(d.x, d.y, d.z);
  return !raycastBoxes(at, { x: d.x / dist, y: d.y / dist, z: d.z / dist }, BULLET_BOXES, dist);
}

/** 広がった煙が視線を遮るか(晴れている間は遮らない)。Bot の視界・敵を送るか・合図・見た目がすべてこれに従う */
export const smokeBlocks = (g: { state: string; clear: number }) => g.state === 'smoke' && g.clear <= 0;

/** 晴れるとき・戻るときの、見た目が変わりきるまでの秒数 */
const CLEAR_FADE = 0.12;
/**
 * 晴れている煙の見た目の濃さ(0〜1)。晴れた直後にすばやく薄くなり、視線を遮り始める瞬間(clear = 0)に元の濃さへ戻りきる。
 * since は晴れてからの秒数
 */
export function clearedDensity(clear: number, since: number): number {
  if (clear <= 0) return 1;
  return Math.max(clamp(1 - since / CLEAR_FADE, 0, 1), clamp(1 - clear / CLEAR_FADE, 0, 1));
}
