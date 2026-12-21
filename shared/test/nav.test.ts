import { describe, expect, it } from 'vitest';
import { NAV_EDGES, NAV_NODES, SITES, SOLIDS, findPath, nearestNode, overlapsBox } from '../src/index.ts';

describe('Bot の通過点', () => {
  it.each(NAV_EDGES.map(([a, b]) => [`${a}-${b}`, a, b] as const))(
    '%s は壁やコンテナにぶつからない',
    (_, a, b) => {
      const p = NAV_NODES[a];
      const q = NAV_NODES[b];
      const n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.1);
      for (let i = 0; i <= n; i++) {
        const pos = { x: p.x + ((q.x - p.x) * i) / n, y: 0, z: p.z + ((q.z - p.z) * i) / n };
        const hit = SOLIDS.find((s) => overlapsBox(pos, 0.35 + 0.15, 1.8, s));
        expect(hit, `${a}-${b} の (${pos.x.toFixed(2)}, ${pos.z.toFixed(2)})`).toBeUndefined();
      }
    },
  );
  it('装置を置く点は設置場所の中', () => {
    expect(NAV_NODES.siteA.x).toBeGreaterThan(SITES.A.minX);
    expect(NAV_NODES.siteA.x).toBeLessThan(SITES.A.maxX);
    expect(NAV_NODES.siteA.z).toBeGreaterThan(SITES.A.minZ);
    expect(NAV_NODES.siteA.z).toBeLessThan(SITES.A.maxZ);
    expect(NAV_NODES.siteB.x).toBeGreaterThan(SITES.B.minX);
    expect(NAV_NODES.siteB.z).toBeLessThan(SITES.B.maxZ);
  });
  it('攻撃側の出現位置から両方の設置場所へ、3本の通路それぞれで行ける', () => {
    expect(findPath('atkSpawn', 'siteA', ['ma'])).toContain('a3');
    expect(findPath('atkSpawn', 'siteA', ['a1'])).toContain('ma');
    expect(findPath('atkSpawn', 'siteB', ['mb'])).toContain('b1');
    expect(findPath('atkSpawn', 'siteB', ['b1'])).toContain('mb');
    expect(findPath('defSpawn', 'siteA')).toEqual(['defSpawn', 'da', 'da2', 'siteA']);
  });
  it('いちばん近い通過点', () => {
    expect(nearestNode(0.5, 24)).toBe('atkSpawn');
    expect(nearestNode(-20, -12)).toBe('siteA');
  });
});
