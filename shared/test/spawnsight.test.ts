import { describe, expect, it } from 'vitest';
import { BULLET_BOXES, BUY_ZONES, rayAABB, type AABB, type Vec3, type Zone } from '../src/index.ts';

const STEP = 1;
const EYE = 1.62;
/** 胸と頭の高さ */
const TARGETS = [1.0, 1.64];

/** 範囲を STEP 間隔で区切った点(端を含む) */
function points(z: Zone): { x: number; z: number }[] {
  const axis = (a: number, b: number) => {
    const out: number[] = [];
    for (let v = a; v < b - 1e-9; v += STEP) out.push(v);
    return [...out, b];
  };
  return axis(z.minX, z.maxX).flatMap((x) => axis(z.minZ, z.maxZ).map((zz) => ({ x, z: zz })));
}

function visible(a: Vec3, b: Vec3, boxes: readonly AABB[]): boolean {
  const l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const d = { x: (b.x - a.x) / l, y: (b.y - a.y) / l, z: (b.z - a.z) / l };
  return !boxes.some((w) => rayAABB(a, d, w, l));
}

/** from の範囲から to の範囲の人(頭か胸)が見える組の数 */
function countVisible(from: Zone, to: Zone, boxes: readonly AABB[]) {
  let pairs = 0;
  let seen = 0;
  const ts = points(to);
  for (const e of points(from))
    for (const t of ts) {
      pairs++;
      if (TARGETS.some((y) => visible({ x: e.x, y: EYE, z: e.z }, { x: t.x, y, z: t.z }, boxes))) seen++;
    }
  return { pairs, seen };
}

describe('戦闘が始まった瞬間の見通し', () => {
  it.each([
    ['攻撃側 → 防衛側', BUY_ZONES.attack, BUY_ZONES.defense],
    ['防衛側 → 攻撃側', BUY_ZONES.defense, BUY_ZONES.attack],
  ] as const)('%s:購入範囲のどこからも、相手の購入範囲の人は見えない', (_, from, to) => {
    const r = countVisible(from, to, BULLET_BOXES);
    expect(r.pairs).toBeGreaterThan(30000);
    expect(r.seen).toBe(0);
  });
  it('測り方の確認:壁がなければ見える', () => {
    expect(countVisible(BUY_ZONES.attack, BUY_ZONES.defense, []).seen).toBeGreaterThan(30000);
  });
});
