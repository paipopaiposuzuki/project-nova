/**
 * 手元の武器と腕(試作の buildGun / addHands / animGun と同じ)。
 * 座標:x=右、y=上、f=銃口方向への距離(画面奥 = -z)。輪郭(f, y)を横に押し出して外装を作る。
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WEAPONS, ammoOf, heldItem, type ItemId, type WeaponId } from '@nova/shared';
import { addCasing } from './fx.ts';
import { vmScene } from './render.ts';
import { G, curWeapon, sim, wid } from './state.ts';
import { ctx2d, mkCanvas, starTex, toTex } from './textures.ts';
import { HDR, V3, clamp, rnd } from './util.ts';

// prettier-ignore
export const GM = {
  shell: new THREE.MeshPhysicalMaterial({ color: 0xd3d9e3, roughness: 0.34, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.25 }),
  panel: new THREE.MeshStandardMaterial({ color: 0x2b3243, metalness: 0.65, roughness: 0.36 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x737d93, metalness: 0.92, roughness: 0.22 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x15181f, metalness: 0.15, roughness: 0.78 }),
  glow: new THREE.MeshBasicMaterial({ color: HDR(0.3, 2.4, 3.2) }),
  warn: new THREE.MeshBasicMaterial({ color: HDR(3.2, 1.1, 0.2) }),
  lens: new THREE.MeshPhysicalMaterial({ color: 0x7fefff, transparent: true, opacity: 0.3, roughness: 0, metalness: 0.2, depthWrite: false }),
  lensF: new THREE.MeshStandardMaterial({ color: 0x0b3340, emissive: 0x2ee6ff, emissiveIntensity: 0.9, metalness: 0.9, roughness: 0.05 }),
  shellR: new THREE.MeshStandardMaterial({ color: 0xb8302a, metalness: 0.3, roughness: 0.5 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x2b303c, metalness: 0.12, roughness: 0.74 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x171b25, metalness: 0.05, roughness: 0.9 }),
  armor: new THREE.MeshPhysicalMaterial({ color: 0xdfe4ec, roughness: 0.4, metalness: 0.1, clearcoat: 0.5 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xd6a94a, metalness: 0.95, roughness: 0.25 }),
};
type Mat = THREE.Material;
type Pts = readonly (readonly [number, number])[];

function prof(g: THREE.Object3D, pts: Pts, w: number, m: Mat, x = 0, bev = 0.0035) {
  const sh = new THREE.Shape();
  pts.forEach(([f, y], i) => (i ? sh.lineTo(f, y) : sh.moveTo(f, y)));
  const d = Math.max(0.0008, w - bev * 2);
  const geo = new THREE.ExtrudeGeometry(sh, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: bev,
    bevelSize: bev,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.translate(0, 0, -d / 2);
  geo.rotateY(Math.PI / 2);
  const o = new THREE.Mesh(geo, m);
  o.position.x = x;
  g.add(o);
  return o;
}
// prettier-ignore
const RB = (g: THREE.Object3D, w: number, h: number, d: number, m: Mat, x: number, y: number, z: number, r = 0.004, rx = 0, ry = 0, rz = 0) => {
  const o = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  g.add(o);
  return o;
};
// prettier-ignore
const CYf = (g: THREE.Object3D, r1: number, r2: number, f1: number, f2: number, m: Mat, x: number, y: number, seg = 16) => {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, f2 - f1, seg), m);
  o.position.set(x, y, -(f1 + f2) / 2);
  o.rotation.x = Math.PI / 2;
  g.add(o);
  return o;
};
const RING = (g: THREE.Object3D, r: number, t: number, m: Mat, x: number, y: number, f: number) => {
  const o = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 28), m);
  o.position.set(x, y, -f);
  g.add(o);
  return o;
};
const grp = (g: THREE.Object3D, x = 0, y = 0, z = 0) => {
  const o = new THREE.Group();
  o.position.set(x, y, z);
  g.add(o);
  return o;
};
function grip(g: THREE.Object3D, pts: Pts, w = 0.034) {
  prof(g, pts, w, GM.dark);
  for (let i = 0; i < 4; i++)
    RB(g, w + 0.002, 0.004, 0.03, GM.panel, 0, -0.035 - i * 0.02, -0.01 + i * 0.007, 0.001, -0.32);
}
function trigger(g: THREE.Object3D, f = 0.06) {
  RB(g, 0.007, 0.005, 0.06, GM.panel, 0, -0.047, -f + 0.005, 0.002);
  RB(g, 0.007, 0.02, 0.005, GM.panel, 0, -0.037, -f - 0.024, 0.002);
  RB(g, 0.004, 0.02, 0.006, GM.metal, 0, -0.033, -f + 0.012, 0.002, 0.25);
}

interface AnimPart {
  o: THREE.Object3D;
  d?: THREE.Vector3;
  a?: number;
  to?: number;
  base: THREE.Vector3;
  rot: THREE.Euler;
}
type AnimKey = 'bolt' | 'mag' | 'pump' | 'sbolt' | 'slide' | 'drum' | 'hammer';
export interface LeftHand {
  f?: number;
  y?: number;
  mode?: 'vert' | 'pistol' | 'none';
  parent?: THREE.Object3D;
}
export interface GunInfo {
  g: THREE.Group;
  muzzle: number;
  my: number;
  disp: [number, number, number] | null;
  eject: THREE.Vector3 | null;
  lh: LeftHand | null;
  anim: Partial<Record<AnimKey, AnimPart>>;
}

/** 武器のモデルを作る。購入画面の絵や、他プレイヤーの持つ武器にも使う */
// prettier-ignore
export function buildGun(id: WeaponId): GunInfo {
  const g = new THREE.Group();
  const M = GM;
  const anim: Partial<Record<AnimKey, { o: THREE.Object3D; d?: THREE.Vector3; a?: number; to?: number }>> = {};
  let muzzle = 0.7;
  let my = 0.012;
  let disp: [number, number, number] | null = null;
  let eject: THREE.Vector3 | null = V3(0.04, 0.03, -0.09);
  let lh: LeftHand | null = null;
  switch (id) {
    case 'rifle': {
      prof(g, [[-0.06, 0.035], [-0.06, 0], [-0.13, -0.018], [-0.3, -0.045], [-0.33, -0.045], [-0.335, 0.04], [-0.22, 0.048], [-0.12, 0.045]], 0.044, M.shell);
      prof(g, [[-0.29, -0.022], [-0.2, -0.006], [-0.2, 0.026], [-0.29, 0.03]], 0.0455, M.panel);
      RB(g, 0.048, 0.095, 0.022, M.dark, 0, -0.002, 0.345, 0.006);
      prof(g, [[-0.06, 0], [0.3, 0], [0.31, -0.03], [0.04, -0.03], [-0.06, -0.012]], 0.052, M.panel);
      prof(g, [[-0.06, 0.035], [0.02, 0.07], [0.4, 0.07], [0.47, 0.05], [0.5, 0.02], [0.5, -0.01], [0.44, -0.034], [0.24, -0.034], [0.2, -0.004], [-0.06, -0.004]], 0.064, M.shell);
      prof(g, [[0.24, -0.034], [0.44, -0.034], [0.43, -0.058], [0.26, -0.058]], 0.054, M.dark);
      for (let i = 0; i < 5; i++) RB(g, 0.056, 0.005, 0.012, M.panel, 0, -0.047, -(0.28 + i * 0.032), 0.002);
      prof(g, [[0.3, 0.052], [0.42, 0.052], [0.45, 0.035], [0.45, 0.0], [0.3, 0.0]], 0.0655, M.panel);
      for (const s of [-1, 1]) {
        RB(g, 0.002, 0.005, 0.3, M.glow, s * 0.0335, 0.055, -0.22, 0.001);
        for (let i = 0; i < 4; i++) RB(g, 0.002, 0.022, 0.006, M.glow, s * 0.0335, 0.026, -(0.32 + i * 0.028), 0.001);
      }
      RB(g, 0.002, 0.004, 0.1, M.warn, 0.0335, -0.016, -0.09, 0.001);
      RB(g, 0.028, 0.009, 0.3, M.metal, 0, 0.076, -0.2, 0.002);
      for (let i = 0; i < 9; i++) RB(g, 0.03, 0.006, 0.012, M.metal, 0, 0.083, -(0.07 + i * 0.03), 0.001);
      RB(g, 0.036, 0.012, 0.07, M.panel, 0, 0.088, -0.17, 0.003);
      for (const s of [-1, 1]) prof(g, [[0.14, 0.094], [0.152, 0.132], [0.198, 0.132], [0.205, 0.094]], 0.004, M.panel, s * 0.019, 0.0015);
      RB(g, 0.042, 0.006, 0.052, M.panel, 0, 0.134, -0.176, 0.002);
      RB(g, 0.034, 0.032, 0.002, M.lens, 0, 0.114, -0.2, 0.0005);
      RB(g, 0.003, 0.003, 0.002, M.warn, 0, 0.115, -0.199, 0.0005);
      CYf(g, 0.011, 0.011, 0.5, 0.64, M.metal, 0, my);
      CYf(g, 0.019, 0.019, 0.62, 0.7, M.panel, 0, my, 8);
      for (let i = 0; i < 4; i++) RB(g, 0.04, 0.004, 0.008, M.dark, 0, my, -(0.635 + i * 0.017), 0.001);
      RING(g, 0.0195, 0.0025, M.glow, 0, my, 0.7);
      RB(g, 0.002, 0.02, 0.06, M.dark, 0.0325, 0.03, -0.09, 0.001);
      anim.bolt = { o: RB(g, 0.006, 0.014, 0.05, M.metal, 0.031, 0.03, -0.09, 0.002), d: V3(0, 0, 0.035) };
      RB(g, 0.012, 0.008, 0.03, M.metal, 0.0, 0.072, 0.03, 0.002);
      grip(g, [[0, -0.004], [0.05, -0.004], [0.032, -0.13], [-0.016, -0.135], [-0.03, -0.118]]);
      trigger(g, 0.07);
      const mag = grp(g);
      prof(mag, [[0.1, -0.03], [0.158, -0.03], [0.152, -0.09], [0.138, -0.165], [0.086, -0.16], [0.094, -0.09]], 0.038, M.dark);
      RB(mag, 0.04, 0.008, 0.054, M.panel, 0, -0.163, -0.112, 0.002, -0.1);
      RB(mag, 0.0395, 0.04, 0.005, M.glow, 0, -0.075, -0.155, 0.001, -0.1);
      anim.mag = { o: mag };
      muzzle = 0.7;
      disp = [-0.0325, 0.026, -0.13];
      lh = { f: 0.34, y: -0.058 };
      break;
    }
    case 'smg': {
      prof(g, [[-0.11, 0.03], [-0.04, 0.062], [0.25, 0.062], [0.3, 0.035], [0.3, -0.015], [0.22, -0.036], [0.06, -0.036], [0.03, -0.004], [-0.11, -0.004]], 0.06, M.shell);
      prof(g, [[0.09, 0.045], [0.22, 0.045], [0.25, 0.02], [0.25, -0.008], [0.09, -0.008]], 0.0615, M.panel);
      for (const s of [-1, 1]) {
        RB(g, 0.002, 0.005, 0.22, M.glow, s * 0.031, 0.05, -0.11, 0.001);
        for (let i = 0; i < 3; i++) RB(g, 0.002, 0.03, 0.006, M.glow, s * 0.031, 0.018, -(0.15 + i * 0.03), 0.001);
        RB(g, 0.007, 0.007, 0.2, M.metal, s * 0.018, 0.022, 0.19, 0.003);
      }
      RB(g, 0.044, 0.035, 0.012, M.dark, 0, 0.012, 0.295, 0.005);
      CYf(g, 0.017, 0.017, 0.3, 0.37, M.panel, 0, my, 12);
      for (let i = 0; i < 3; i++) RB(g, 0.036, 0.004, 0.01, M.dark, 0, my, -(0.315 + i * 0.018), 0.001);
      RING(g, 0.0175, 0.0025, M.glow, 0, my, 0.37);
      CYf(g, 0.008, 0.008, 0.37, 0.385, M.metal, 0, my);
      RB(g, 0.03, 0.01, 0.05, M.panel, 0, 0.068, -0.08, 0.003);
      for (const s of [-1, 1]) RB(g, 0.003, 0.028, 0.006, M.panel, s * 0.0145, 0.085, -0.095, 0.001);
      RB(g, 0.028, 0.024, 0.002, M.lens, 0, 0.085, -0.095, 0.0005);
      RB(g, 0.003, 0.003, 0.002, M.warn, 0, 0.086, -0.094, 0.0005);
      anim.bolt = { o: RB(g, 0.006, 0.014, 0.04, M.metal, 0.0305, 0.025, -0.05, 0.002), d: V3(0, 0, 0.03) };
      grip(g, [[0, -0.004], [0.045, -0.004], [0.03, -0.125], [-0.015, -0.13], [-0.028, -0.115]]);
      trigger(g, 0.065);
      const mag = grp(g);
      prof(mag, [[0.075, -0.036], [0.112, -0.036], [0.112, -0.2], [0.075, -0.2]], 0.032, M.dark);
      RB(mag, 0.034, 0.006, 0.044, M.panel, 0, -0.2, -0.0935, 0.002);
      RB(mag, 0.0325, 0.09, 0.004, M.glow, 0, -0.12, -0.112, 0.001);
      anim.mag = { o: mag };
      prof(g, [[0.22, -0.036], [0.262, -0.036], [0.255, -0.12], [0.225, -0.12]], 0.03, M.dark);
      RB(g, 0.032, 0.006, 0.04, M.glow, 0, -0.11, -0.24, 0.001);
      muzzle = 0.385;
      disp = [-0.0312, 0.025, -0.15];
      lh = { f: 0.24, y: -0.08, mode: 'vert' };
      break;
    }
    case 'shotgun': {
      my = 0.03;
      prof(g, [[-0.05, 0.03], [0, 0.06], [0.29, 0.06], [0.3, 0.045], [0.3, -0.035], [0.02, -0.035], [-0.05, -0.008]], 0.07, M.shell);
      prof(g, [[0.06, 0.045], [0.26, 0.045], [0.26, -0.02], [0.06, -0.02]], 0.0712, M.panel);
      prof(g, [[-0.05, 0.03], [-0.05, -0.008], [-0.14, -0.03], [-0.31, -0.06], [-0.34, -0.06], [-0.345, 0.045], [-0.16, 0.05]], 0.052, M.shell);
      RB(g, 0.055, 0.11, 0.024, M.dark, 0, -0.008, 0.355, 0.006);
      for (const s of [-1, 1]) RB(g, 0.002, 0.005, 0.18, M.glow, s * 0.0357, 0.035, -0.16, 0.001);
      CYf(g, 0.02, 0.02, 0.3, 0.74, M.metal, 0, my);
      prof(g, [[0.32, 0.044], [0.62, 0.044], [0.65, 0.053], [0.62, 0.063], [0.32, 0.063]], 0.032, M.shell);
      for (let i = 0; i < 6; i++) RB(g, 0.033, 0.003, 0.014, M.glow, 0, 0.054, -(0.35 + i * 0.045), 0.001);
      CYf(g, 0.016, 0.016, 0.3, 0.68, M.panel, 0, -0.012);
      RING(g, 0.0165, 0.0025, M.glow, 0, -0.012, 0.68);
      RING(g, 0.0205, 0.003, M.glow, 0, my, 0.74);
      const pump = grp(g);
      RB(pump, 0.066, 0.05, 0.15, M.dark, 0, -0.01, -0.5, 0.014);
      for (let i = 0; i < 5; i++) RB(pump, 0.068, 0.005, 0.008, M.panel, 0, -0.01, -(0.45 + i * 0.025), 0.002);
      anim.pump = { o: pump };
      for (let i = 0; i < 4; i++) {
        const sx = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.045, 12), M.shellR);
        sx.position.set(-0.04, 0.012, -(0.1 + i * 0.024));
        g.add(sx);
        const sb = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.012, 12), M.brass);
        sb.position.set(-0.04, -0.012, -(0.1 + i * 0.024));
        g.add(sb);
      }
      RB(g, 0.006, 0.055, 0.11, M.panel, -0.0365, 0.0, -0.136, 0.002);
      grip(g, [[0, -0.008], [0.05, -0.008], [0.032, -0.13], [-0.016, -0.135], [-0.03, -0.118]], 0.036);
      trigger(g, 0.07);
      muzzle = 0.745;
      disp = [-0.0362, 0.02, -0.22];
      eject = V3(0.045, 0.03, -0.12);
      lh = { f: 0.5, y: -0.035, parent: pump };
      break;
    }
    case 'sniper': {
      prof(g, [[-0.1, 0.03], [-0.02, 0.05], [0.46, 0.05], [0.5, 0.025], [0.5, -0.03], [0.12, -0.03], [0.07, -0.006], [-0.1, -0.006]], 0.066, M.shell);
      prof(g, [[0.16, 0.038], [0.44, 0.038], [0.46, 0.02], [0.46, -0.018], [0.16, -0.018]], 0.0672, M.panel);
      for (let i = 0; i < 6; i++) RB(g, 0.0685, 0.004, 0.018, M.glow, 0, 0.01, -(0.2 + i * 0.042), 0.001);
      prof(g, [[-0.1, 0.03], [-0.1, -0.006], [-0.17, -0.03], [-0.38, -0.07], [-0.41, -0.065], [-0.42, 0.045], [-0.31, 0.05], [-0.24, 0.072], [-0.12, 0.06]], 0.05, M.shell);
      prof(g, [[-0.2, 0], [-0.3, -0.035], [-0.33, -0.03], [-0.31, 0.02], [-0.22, 0.025]], 0.0505, M.dark);
      RB(g, 0.052, 0.12, 0.024, M.dark, 0, -0.01, 0.43, 0.006);
      CYf(g, 0.014, 0.014, 0.5, 0.9, M.metal, 0, my);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        RB(g, 0.004, 0.004, 0.3, M.dark, Math.cos(a) * 0.0135, my + Math.sin(a) * 0.0135, -0.7, 0.001);
      }
      RB(g, 0.038, 0.03, 0.07, M.panel, 0, my, -0.935, 0.006);
      for (let i = 0; i < 3; i++) RB(g, 0.04, 0.006, 0.009, M.dark, 0, my, -(0.915 + i * 0.02), 0.001);
      RING(g, 0.0145, 0.0025, M.glow, 0, my, 0.97);
      CYf(g, 0.02, 0.02, 0.04, 0.34, M.panel, 0, 0.1, 20);
      CYf(g, 0.02, 0.033, 0.34, 0.4, M.panel, 0, 0.1, 24);
      CYf(g, 0.033, 0.033, 0.4, 0.43, M.panel, 0, 0.1, 24);
      RING(g, 0.0335, 0.003, M.glow, 0, 0.1, 0.415);
      CYf(g, 0.027, 0.02, -0.04, 0.04, M.panel, 0, 0.1, 20);
      RING(g, 0.0275, 0.0025, M.glow, 0, 0.1, -0.035);
      const lf = new THREE.Mesh(new THREE.CircleGeometry(0.03, 24), M.lensF);
      lf.position.set(0, 0.1, -0.431);
      lf.rotation.y = Math.PI;
      g.add(lf);
      const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 16), M.metal);
      t1.position.set(0, 0.126, -0.19);
      g.add(t1);
      const t2 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.018, 16), M.metal);
      t2.position.set(0.026, 0.1, -0.19);
      t2.rotation.z = Math.PI / 2;
      g.add(t2);
      for (const f of [0.1, 0.28]) RB(g, 0.026, 0.04, 0.02, M.metal, 0, 0.068, -f, 0.003);
      const sb = grp(g, 0.0, 0.03, -0.04);
      RB(sb, 0.03, 0.008, 0.008, M.metal, 0.045, 0, 0, 0.002);
      const kn = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 10), M.metal);
      kn.position.set(0.063, 0, 0);
      sb.add(kn);
      RB(sb, 0.004, 0.004, 0.004, M.glow, 0.074, 0, 0, 0.001);
      anim.sbolt = { o: sb };
      const mag = grp(g);
      prof(mag, [[0.1, -0.03], [0.17, -0.03], [0.168, -0.1], [0.102, -0.1]], 0.044, M.dark);
      RB(mag, 0.0445, 0.006, 0.05, M.glow, 0, -0.09, -0.135, 0.001);
      anim.mag = { o: mag };
      for (const s of [-1, 1]) CYf(g, 0.004, 0.004, 0.55, 0.8, M.metal, s * 0.012, -0.022, 8);
      grip(g, [[0.0, -0.006], [0.05, -0.006], [0.04, -0.13], [-0.01, -0.135], [-0.02, -0.118]]);
      trigger(g, 0.075);
      muzzle = 0.97;
      disp = [-0.0342, 0.012, -0.3];
      lh = { f: 0.36, y: -0.03 };
      break;
    }
    case 'classic': {
      my = 0.016;
      const sl = grp(g);
      prof(sl, [[-0.03, 0.034], [0.165, 0.034], [0.178, 0.026], [0.178, 0.002], [-0.03, 0.002]], 0.034, M.shell);
      for (let i = 0; i < 5; i++) RB(sl, 0.0355, 0.022, 0.0028, M.panel, 0, 0.019, 0.022 - i * 0.008, 0.001);
      for (let i = 0; i < 3; i++) RB(sl, 0.0355, 0.016, 0.0028, M.panel, 0, 0.02, -(0.14 + i * 0.008), 0.001);
      for (const s of [-1, 1]) RB(sl, 0.002, 0.004, 0.09, M.glow, s * 0.0172, 0.026, -0.07, 0.001);
      RB(sl, 0.014, 0.008, 0.008, M.panel, 0, 0.039, 0.02, 0.002);
      RB(sl, 0.005, 0.008, 0.006, M.panel, 0, 0.039, -0.165, 0.002);
      RB(sl, 0.003, 0.003, 0.003, M.glow, 0, 0.043, -0.165, 0.001);
      RB(sl, 0.0006, 0.014, 0.032, M.dark, 0.0172, 0.022, -0.06, 0.0002);
      anim.slide = { o: sl, d: V3(0, 0, 0.032) };
      CYf(g, 0.0065, 0.0065, 0.17, 0.183, M.metal, 0, my);
      prof(g, [[-0.025, 0.004], [0.172, 0.004], [0.172, -0.016], [0.075, -0.016], [0.05, -0.03], [-0.02, -0.02]], 0.032, M.panel);
      RB(g, 0.033, 0.003, 0.05, M.glow, 0, -0.012, -0.13, 0.001);
      grip(g, [[-0.022, -0.008], [0.032, -0.008], [0.02, -0.112], [-0.032, -0.118], [-0.04, -0.1]]);
      trigger(g, 0.05);
      const mag = grp(g);
      RB(mag, 0.036, 0.012, 0.052, M.panel, 0, -0.12, 0.004, 0.004);
      RB(mag, 0.037, 0.003, 0.04, M.glow, 0, -0.113, 0.004, 0.001);
      anim.mag = { o: mag };
      muzzle = 0.19;
      eject = V3(0.025, 0.035, -0.06);
      lh = { mode: 'pistol' };
      break;
    }
    case 'sheriff': {
      my = 0.026;
      prof(g, [[-0.03, 0.042], [0.075, 0.042], [0.085, 0.004], [0.075, -0.02], [-0.025, -0.02]], 0.04, M.panel);
      prof(g, [[-0.02, 0.049], [0.07, 0.049], [0.076, 0.042], [-0.03, 0.042]], 0.036, M.shell);
      const drum = grp(g, 0, 0.012, -0.035);
      const dc = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.066, 12), M.metal);
      dc.rotation.x = Math.PI / 2;
      drum.add(dc);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        RB(drum, 0.01, 0.01, 0.06, M.dark, Math.cos(a) * 0.032, Math.sin(a) * 0.032, 0, 0.003);
      }
      const dr = new THREE.Mesh(new THREE.TorusGeometry(0.0345, 0.0022, 6, 24), M.glow);
      dr.position.z = -0.03;
      drum.add(dr);
      anim.drum = { o: drum, a: 0, to: 0 };
      prof(g, [[0.075, 0.05], [0.27, 0.05], [0.28, 0.042], [0.28, 0.004], [0.085, 0.004]], 0.032, M.shell);
      for (let i = 0; i < 5; i++) RB(g, 0.012, 0.003, 0.022, M.glow, 0, 0.052, -(0.11 + i * 0.035), 0.001);
      for (const s of [-1, 1]) RB(g, 0.002, 0.004, 0.15, M.glow, s * 0.0162, 0.028, -0.18, 0.001);
      CYf(g, 0.008, 0.008, 0.272, 0.284, M.dark, 0, my);
      CYf(g, 0.004, 0.004, 0.09, 0.22, M.metal, 0, -0.004, 8);
      const hm = grp(g, 0, 0.04, 0.028);
      RB(hm, 0.01, 0.03, 0.014, M.metal, 0, 0.014, 0, 0.003);
      anim.hammer = { o: hm };
      grip(g, [[-0.028, -0.012], [0.022, -0.016], [0.002, -0.115], [-0.045, -0.115], [-0.055, -0.095]], 0.036);
      RB(g, 0.0368, 0.012, 0.012, M.glow, 0, -0.062, 0.025, 0.002);
      trigger(g, 0.045);
      muzzle = 0.285;
      eject = null;
      lh = { mode: 'pistol' };
      break;
    }
  }
  const full: Partial<Record<AnimKey, AnimPart>> = {};
  for (const k of Object.keys(anim) as AnimKey[]) {
    const a = anim[k]!;
    full[k] = { ...a, base: a.o.position.clone(), rot: a.o.rotation.clone() };
  }
  return { g, muzzle, my, disp, eject, lh, anim: full };
}

// 腕:dir方向に伸びるグループを作り、袖・アーマー・光るラインを付ける
function arm(parent: THREE.Object3D, from: THREE.Vector3, dir: THREE.Vector3, len: number) {
  const a = new THREE.Group();
  a.position.copy(from);
  a.quaternion.setFromUnitVectors(V3(0, 1, 0), dir.clone().normalize());
  parent.add(a);
  const c = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.033, len, 16), GM.sleeve);
  c.position.y = len / 2;
  a.add(c);
  RB(a, 0.07, 0.03, 0.074, GM.panel, 0, 0.015, 0, 0.01);
  RB(a, 0.072, 0.004, 0.076, GM.glow, 0, 0.032, 0, 0.002);
  RB(a, 0.03, 0.2, 0.05, GM.armor, 0.03, 0.16, 0, 0.012, 0, 0, 0.05);
  RB(a, 0.004, 0.12, 0.006, GM.glow, 0.046, 0.16, 0.0, 0.001, 0, 0, 0.05);
  RB(a, 0.086, 0.012, 0.086, GM.dark, 0, 0.28, 0, 0.004);
  return a;
}
export function addHands(info: GunInfo) {
  const M = GM;
  const g = info.g;
  // 右手:グリップを握り、人差し指はトリガーへ
  const rh = grp(g, 0, -0.01, -0.025);
  rh.rotation.x = -0.32;
  RB(rh, 0.022, 0.085, 0.06, M.glove, 0.03, -0.05, 0, 0.009);
  RB(rh, 0.06, 0.085, 0.022, M.glove, 0.008, -0.05, 0.036, 0.009);
  RB(rh, 0.016, 0.017, 0.05, M.glove, 0.014, -0.016, -0.045, 0.007);
  for (let i = 0; i < 3; i++) {
    const y = -0.044 - i * 0.023;
    RB(rh, 0.05, 0.02, 0.022, M.glove, 0, y, -0.038, 0.008);
    RB(rh, 0.016, 0.019, 0.03, M.glove, -0.026, y, -0.022, 0.007);
  }
  RB(rh, 0.016, 0.018, 0.055, M.glove, -0.028, 0.006, -0.035, 0.007, 0, 0.1);
  RB(rh, 0.007, 0.05, 0.045, M.armor, 0.043, -0.045, -0.005, 0.003);
  RB(rh, 0.008, 0.004, 0.03, M.glow, 0.044, -0.028, -0.005, 0.001);
  arm(rh, V3(0.02, -0.095, 0.03), V3(0.2, -0.75, 0.62), 0.5);
  const L = info.lh;
  if (L?.mode === 'none') return;
  if (L && !L.mode) {
    // 左手:ハンドガードを下から支える
    const lh = grp(L.parent || g, 0, L.y, -L.f!);
    RB(lh, 0.07, 0.022, 0.075, M.glove, 0, -0.012, 0, 0.009);
    for (let i = 0; i < 4; i++) RB(lh, 0.016, 0.045, 0.017, M.glove, -0.035, 0.01, -0.03 + i * 0.02, 0.007);
    RB(lh, 0.016, 0.02, 0.06, M.glove, 0.033, 0.006, 0.0, 0.007);
    RB(lh, 0.006, 0.03, 0.07, M.armor, -0.045, -0.002, 0, 0.003);
    arm(lh, V3(-0.012, -0.022, 0.03), V3(-0.5, -0.55, 0.66), 0.55);
  } else if (L && L.mode === 'vert') {
    const lh = grp(g, 0, L.y, -L.f!);
    RB(lh, 0.02, 0.075, 0.05, M.glove, -0.026, 0, 0.005, 0.008);
    for (let i = 0; i < 4; i++) RB(lh, 0.046, 0.017, 0.02, M.glove, -0.004, 0.025 - i * 0.019, -0.028, 0.007);
    RB(lh, 0.016, 0.018, 0.045, M.glove, 0.022, 0.03, -0.01, 0.007);
    RB(lh, 0.006, 0.05, 0.04, M.armor, -0.038, 0, 0.005, 0.003);
    arm(lh, V3(-0.03, -0.03, 0.02), V3(-0.5, -0.5, 0.7), 0.55);
  } else {
    // 両手で拳銃を包む
    const lh = grp(g, 0, -0.01, -0.025);
    lh.rotation.x = -0.32;
    RB(lh, 0.022, 0.08, 0.062, M.glove, -0.032, -0.055, -0.005, 0.009);
    for (let i = 0; i < 3; i++) RB(lh, 0.03, 0.02, 0.022, M.glove, -0.016, -0.05 - i * 0.022, -0.056, 0.008);
    RB(lh, 0.015, 0.016, 0.05, M.glove, -0.03, 0.0, -0.05, 0.007, 0, -0.1);
    RB(lh, 0.006, 0.045, 0.045, M.armor, -0.046, -0.05, -0.005, 0.003);
    arm(lh, V3(-0.035, -0.095, 0.02), V3(-0.6, -0.6, 0.55), 0.5);
  }
}

/**
 * ナイフ(試作にないので、試作の材質と輪郭の作り方で新しく作った)。刃は f の正の向き(画面奥)。
 */
// prettier-ignore
function buildKnife(): GunInfo {
  const g = new THREE.Group();
  const M = GM;
  // 刃:輪郭を押し出す
  prof(g, [[0.03, 0.012], [0.21, 0.012], [0.27, 0.0], [0.21, -0.016], [0.03, -0.016]], 0.006, M.metal, 0, 0.0012);
  // 刃の背の光るライン
  RB(g, 0.0075, 0.003, 0.17, M.glow, 0, 0.011, -0.12, 0.001);
  // つば
  RB(g, 0.022, 0.05, 0.012, M.panel, 0, -0.002, -0.028, 0.003);
  // 柄
  prof(g, [[-0.09, 0.012], [0.025, 0.012], [0.025, -0.018], [-0.09, -0.02], [-0.1, -0.004]], 0.026, M.dark);
  for (let i = 0; i < 3; i++) RB(g, 0.028, 0.004, 0.012, M.panel, 0, -0.003, 0.02 + i * 0.028, 0.001);
  RB(g, 0.028, 0.008, 0.008, M.glow, 0, -0.003, 0.098, 0.002);
  // 右手で握れる高さへ下げる
  for (const c of g.children) c.position.y -= 0.045;
  return { g, muzzle: 0.27, my: 0, disp: null, eject: null, lh: { mode: 'none' }, anim: {} };
}

/** 投げ物:筒に色の帯(スモークはシアン、フラッシュは黄色)とピン */
// prettier-ignore
function buildGrenade(kind: 'smoke' | 'flash'): GunInfo {
  const g = new THREE.Group();
  const M = GM;
  const band = kind === 'smoke' ? M.glow : M.warn;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.11, 20), kind === 'smoke' ? M.panel : M.shell);
  body.position.set(0, 0.03, -0.02);
  g.add(body);
  for (const y of [-0.005, 0.065]) {
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.0305, 0.0305, 0.008, 20), band);
    r.position.set(0, y, -0.02);
    g.add(r);
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.022, 16), M.metal);
  cap.position.set(0, 0.096, -0.02);
  g.add(cap);
  RB(g, 0.008, 0.06, 0.014, M.metal, 0.024, 0.06, -0.02, 0.003, 0, 0, -0.25);
  const pin = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0025, 6, 18), M.metal);
  pin.position.set(-0.022, 0.1, -0.02);
  pin.rotation.y = Math.PI / 2;
  g.add(pin);
  for (const c of g.children) c.position.y -= 0.07;
  return { g, muzzle: 0.1, my: 0.03, disp: null, eject: null, lh: { mode: 'none' }, anim: {} };
}

/** 手に持てるものの見た目(銃・ナイフ・投げ物) */
export function buildItem(id: ItemId): GunInfo {
  if (id === 'knife') return buildKnife();
  if (id === 'smoke' || id === 'flash') return buildGrenade(id);
  return buildGun(id);
}

/* ---------- 手元のシーン ---------- */
const vm = new THREE.Group();
vmScene.add(vm);
/** 手元の武器の位置 [x, y, z, 内向きの角度] */
export const VMB: Record<1 | 2 | 3 | 4, readonly [number, number, number, number]> = {
  1: [0.16, -0.17, -0.62, 0.08],
  2: [0.12, -0.13, -0.52, 0.06],
  // ナイフと投げ物(仕様になし)
  3: [0.14, -0.15, -0.42, 0.12],
  4: [0.13, -0.16, -0.4, 0.1],
};
const vmbFor = (id: ItemId | null) =>
  id === 'knife' ? VMB[3] : id === 'smoke' || id === 'flash' ? VMB[4] : VMB[id ? WEAPONS[id].slot : 2];
vmScene.add(new THREE.HemisphereLight(0x8fbfff, 0x1a1030, 1.4));
{
  const vmKey = new THREE.DirectionalLight(0xffffff, 2.2);
  vmKey.position.set(1.5, 2, 0.5);
  vmScene.add(vmKey);
  const vmRim = new THREE.DirectionalLight(0x2ee6ff, 2.4);
  vmRim.position.set(-2, 1, -1.5);
  vmScene.add(vmRim);
  const vmRim2 = new THREE.DirectionalLight(0xff3aa8, 1.4);
  vmRim2.position.set(2, 0.5, -2);
  vmScene.add(vmRim2);
}
const vmFlashL = new THREE.PointLight(0xffb060, 0, 2, 2);
vmScene.add(vmFlashL);
const flash = new THREE.Group();
for (const r of [
  [0, 0, 0],
  [0, Math.PI / 2, 0],
  [Math.PI / 2, 0, 0],
] as const) {
  const p = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: starTex,
      color: HDR(4, 2.2, 0.9),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  p.rotation.set(r[0], r[1], r[2]);
  if (r[0] || r[1]) p.scale.set(0.6, 1.6, 1);
  flash.add(p);
}
const dispC = mkCanvas(128, 64);
const dispG = ctx2d(dispC);
const dispT = toTex(dispC, false);
const dispMat = new THREE.MeshBasicMaterial({ map: dispT, color: HDR(1.6, 1.6, 1.6) });
let gunInfo: GunInfo | null = null;
let shownId: ItemId | null = null;
let dispVal = -1;

function drawDisp(n: number, max: number) {
  dispG.fillStyle = '#020610';
  dispG.fillRect(0, 0, 128, 64);
  dispG.strokeStyle = 'rgba(95,240,255,.5)';
  dispG.lineWidth = 3;
  dispG.strokeRect(3, 3, 122, 58);
  dispG.fillStyle = n / max < 0.3 ? '#ff8a2a' : '#5ff0ff';
  dispG.font = '700 42px "Chakra Petch", sans-serif';
  dispG.textAlign = 'center';
  dispG.textBaseline = 'middle';
  dispG.fillText(String(n).padStart(2, '0'), 64, 34);
  dispT.needsUpdate = true;
}

export function buildVM() {
  vm.traverse((o) => {
    if (o instanceof THREE.Mesh && o.parent !== flash) o.geometry.dispose();
  });
  vm.clear();
  const id = heldItem(sim()) ?? 'classic';
  const info = buildItem(id);
  vm.add(info.g);
  addHands(info);
  if (info.disp) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.025), dispMat);
    d.position.set(...info.disp);
    d.rotation.y = -Math.PI / 2;
    info.g.add(d);
  }
  if (id !== 'knife' && id !== 'smoke' && id !== 'flash') {
    flash.position.set(0, info.my, -info.muzzle - 0.05);
    flash.scale.setScalar(WEAPONS[id].slot === 2 ? 0.14 : id === 'shotgun' || id === 'sniper' ? 0.3 : 0.2);
    info.g.add(flash);
  }
  gunInfo = info;
  shownId = id;
  dispVal = -1;
  G.fireT = 9;
}

/** 撃った瞬間の手元の演出 */
export function onFireVM() {
  if (gunInfo?.anim.drum) gunInfo.anim.drum.to! -= Math.PI / 3;
  flash.rotation.z = rnd(0, 6.28);
  flash.children[0]!.scale.setScalar(rnd(0.8, 1.2));
  if (gunInfo?.eject) {
    vm.updateMatrixWorld(true);
    const p = gunInfo.eject.clone();
    gunInfo.g.localToWorld(p);
    addCasing(p, GM.brass);
  }
}

// 可動部:撃つとスライドやボルトが動き、リロードでマガジンが抜けて入る
function animGun(dt: number) {
  G.fireT += dt;
  if (!gunInfo || !isGun(shownId)) return;
  const a = gunInfo.anim;
  const id = wid();
  const w = WEAPONS[id];
  const fireT = G.fireT;
  const kick = Math.max(0, 1 - fireT / Math.min(0.075, 0.7 / w.rate));
  const s = sim();
  const ammo = ammoOf(s);
  const rf = s.reloading > 0 ? 1 - s.reloading / w.reload : -1;
  const pull = rf > 0.82 && rf < 0.97 ? Math.sin(((rf - 0.82) / 0.15) * Math.PI) : 0;
  if (a.bolt) a.bolt.o.position.copy(a.bolt.base).addScaledVector(a.bolt.d!, Math.max(kick, pull * 1.4));
  if (a.slide) {
    const locked = ammo === 0 && s.reloading <= 0;
    const back = rf >= 0 ? (rf < 0.88 ? 1 : 1 - (rf - 0.88) / 0.12) : 0;
    a.slide.o.position
      .copy(a.slide.base)
      .addScaledVector(a.slide.d!, locked ? 1 : Math.max(kick, ammo === 0 ? back : 0));
  }
  if (a.pump) {
    let p = fireT > 0.1 && fireT < 0.46 ? Math.sin(((fireT - 0.1) / 0.36) * Math.PI) : 0;
    p = Math.max(p, pull);
    a.pump.o.position.copy(a.pump.base);
    a.pump.o.position.z += 0.07 * p;
  }
  if (a.sbolt) {
    const p = fireT > 0.2 && fireT < 0.95 ? Math.sin(((fireT - 0.2) / 0.75) * Math.PI) : 0;
    const up = clamp(p * 3, 0, 1);
    a.sbolt.o.position.copy(a.sbolt.base);
    a.sbolt.o.position.z += 0.06 * clamp(p * 1.6 - 0.4, 0, 1);
    a.sbolt.o.rotation.z = up * 0.9;
  }
  if (a.drum) {
    a.drum.a! += (a.drum.to! - a.drum.a!) * Math.min(1, dt * 30);
    a.drum.o.rotation.z = a.drum.a!;
    const s = rf >= 0 ? (rf < 0.15 ? rf / 0.15 : rf > 0.85 ? (1 - rf) / 0.15 : 1) : 0;
    a.drum.o.position.copy(a.drum.base);
    a.drum.o.position.x -= 0.05 * s;
    a.drum.o.position.y -= 0.012 * s;
  }
  if (a.hammer)
    a.hammer.o.rotation.x = fireT < 0.12 ? 0 : fireT < 0.4 ? (-0.7 * (fireT - 0.12)) / 0.28 : -0.7;
  if (a.mag) {
    let dy = 0;
    let vis = true;
    if (rf >= 0) {
      if (rf > 0.1 && rf < 0.3) dy = (-(rf - 0.1) / 0.2) * 0.32;
      else if (rf >= 0.3 && rf < 0.6) {
        dy = -0.32;
        vis = false;
      } else if (rf >= 0.6 && rf < 0.78) dy = -0.32 * (1 - (rf - 0.6) / 0.18);
    }
    a.mag.o.position.copy(a.mag.base);
    a.mag.o.position.y += dy;
    a.mag.o.position.z -= dy * 0.2;
    a.mag.o.visible = vis;
  }
}

/** 毎フレーム:揺れ・反動・持ち替え・リロードの姿勢と可動部 */
const isGun = (id: ItemId | null): id is WeaponId =>
  !!id && id !== 'knife' && id !== 'smoke' && id !== 'flash';

export function updateViewmodel(dt: number) {
  // 持っているものが変わったら(持ち替え・購入・投げた・サーバーの訂正)作り直す
  const held = heldItem(sim()) ?? 'classic';
  if (held !== shownId) buildVM();
  const gun = isGun(held);
  const w = curWeapon();
  const m = sim();
  const hs = Math.hypot(m.vx, m.vz);
  if (m.ground) G.bobT += dt * hs * 1.6;
  G.vmKick = Math.max(0, G.vmKick - dt * 9);
  G.swayX *= Math.exp(-dt * 8);
  G.swayY *= Math.exp(-dt * 8);
  const rl =
    gun && m.reloading > 0 ? Math.sin(clamp((w.reload - m.reloading) / w.reload, 0, 1) * Math.PI) : 0;
  const swapMax = gun ? w.swap : 0.4;
  const sw = m.swapT > 0 ? Math.min(1, m.swapT / swapMax) : 0;
  const bob = Math.min(1, hs / 4);
  const br = Math.sin(G.time * 1.6) * 0.002;
  const base = vmbFor(held);
  // ナイフを振る:右上から左下へ払う(0.3秒)。投げ物は前へ突き出す
  const swing = held === 'knife' && G.fireT < 0.3 ? Math.sin((G.fireT / 0.3) * Math.PI) : 0;
  const toss = G.throwT > 0 ? Math.sin((1 - G.throwT / 0.35) * Math.PI) : 0;
  G.throwT = Math.max(0, G.throwT - dt);
  vm.position.set(
    base[0] + Math.sin(G.bobT) * 0.009 * bob + G.swayX,
    base[1] +
      Math.abs(Math.cos(G.bobT)) * 0.009 * bob +
      br +
      G.swayY -
      rl * 0.1 -
      sw * 0.3 -
      m.cr * 0.01 -
      toss * 0.08,
    base[2] + G.vmKick * 0.055 - swing * 0.12 - toss * 0.15,
  );
  vm.rotation.set(
    0.025 + G.vmKick * 0.1 + rl * 0.5 + G.swayY * 2 - swing * 0.6 + toss * 0.4,
    base[3] + G.swayX * 2 + swing * 0.9,
    -rl * 0.35 + swing * 0.5,
  );
  G.flashT -= dt;
  flash.visible = G.flashT > 0;
  vmFlashL.intensity = G.flashT > 0 ? 6 : 0;
  if (gunInfo) vmFlashL.position.set(base[0], base[1] + 0.05, base[2] - gunInfo.muzzle);
  animGun(dt);
  const n = ammoOf(m);
  if (gun && n !== dispVal) {
    dispVal = n;
    drawDisp(n, w.mag);
  }
}
