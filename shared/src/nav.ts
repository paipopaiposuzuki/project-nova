/**
 * Bot の移動経路:マップに手で置いた通過点と、そのつながり。
 * つながり(辺)はすべて、体の半径+余裕で壁やコンテナにぶつからないことをテストで確かめている。
 */
import { SOLIDS } from './map.ts';
import { BODY } from './movement.ts';

export interface NavNode {
  x: number;
  z: number;
}

// prettier-ignore
export const NAV_NODES = {
  // 攻撃側(南)
  atkSpawn: { x: 0, z: 25 }, aSouth: { x: -9, z: 26 }, bSouth: { x: 9, z: 26 },
  aEnt: { x: -19, z: 21 }, a1: { x: -21.5, z: 18 }, a2: { x: -21.5, z: 11 }, a3: { x: -16.5, z: 11 }, a4: { x: -16.5, z: 3 }, a5: { x: -19, z: -3 },
  mEnt: { x: 0, z: 21 }, mc1: { x: 3.7, z: 15.5 }, mc2: { x: 4.3, z: 12.2 }, mc3: { x: -3.5, z: 10.8 }, m1: { x: -3.5, z: 7.5 }, mc4: { x: -1.2, z: 5.7 }, m2: { x: 0, z: -1 }, mn: { x: -3.5, z: -9.5 }, mn2: { x: 3.5, z: -9.5 },
  ma: { x: -9, z: -10 }, mb: { x: 9, z: -10 },
  bEnt: { x: 21, z: 21 }, b1: { x: 21, z: 8 }, b2: { x: 21, z: -3 },
  // 設置場所(装置を置く点)
  siteA: { x: -20.5, z: -11.5 }, siteB: { x: 19.5, z: -11.5 },
  // 設置場所の中で、守る・見張るための位置
  aHold: { x: -17.3, z: -14.5 }, aBack: { x: -20, z: -17.2 }, aWest: { x: -24.5, z: -13.2 },
  bNorth: { x: 16, z: -14 }, bEast: { x: 23.5, z: -13.5 },
  // 防衛側(北)
  defSpawn: { x: 0, z: -27 }, defA: { x: -7, z: -27 }, defB: { x: 7, z: -27 }, da: { x: -14, z: -27 }, da2: { x: -15, z: -17 }, db: { x: 14, z: -27 }, db2: { x: 15, z: -17 }, dc1: { x: 3.75, z: -21.5 }, dc2: { x: 3.75, z: -17.2 }, dMid: { x: 0, z: -17 }, dc3: { x: -3.75, z: -16.5 }, dc4: { x: -3.75, z: -12.8 },
} satisfies Record<string, NavNode>;

export type NavId = keyof typeof NAV_NODES;

// prettier-ignore
export const NAV_EDGES: readonly (readonly [NavId, NavId])[] = [
  ['atkSpawn', 'aSouth'], ['aSouth', 'aEnt'], ['aEnt', 'a1'], ['a1', 'a2'], ['a2', 'a3'], ['a3', 'a4'], ['a4', 'a5'], ['a5', 'siteA'],
  ['atkSpawn', 'mEnt'], ['mEnt', 'mc1'], ['mc1', 'mc2'], ['mc2', 'mc3'], ['mc3', 'm1'], ['m1', 'mc4'], ['mc4', 'm2'], ['m2', 'mn'], ['mn', 'mn2'], ['mn', 'ma'], ['mn2', 'mb'],
  ['ma', 'siteA'], ['mb', 'siteB'],
  ['siteA', 'aHold'], ['aHold', 'da2'], ['siteA', 'aBack'], ['aBack', 'da2'], ['siteA', 'aWest'],
  ['siteB', 'bNorth'], ['bNorth', 'db2'], ['siteB', 'bEast'],
  ['atkSpawn', 'bSouth'], ['bSouth', 'bEnt'], ['bEnt', 'b1'], ['b1', 'b2'], ['b2', 'siteB'],
  ['defSpawn', 'da'], ['da', 'da2'], ['da2', 'siteA'], ['defSpawn', 'db'], ['db', 'db2'], ['db2', 'siteB'],
  ['defSpawn', 'defA'], ['defA', 'da'], ['defSpawn', 'defB'], ['defB', 'db'],
  ['defSpawn', 'dc1'], ['dc1', 'dc2'], ['dc2', 'dMid'], ['dMid', 'dc3'], ['dc3', 'dc4'], ['dc4', 'mn'],
];

const adj = new Map<NavId, NavId[]>();
for (const [a, b] of NAV_EDGES) {
  adj.set(a, [...(adj.get(a) ?? []), b]);
  adj.set(b, [...(adj.get(b) ?? []), a]);
}

const dist = (a: NavNode, b: NavNode) => Math.hypot(a.x - b.x, a.z - b.z);

/** 2点の間を、壁やコンテナに当たらずにまっすぐ歩けるか(体の半径ぶん箱を広げて調べる) */
export function walkable(a: NavNode, b: NavNode): boolean {
  const o = [a.x, a.z] as const;
  const d = [b.x - a.x, b.z - a.z] as const;
  return !SOLIDS.some((s) => {
    if (s.min.y > 1) return false;
    const lo = [s.min.x - BODY.radius, s.min.z - BODY.radius] as const;
    const hi = [s.max.x + BODY.radius, s.max.z + BODY.radius] as const;
    let t0 = 0;
    let t1 = 1;
    for (const i of [0, 1] as const) {
      if (Math.abs(d[i]) < 1e-9) {
        if (o[i] <= lo[i] || o[i] >= hi[i]) return false;
        continue;
      }
      const p = (lo[i] - o[i]) / d[i];
      const q = (hi[i] - o[i]) / d[i];
      t0 = Math.max(t0, Math.min(p, q));
      t1 = Math.min(t1, Math.max(p, q));
    }
    return t1 - t0 > 1e-6;
  });
}

/** いちばん近い通過点。壁をはさまずに歩いて行ける点を優先する(なければ距離だけで選ぶ) */
export function nearestNode(x: number, z: number): NavId {
  const p = { x, z };
  const ids = (Object.keys(NAV_NODES) as NavId[]).sort(
    (a, b) => dist(NAV_NODES[a], p) - dist(NAV_NODES[b], p),
  );
  return ids.find((id) => walkable(p, NAV_NODES[id])) ?? ids[0]!;
}

/**
 * from から to への最短経路(通過点の列。from を含む)。
 * avoid に入れた通過点は通らない(攻撃ルートを変えるのに使う)。たどり着けなければ null
 */
export function findPath(from: NavId, to: NavId, avoid: readonly NavId[] = []): NavId[] | null {
  const d = new Map<NavId, number>([[from, 0]]);
  const prev = new Map<NavId, NavId>();
  const open = new Set<NavId>([from]);
  while (open.size) {
    let cur: NavId | null = null;
    for (const n of open) if (cur === null || d.get(n)! < d.get(cur)!) cur = n;
    open.delete(cur!);
    if (cur === to) break;
    for (const nb of adj.get(cur!) ?? []) {
      if (avoid.includes(nb) && nb !== to) continue;
      const nd = d.get(cur!)! + dist(NAV_NODES[cur!], NAV_NODES[nb]);
      if (nd < (d.get(nb) ?? Infinity)) {
        d.set(nb, nd);
        prev.set(nb, cur!);
        open.add(nb);
      }
    }
  }
  if (!d.has(to)) return null;
  const path: NavId[] = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0]!)!);
  return path;
}

/** 通過点の間を歩く距離(たどり着けなければ Infinity) */
export function pathLength(from: NavId, to: NavId): number {
  const p = findPath(from, to);
  return p ? p.slice(1).reduce((s, n, i) => s + dist(NAV_NODES[p[i]!], NAV_NODES[n]), 0) : Infinity;
}
