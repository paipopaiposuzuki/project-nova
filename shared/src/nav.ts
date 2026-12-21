/**
 * Bot の移動経路:マップに手で置いた通過点と、そのつながり。
 * つながり(辺)はすべて、体の半径+余裕で壁やコンテナにぶつからないことをテストで確かめている。
 */
export interface NavNode {
  x: number;
  z: number;
}

// prettier-ignore
export const NAV_NODES = {
  // 攻撃側(南)
  atkSpawn: { x: 0, z: 25 }, aSouth: { x: -9, z: 26 }, bSouth: { x: 9, z: 26 },
  aEnt: { x: -19, z: 21 }, a1: { x: -21.5, z: 18 }, a2: { x: -21.5, z: 11 }, a3: { x: -16.5, z: 11 }, a4: { x: -16.5, z: 3 }, a5: { x: -19, z: -3 },
  mEnt: { x: 0, z: 21 }, m1: { x: 0, z: 8 }, m2: { x: 0, z: -1 }, mn: { x: -3.5, z: -9.5 }, mn2: { x: 3.5, z: -9.5 },
  ma: { x: -9, z: -10 }, mb: { x: 9, z: -10 },
  bEnt: { x: 21, z: 21 }, b1: { x: 21, z: 8 }, b2: { x: 21, z: -3 },
  // 設置場所(装置を置く点)
  siteA: { x: -20.5, z: -11.5 }, siteB: { x: 19.5, z: -11.5 },
  // 防衛側(北)
  defSpawn: { x: 0, z: -27 }, da: { x: -14, z: -27 }, da2: { x: -15, z: -17 }, db: { x: 14, z: -27 }, db2: { x: 15, z: -17 }, dMid: { x: 0, z: -17 },
} satisfies Record<string, NavNode>;

export type NavId = keyof typeof NAV_NODES;

// prettier-ignore
export const NAV_EDGES: readonly (readonly [NavId, NavId])[] = [
  ['atkSpawn', 'aSouth'], ['aSouth', 'aEnt'], ['aEnt', 'a1'], ['a1', 'a2'], ['a2', 'a3'], ['a3', 'a4'], ['a4', 'a5'], ['a5', 'siteA'],
  ['atkSpawn', 'mEnt'], ['mEnt', 'm1'], ['m1', 'm2'], ['m2', 'mn'], ['mn', 'mn2'], ['mn', 'ma'], ['mn2', 'mb'],
  ['ma', 'siteA'], ['mb', 'siteB'],
  ['atkSpawn', 'bSouth'], ['bSouth', 'bEnt'], ['bEnt', 'b1'], ['b1', 'b2'], ['b2', 'siteB'],
  ['defSpawn', 'da'], ['da', 'da2'], ['da2', 'siteA'], ['defSpawn', 'db'], ['db', 'db2'], ['db2', 'siteB'],
  ['defSpawn', 'dMid'], ['dMid', 'mn'], ['dMid', 'mn2'],
];

const adj = new Map<NavId, NavId[]>();
for (const [a, b] of NAV_EDGES) {
  adj.set(a, [...(adj.get(a) ?? []), b]);
  adj.set(b, [...(adj.get(b) ?? []), a]);
}

const dist = (a: NavNode, b: NavNode) => Math.hypot(a.x - b.x, a.z - b.z);

/** いちばん近い通過点 */
export function nearestNode(x: number, z: number): NavId {
  let best: NavId = 'atkSpawn';
  let bd = Infinity;
  for (const id of Object.keys(NAV_NODES) as NavId[]) {
    const d = dist(NAV_NODES[id], { x, z });
    if (d < bd) {
      bd = d;
      best = id;
    }
  }
  return best;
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
