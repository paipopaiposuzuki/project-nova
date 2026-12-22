/** 射撃の計算:ぶれ・反動・弾の向き・ダメージ(試作の curSpread / fire と同じ)。 */
import { SHOTGUN_FALLOFF_MULT, type WeaponDef } from '../config/weapons.ts';
import type { Rng, Vec3 } from './math.ts';
import { SPEED } from './movement.ts';

export type HitPart = 'head' | 'body';

export interface SpreadContext {
  /** 水平の速さ(m/s) */
  speed: number;
  ground: boolean;
  /** しゃがみ具合 0〜1 */
  crouch: number;
  scoped: boolean;
  /** 連射の数(反動の状態) */
  spray: number;
}

/** 今のぶれ(ラジアン相当) */
export function spreadFor(w: WeaponDef, c: SpreadContext): number {
  const hs = Math.min(1, c.speed / SPEED.run);
  let s =
    (w.scope && c.scoped ? (w.scoped ?? 0) : w.spread) +
    w.move * hs +
    (c.ground ? 0 : 0.1) +
    Math.min(c.spray, 10) * w.bloom;
  if (c.crouch > 0.5) s *= 0.8;
  return s;
}

/** ぶれの円の中から1点を選ぶ(画面上のずれ:x 右、y 上) */
export function spreadOffset(rng: Rng, spread: number): { x: number; y: number } {
  const a = rng() * Math.PI * 2;
  const r = Math.sqrt(rng()) * spread;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r };
}

/**
 * 視点の角度と画面上のずれから、弾の向き(長さ1)を求める。
 * three.js のカメラ(rotation.order = 'YXZ')で (ox, oy, -1) を回したのと同じ。
 */
export function shotDirection(yaw: number, pitch: number, ox = 0, oy = 0): Vec3 {
  const l = Math.hypot(ox, oy, 1);
  const x = ox / l;
  let y = oy / l;
  let z = -1 / l;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y1 = y * cp - z * sp;
  const z1 = y * sp + z * cp;
  y = y1;
  z = z1;
  const cyw = Math.cos(yaw);
  const syw = Math.sin(yaw);
  return { x: x * cyw + z * syw, y, z: -x * syw + z * cyw };
}

/** from から to のほうを向く視点の角度(yaw) */
export const yawTo = (from: { x: number; z: number }, to: { x: number; z: number }) =>
  Math.atan2(from.x - to.x, from.z - to.z);

/** yaw を向いている人から見た dir の方向。画面の上(正面)が0で時計回り(ラジアン、-π〜π) */
export const screenAngle = (yaw: number, dir: number) => Math.atan2(Math.sin(yaw - dir), Math.cos(yaw - dir));

/** 1発(ショットガンは1粒)のダメージ */
export function damageFor(w: WeaponDef, part: HitPart, distance: number): number {
  let d = part === 'head' ? w.head : w.body;
  if (w.falloff && distance > w.falloff) d = Math.round(d * SHOTGUN_FALLOFF_MULT);
  return d;
}

/** 反動の状態。撃つと増え、撃つのをやめると戻る */
export interface RecoilState {
  /** 上向きのずれ(ラジアン) */
  recP: number;
  /** 横のずれ(ラジアン) */
  recY: number;
  /** 連射の数 */
  spray: number;
  /** 最後に撃ってからの秒数 */
  sprayIdle: number;
}

export const createRecoil = (): RecoilState => ({ recP: 0, recY: 0, spray: 0, sprayIdle: 1 });

/** 撃った瞬間に呼ぶ(ぶれの計算のあと) */
export function applyShotRecoil(r: RecoilState, w: WeaponDef, rng: Rng) {
  r.spray++;
  r.sprayIdle = 0;
  r.recP += w.kick * (1 + Math.min(r.spray, 8) * 0.12);
  r.recY += (rng() - 0.5) * w.kick * (r.spray > 4 ? 0.9 : 0.25);
}

/** 刻みごとに呼ぶ。撃つのをやめると 0.12 秒後から照準が戻り、0.3 秒後から連射数が減る */
export function recoverRecoil(r: RecoilState, dt: number) {
  r.sprayIdle += dt;
  if (r.sprayIdle > 0.12) {
    const d = Math.exp(-dt * 7);
    r.recP *= d;
    r.recY *= d;
  }
  if (r.sprayIdle > 0.3) r.spray = Math.max(0, r.spray - dt * 15);
}
