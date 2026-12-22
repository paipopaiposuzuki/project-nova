/**
 * 武器の得意な距離(近・中・遠)。武器の数値(tuning.json を反映したもの)から計算し、手で決めない。
 *
 * 決め方:止まって胴を狙ったときの「倒すまでの時間」を距離ごとに見積もり、同じ枠(メイン / サブ)で
 * いちばん速い武器の何倍かかるかを出す。その倍率がいちばん小さい距離と、それに近い距離が得意な距離。
 */
import { WEAPONS, WEAPON_IDS, type WeaponDef, type WeaponId } from '../config/weapons.ts';
import { damageFor, shotDirection, spreadFor } from './combat.ts';
import { HITBOX, rayHitbox } from './hitbox.ts';
import { applyDamage } from './match.ts';
import { PLAYER } from './rules.ts';

export type RangeId = 'near' | 'mid' | 'far';
/** 代表の距離(m) */
export const RANGES: Readonly<Record<RangeId, { name: string; dist: number }>> = {
  near: { name: '近', dist: 10 },
  mid: { name: '中', dist: 20 },
  far: { name: '遠', dist: 30 },
};
export const RANGE_IDS = Object.keys(RANGES) as RangeId[];

/** いちばん得意な距離から、この倍率までは「得意」に入れる */
const CLOSE_ENOUGH = 1.1;
/** この距離までは、スコープを使わずに撃つとみなす(m) */
const HIP_FIRE = 10;
const EYE = 1.62;

/** dist の相手の胴を狙った n 発目(0〜)の、平均のダメージ */
function averageDamage(w: WeaponDef, dist: number, n: number): number {
  const spread = spreadFor(w, { speed: 0, ground: true, crouch: 0, scoped: dist > HIP_FIRE, spray: n });
  const pitch = Math.atan2(HITBOX.body.y - EYE, dist);
  // ぶれの円の中を、面積が等しくなるように調べる
  const rings = 16;
  const around = 12;
  let sum = 0;
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < around; j++) {
      const r = Math.sqrt((i + 0.5) / rings) * spread;
      const a = ((j + (i % 2) / 2) / around) * Math.PI * 2;
      const dir = shotDirection(0, pitch, Math.cos(a) * r, Math.sin(a) * r);
      const hit = rayHitbox({ x: 0, y: EYE, z: 0 }, dir, { x: 0, y: 0, z: -dist }, dist + 5);
      if (hit) sum += damageFor(w, hit.part, hit.t);
    }
  return (sum / (rings * around)) * (w.pellets ?? 1);
}

/** 倒すまでの秒数の見積もり(1発目を0秒とし、弾切れのリロードも数える) */
export function timeToKill(w: WeaponDef, dist: number, armor: number): number {
  let hp: number = PLAYER.maxHp;
  let ar = armor;
  let t = 0;
  for (let n = 0; n < 200; n++) {
    ({ hp, armor: ar } = applyDamage(hp, ar, averageDamage(w, dist, n % w.mag)));
    if (hp <= 0) return t;
    t += 1 / w.rate + ((n + 1) % w.mag === 0 ? w.reload : 0);
  }
  return Infinity;
}

let cacheKey = '';
let cache = new Map<WeaponId, RangeId[]>();
/** 全部の武器の得意な距離。数値が変わったときだけ計算し直す */
export function goodRanges(): ReadonlyMap<WeaponId, RangeId[]> {
  const key = JSON.stringify([WEAPONS, PLAYER]);
  if (key === cacheKey) return cache;
  cacheKey = key;
  cache = new Map();
  // アーマーなしとフルアーマーの平均
  const time = (id: WeaponId, r: RangeId) =>
    (timeToKill(WEAPONS[id], RANGES[r].dist, 0) + timeToKill(WEAPONS[id], RANGES[r].dist, PLAYER.maxArmor)) /
    2;
  const times = new Map(WEAPON_IDS.map((id) => [id, RANGE_IDS.map((r) => time(id, r))]));
  for (const id of WEAPON_IDS) {
    const rivals = WEAPON_IDS.filter((o) => WEAPONS[o].slot === WEAPONS[id].slot);
    const ratio = RANGE_IDS.map(
      (_, i) => times.get(id)![i]! / Math.min(...rivals.map((o) => times.get(o)![i]!)),
    );
    const best = Math.min(...ratio);
    cache.set(
      id,
      RANGE_IDS.filter((_, i) => ratio[i]! <= best * CLOSE_ENOUGH),
    );
  }
  return cache;
}
