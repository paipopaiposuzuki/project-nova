/**
 * マップの形(試作の WALLS / CRATES と同じ座標に、出現位置どうしの見通しを切る壁4枚を足したもの)。北(-z)が防衛側、南(+z)が攻撃側。
 * 見た目はクライアントが作り、当たり判定はここの箱を使う。
 */
import type { AABB } from './math.ts';

/** [x1, z1, x2, z2] */
export type WallDef = readonly [number, number, number, number];
/** [x, z, 幅x, 幅z, 高さ, 底の高さ] */
export type CrateDef = readonly [number, number, number, number, number, number?];

// prettier-ignore
export const WALLS: readonly WallDef[] = [
  [-31, -31, 31, -30], [-31, 30, 31, 31], [-31, -30, -30, 30], [30, -30, 31, 30],
  [-14, -2, -6, 20], [6, -2, 14, 20],
  [-30, 2, -24, 20], [-24, 6, -19, 9], [-19, 13, -14, 16],
  [24, -2, 30, 20],
  [-12, -24, -6, -12], [-12, -8, -6, -2], [6, -24, 12, -12], [6, -8, 12, -2],
  // 出現位置から相手の出現位置が見えないようにする互い違いの壁(2026-12-22 追加。spawnsight.test.ts で確かめている)
  [-6, 13, 1, 14], [-1, 7, 6, 8],
  [-6, -20, 1.5, -19], [-1.5, -15, 6, -14],
];

// prettier-ignore
export const CRATES: readonly CrateDef[] = [
  [-22, -15, 1.6, 1.6, 1.4], [-22.1, -15.1, 1.2, 1.2, 1.1, 1.4], [-26, -10, 1.5, 1.5, 1.5], [-18, -19, 2.2, 1.2, 1.2], [-17.5, -9, 1.4, 1.4, 2.2], [-27, -21, 1.5, 1.5, 1.5],
  [20, -16, 3, 3, 2.2], [24.5, -10, 2.5, 2.5, 1.4], [17, -22, 2, 2, 1.4],
  [0, -12, 2, 2, 1.6], [-3.5, -20, 1.4, 1.4, 1.4], [3, -5, 1.4, 1.4, 1.2],
  [2.5, 10, 1.5, 1.5, 1.4], [-3, 4, 1.2, 1.2, 1], [19, 9, 1.2, 1.2, 1.2],
  [-6, 24, 3, 0.6, 1.1], [6, 24, 3, 0.6, 1.1], [-18, -27, 1.5, 1.5, 1.4], [18, -27, 1.5, 1.5, 1.4],
];

/** 外周の壁か(外周は高さ6.5m、内側は4m) */
export function isOuterWall([x1, z1, x2, z2]: WallDef): boolean {
  return (Math.abs(x1) > 29.5 && Math.abs(x2) > 29.5) || (Math.abs(z1) > 29.5 && Math.abs(z2) > 29.5);
}
export const wallHeight = (w: WallDef) => (isOuterWall(w) ? 6.5 : 4);

/** 外周の柱:[x, z, 幅x, 幅z, 法線x, 法線z] */
export const PILLARS: readonly (readonly [number, number, number, number, number, number])[] = (() => {
  const out: [number, number, number, number, number, number][] = [];
  for (let k = -25; k <= 25; k += 10) {
    out.push(
      [k, -29.6, 1, 0.8, 0, 1],
      [k, 29.6, 1, 0.8, 0, -1],
      [-29.6, k, 0.8, 1, 1, 0],
      [29.6, k, 0.8, 1, -1, 0],
    );
  }
  return out;
})();
export const PILLAR_HEIGHT = 6.8;

/** 通路の出口の梁:[x1, x2, 看板の文字] */
export const BEAMS: readonly (readonly [number, number, string])[] = [
  [-24, -14, 'A ↑'],
  [-6, 6, 'MID ↑'],
  [14, 24, 'B ↑'],
];

const box = (x1: number, z1: number, x2: number, z2: number, y1: number, y2: number): AABB => ({
  min: { x: x1, y: y1, z: z1 },
  max: { x: x2, y: y2, z: z2 },
});

/** 体がぶつかる箱(壁・柱・コンテナ) */
export const SOLIDS: readonly AABB[] = [
  ...WALLS.map((w) => box(w[0], w[1], w[2], w[3], 0, wallHeight(w))),
  ...PILLARS.map(([x, z, sx, sz]) => box(x - sx / 2, z - sz / 2, x + sx / 2, z + sz / 2, 0, PILLAR_HEIGHT)),
  ...CRATES.map(([x, z, sx, sz, h, y0 = 0]) =>
    box(x - sx / 2, z - sz / 2, x + sx / 2, z + sz / 2, y0, y0 + h),
  ),
];

/** 弾が当たる箱(SOLIDS に、体は通れるが弾は止まる飾りを足したもの)。床は別に y=0 の面として扱う */
export const BULLET_BOXES: readonly AABB[] = [
  ...SOLIDS,
  ...WALLS.filter(isOuterWall).map((w) => box(w[0], w[1], w[2], w[3], 6.5, 6.8)),
  ...BEAMS.map(([x1, x2]) => box(x1, 19.6, x2, 20, 3.35, 3.95)),
];

/** 設置場所の範囲 */
export const SITES = {
  A: { minX: -26, maxX: -16, minZ: -20, maxZ: -8, cx: -21, cz: -14 },
  B: { minX: 16, maxX: 26, minZ: -20, maxZ: -8, cx: 21, cz: -14 },
} as const;

/** その位置の設置場所('' = 設置場所の外) */
export function siteAt(x: number, z: number): 'A' | 'B' | '' {
  for (const id of ['A', 'B'] as const) {
    const s = SITES[id];
    if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) return id;
  }
  return '';
}

/** 中央の端末の位置(攻撃側も守りも、出現位置から約5秒)。体も弾も通り抜ける */
export const TERMINAL_POS = { x: 0, z: -1 } as const;

export const SPAWNS = {
  attack: { x: 0, z: 26 },
  defense: { x: 0, z: -27 },
} as const;
