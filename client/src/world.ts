/** ワールドの見た目:空・環境光・遠景の街・マップ・看板・設置場所のホログラム・ちり。試作と同じ。 */
import * as THREE from 'three';
import {
  BEAMS,
  CRATES,
  PILLARS,
  PILLAR_HEIGHT,
  SITES,
  SPAWNS,
  WALLS,
  isOuterWall,
  wallHeight,
} from '@nova/shared';
import { renderer, scene, vmScene } from './render.ts';
import {
  beamTex,
  contEm,
  contMap,
  ctx2d,
  floorEm,
  floorMap,
  glow,
  hexTex,
  mkCanvas,
  textTex,
  wallEm,
  wallMap,
  windowTex,
} from './textures.ts';
import { HDR, V3, rnd } from './util.ts';

/* ---------- 空・環境光 ---------- */
const sky = (() => {
  const w = 2048;
  const h = 1024;
  const c = mkCanvas(w, h);
  const g = ctx2d(c);
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#010208');
  gr.addColorStop(0.36, '#070a22');
  gr.addColorStop(0.47, '#2a1450');
  gr.addColorStop(0.5, '#3a1a5a');
  gr.addColorStop(0.53, '#0b0d24');
  gr.addColorStop(1, '#03040a');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) {
    const y = Math.random() ** 1.6 * h * 0.45;
    g.fillStyle = `rgba(255,255,255,${rnd(0.15, 0.9)})`;
    const r = Math.random() < 0.03 ? 1.6 : 0.8;
    g.fillRect(Math.random() * w, y, r, r);
  }
  const hz = g.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, w * 0.45);
  hz.addColorStop(0, 'rgba(255,58,168,.22)');
  hz.addColorStop(1, 'rgba(255,58,168,0)');
  g.fillStyle = hz;
  g.fillRect(0, h * 0.3, w, h * 0.4);
  const px = w * 0.62;
  const py = h * 0.22;
  const pr = 120;
  const pg = g.createRadialGradient(px - 40, py - 40, 10, px, py, pr);
  pg.addColorStop(0, '#5a4c9a');
  pg.addColorStop(0.7, '#22184a');
  pg.addColorStop(1, '#0d0a24');
  g.fillStyle = pg;
  g.beginPath();
  g.arc(px, py, pr, 0, 7);
  g.fill();
  g.strokeStyle = 'rgba(46,230,255,.55)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(px, py, pr, Math.PI * 0.9, Math.PI * 1.6);
  g.stroke();
  g.strokeStyle = 'rgba(200,160,255,.35)';
  g.lineWidth = 5;
  g.beginPath();
  g.ellipse(px, py, pr * 1.9, pr * 0.35, -0.25, 0, 7);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
scene.background = sky;
scene.fog = new THREE.FogExp2(0x0a0d22, 0.0105);
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const es = new THREE.Scene();
  es.background = new THREE.Color(0x05070f);
  for (const [c, x, y, z, w, h] of [
    [HDR(0.2, 2.2, 3), 14, 3, 0, 4, 14],
    [HDR(3, 0.3, 1.8), -14, 3, 4, 4, 12],
    [HDR(1.2, 0.6, 3), 0, 3, -14, 16, 3],
    [HDR(0.4, 0.6, 1.2), 0, 12, 0, 14, 14],
    [HDR(0.2, 1.6, 2.2), 0, 2, 14, 12, 2],
  ] as const) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 2, 0);
    es.add(m);
  }
  const env = pmrem.fromScene(es, 0.04).texture;
  scene.environment = env;
  vmScene.environment = env;
  pmrem.dispose();
}
scene.add(new THREE.HemisphereLight(0x4a5cff, 0x08060f, 0.55));
{
  const moon = new THREE.DirectionalLight(0x8fa0ff, 0.55);
  moon.position.set(-20, 40, 10);
  scene.add(moon);
}
for (const [c, x, y, z, i, d] of [
  // 設置場所の2つは、敵が光に溶けないよう試作の0.65倍
  [0x2ee6ff, -21, 4.5, -14, 70 * 0.65, 22],
  [0xff3aa8, 21, 4.5, -14, 70 * 0.65, 22],
  [0x8a5cff, 0, 4.5, -11, 55, 20],
  [0x2ee6ff, 0, 4.5, 24, 60, 22],
  [0xff3aa8, 0, 4.5, -27, 50, 20],
  [0x2ee6ff, -19, 3.5, 10, 30, 16],
] as const) {
  const l = new THREE.PointLight(c, i, d, 2);
  l.position.set(x, y, z);
  scene.add(l);
}
/** 銃口の光(撃った瞬間だけ) */
export const mLight = new THREE.PointLight(0xffb060, 0, 9, 2);
scene.add(mLight);
/** 撃破の光 */
export const kLight = new THREE.PointLight(0xff8a2a, 0, 10, 2);
scene.add(kLight);

/* ---------- 遠景:夜の街と軌道リング ---------- */
{
  const bm = new THREE.MeshStandardMaterial({
    color: 0x0a0e1c,
    roughness: 0.7,
    metalness: 0.4,
    emissiveMap: windowTex,
    emissive: 0xffffff,
    emissiveIntensity: 1.6,
  });
  const tops: THREE.Vector3[] = [];
  for (let i = 0; i < 80; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = rnd(62, 170);
    const w = rnd(8, 22);
    const d = rnd(8, 22);
    const h = rnd(14, 95);
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv!;
    const dims = [
      [d, h],
      [d, h],
      [w, d],
      [w, d],
      [w, h],
      [w, h],
    ] as const;
    for (let f = 0; f < 6; f++)
      for (let v = 0; v < 4; v++) {
        const k = f * 4 + v;
        uv.setXY(k, (uv.getX(k) * dims[f]![0]) / 10, (uv.getY(k) * dims[f]![1]) / 10);
      }
    const m = new THREE.Mesh(geo, bm);
    m.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
    m.rotation.y = rnd(0, 1.5);
    scene.add(m);
    if (Math.random() < 0.45) tops.push(V3(m.position.x, h - 1.5, m.position.z));
  }
  const tg = new THREE.BufferGeometry().setFromPoints(tops);
  scene.add(
    new THREE.Points(
      tg,
      new THREE.PointsMaterial({
        color: HDR(4, 0.4, 0.5),
        size: 1.6,
        map: glow,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    ),
  );
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(330, 1.6, 8, 160),
    new THREE.MeshBasicMaterial({ color: HDR(0.4, 1.4, 2), fog: false }),
  );
  ring.position.set(60, 150, -420);
  ring.rotation.set(1.25, 0.2, 0.3);
  scene.add(ring);
}

/* ---------- マップ(座標は shared/src/map.ts) ---------- */
/** 壁・床・コンテナの模様の光(試作を1とした倍率。敵を見分けやすくするため弱めた) */
const PATTERN_GLOW = 0.4;
const wallMat = new THREE.MeshStandardMaterial({
  map: wallMap,
  emissiveMap: wallEm,
  emissive: 0xffffff,
  emissiveIntensity: 1.4 * PATTERN_GLOW,
  roughness: 0.62,
  metalness: 0.3,
});
const floorMat = new THREE.MeshStandardMaterial({
  map: floorMap,
  emissiveMap: floorEm,
  emissive: 0xffffff,
  emissiveIntensity: 1.4 * PATTERN_GLOW,
  roughness: 0.32,
  metalness: 0.7,
});
const contMat = new THREE.MeshStandardMaterial({
  map: contMap,
  emissiveMap: contEm,
  emissive: 0xffffff,
  emissiveIntensity: 1.8 * PATTERN_GLOW,
  roughness: 0.45,
  metalness: 0.55,
});
export const metalMat = new THREE.MeshStandardMaterial({ color: 0x2a3146, roughness: 0.35, metalness: 0.85 });
type Strip = [number, number, number, number, number, number];
/** 光の線:壁の上端など / 壁の足元 / コンテナの縁 */
const stripC: Strip[] = [];
const stripF: Strip[] = [];
const stripM: Strip[] = [];
function boxGeo(w: number, h: number, d: number, s: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv!;
  const dims = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ] as const;
  for (let f = 0; f < 6; f++)
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dims[f]![0]) / s, (uv.getY(i) * dims[f]![1]) / s);
    }
  return g;
}
function addBox(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  y1: number,
  y2: number,
  mat: THREE.Material,
  s = 4,
) {
  const m = new THREE.Mesh(boxGeo(x2 - x1, y2 - y1, z2 - z1, s), mat);
  m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
  scene.add(m);
  return m;
}
function rim(list: Strip[], x1: number, z1: number, x2: number, z2: number, y: number, t = 0.05) {
  const o = t / 2;
  list.push(
    [(x1 + x2) / 2, y, z1 - o, x2 - x1 + t * 2, t, t],
    [(x1 + x2) / 2, y, z2 + o, x2 - x1 + t * 2, t, t],
    [x1 - o, y, (z1 + z2) / 2, t, t, z2 - z1],
    [x2 + o, y, (z1 + z2) / 2, t, t, z2 - z1],
  );
}
{
  const floorGeo = new THREE.PlaneGeometry(60, 60);
  const uv = floorGeo.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 15, uv.getY(i) * 15);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
}
for (const w of WALLS) {
  const [x1, z1, x2, z2] = w;
  const h = wallHeight(w);
  addBox(x1, z1, x2, z2, 0, h, wallMat);
  if (!isOuterWall(w)) {
    rim(stripC, x1, z1, x2, z2, h - 0.03);
    rim(stripF, x1, z1, x2, z2, 0.1, 0.035);
  } else addBox(x1, z1, x2, z2, h, h + 0.3, metalMat, 4);
}
// 外壁の柱と配管
for (const [x, z, sx, sz, nx, nz] of PILLARS) {
  addBox(x - sx / 2, z - sz / 2, x + sx / 2, z + sz / 2, 0, PILLAR_HEIGHT, metalMat);
  stripC.push([
    x + nx * (sz / 2 + 0.02) * Math.abs(nz) + nx * (sx / 2 + 0.02) * Math.abs(nx),
    3.2,
    z + nz * (sz / 2 + 0.02),
    nx ? 0.04 : 0.12,
    5.6,
    nz ? 0.04 : 0.12,
  ]);
}
{
  const pipeG = new THREE.CylinderGeometry(0.13, 0.13, 60, 12);
  for (const [x, z, ry] of [
    [0, -29.75, Math.PI / 2],
    [0, 29.75, Math.PI / 2],
    [-29.75, 0, 0],
    [29.75, 0, 0],
  ] as const)
    for (const y of [5.0, 5.45]) {
      const p = new THREE.Mesh(pipeG, metalMat);
      p.position.set(x, y, z);
      p.rotation.set(Math.PI / 2, 0, ry);
      scene.add(p);
    }
}
for (const [x, z, sx, sz, h, y0 = 0] of CRATES) {
  addBox(x - sx / 2, z - sz / 2, x + sx / 2, z + sz / 2, y0, y0 + h, contMat, 1.5);
  rim(stripM, x - sx / 2, z - sz / 2, x + sx / 2, z + sz / 2, y0 + h - 0.02, 0.03);
}
// 通路の出口にかかる梁と看板
const signCol = [HDR(0.3, 2.6, 3.2), HDR(1.8, 1.1, 3.4), HDR(3.4, 0.4, 2.2)];
BEAMS.forEach(([x1, x2, label], i) => {
  addBox(x1, 19.6, x2, 20, 3.35, 3.95, metalMat, 4);
  stripC.push([(x1 + x2) / 2, 3.33, 20.02, x2 - x1, 0.04, 0.04]);
  const sm = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 0.62),
    new THREE.MeshBasicMaterial({
      map: textTex(label, 512, 128, { bg: 'rgba(6,10,24,.92)', size: 78, blur: 14 }),
      color: signCol[i],
      transparent: true,
    }),
  );
  sm.position.set((x1 + x2) / 2, 3.0, 20.05);
  scene.add(sm);
  const hang = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.04), metalMat);
  hang.position.set((x1 + x2) / 2, 3.38, 20.03);
  scene.add(hang);
});
{
  const g = new THREE.BoxGeometry(1, 1, 1);
  for (const [list, col] of [
    [stripC, HDR(0.25, 2.4, 3.2)],
    // 敵の頭や足と重なる高さの線は弱くする(足元 0.1倍、コンテナの縁 0.12倍)
    [stripF, HDR(0.25, 2.4, 3.2).multiplyScalar(0.1)],
    [stripM, HDR(3.2, 0.35, 2).multiplyScalar(0.12)],
  ] as const) {
    const im = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: col }), list.length);
    const m4 = new THREE.Matrix4();
    list.forEach(([x, y, z, sx, sy, sz], i) => {
      m4.compose(V3(x, y, z), new THREE.Quaternion(), V3(sx, sy, sz));
      im.setMatrixAt(i, m4);
    });
    scene.add(im);
  }
}

/* ---------- 設置場所のホログラムとスポーン ---------- */
/** 光の柱:人の背より上(約2.6m〜7m)だけに出す。下の端は0.6mかけて消える */
const BEAM_BOTTOM = 2.6;
const BEAM_TOP = 7;
function beamGeo() {
  const h = BEAM_TOP - BEAM_BOTTOM;
  const g = new THREE.CylinderGeometry(0.9, 0.9, h, 40, 22, true);
  const p = g.attributes.position!;
  const uv = g.attributes.uv!;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const up = p.getY(i) + h / 2;
    // 模様は試作(高さ0〜7m)の同じ高さの部分を使う
    uv.setY(i, (BEAM_BOTTOM + up) / BEAM_TOP);
    col.fill(Math.min(1, up / 0.6), i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const holos: { ring: THREE.Mesh; lt: THREE.Sprite; x: number }[] = [];
for (const [letter, site, col] of [
  ['A', SITES.A, HDR(0.2, 1.7, 2.2)],
  ['B', SITES.B, HDR(2.4, 0.3, 1.5)],
] as const) {
  const x = site.cx;
  const z = site.cz;
  const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
  const d = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 12),
    new THREE.MeshBasicMaterial({
      map: hexTex(letter),
      color: col.clone().multiplyScalar(0.55 * 0.4),
      ...add,
    }),
  );
  d.rotation.x = -Math.PI / 2;
  d.position.set(x, 0.025, z);
  scene.add(d);
  const beam = new THREE.Mesh(
    beamGeo(),
    new THREE.MeshBasicMaterial({
      map: beamTex,
      color: col.clone().multiplyScalar(0.5 * 0.6),
      vertexColors: true,
      side: THREE.DoubleSide,
      ...add,
    }),
  );
  beam.position.set(x, (BEAM_BOTTOM + BEAM_TOP) / 2, z);
  scene.add(beam);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.25, 0.03, 8, 64),
    new THREE.MeshBasicMaterial({ color: col }),
  );
  ring.position.set(x, 4.7, z);
  ring.rotation.x = Math.PI / 2;
  scene.add(ring);
  const lt = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: textTex(letter, 256, 256, { size: 190, blur: 24 }), color: col, ...add }),
  );
  lt.scale.setScalar(1.7);
  lt.position.set(x, 4.7, z);
  scene.add(lt);
  holos.push({ ring, lt, x });
}
for (const [txt, z, col] of [
  ['ATK', SPAWNS.attack.z, HDR(0.2, 1.6, 2.1)],
  ['DEF', SPAWNS.defense.z, HDR(2.2, 0.3, 1.4)],
] as const) {
  const d = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 7),
    new THREE.MeshBasicMaterial({
      map: hexTex(txt, 'SPAWN'),
      color: col.clone().multiplyScalar(0.45),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  d.rotation.x = -Math.PI / 2;
  d.position.set(0, 0.025, z);
  scene.add(d);
}

/* ---------- 漂うちり ---------- */
const dust = (() => {
  const n = 700;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = rnd(-30, 30);
    pos[i * 3 + 1] = rnd(0, 7);
    pos[i * 3 + 2] = rnd(-30, 30);
    const m = Math.random() < 0.7;
    col[i * 3] = m ? 0.3 : 1.6;
    col[i * 3 + 1] = m ? 1.3 : 0.3;
    col[i * 3 + 2] = m ? 1.8 : 1.1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const p = new THREE.Points(
    g,
    new THREE.PointsMaterial({
      size: 0.05,
      map: glow,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  scene.add(p);
  return p;
})();

export function updateWorld(dt: number, time: number) {
  for (const h of holos) {
    h.ring.rotation.z += dt * 0.8;
    h.lt.position.y = 4.7 + Math.sin(time * 1.5 + h.x) * 0.12;
  }
  const pa = dust.geometry.attributes.position as THREE.BufferAttribute;
  const a = pa.array as Float32Array;
  for (let i = 0; i < a.length; i += 3) {
    a[i] += Math.sin(time * 0.3 + i) * 0.002;
    a[i + 1] += 0.12 * dt;
    if (a[i + 1]! > 7) a[i + 1] = 0;
  }
  pa.needsUpdate = true;
  kLight.intensity *= Math.exp(-dt * 10);
}
