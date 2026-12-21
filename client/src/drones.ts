/**
 * 訓練ドローン(試作の的)。フェーズ2で他プレイヤーの体として流用する。
 * 当たり判定の形は shared/src/hitbox.ts。
 */
import * as THREE from 'three';
import { rayHitbox, type HitPart, type Vec3 } from '@nova/shared';
import { addDebris, ringFx, sparks, sprite } from './fx.ts';
import { scene } from './render.ts';
import { player } from './state.ts';
import { ctx2d, glow, mkCanvas, toTex } from './textures.ts';
import { HDR, clamp, rnd } from './util.ts';
import { kLight } from './world.ts';

// [x, z, 動く向きx, 動く向きz, 振れ幅, 速さ]
// prettier-ignore
const TGT: readonly (readonly [number, number, number, number, number, number])[] = [
  [-20, -12, 0, 0, 0, 0], [-25, -6, 1, 0, 2, 1.6], [0, -16, 1, 0, 2.5, 1.2], [22, -19, 0, 0, 0, 0], [19, 4, 1, 0, 3, 1.4],
  [-16.5, 11.5, 0, 0, 0, 0], [0, 0, 1, 0, 3, 2], [25, -14, 0, 1, 2, 1.3], [0, -27, 0, 0, 0, 0],
];
// prettier-ignore
const armorBase = new THREE.MeshStandardMaterial({ color: 0x3a4258, metalness: 0.85, roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 0 });
const jointMat = new THREE.MeshStandardMaterial({ color: 0x0f121a, metalness: 0.6, roughness: 0.55 });
const eyeBase = new THREE.MeshBasicMaterial({ color: HDR(4, 1.3, 0.25) });
const DG = {
  torus: new THREE.TorusGeometry(0.34, 0.025, 8, 40),
  disc: new THREE.CylinderGeometry(0.24, 0.3, 0.07, 24),
  thigh: new THREE.CapsuleGeometry(0.07, 0.3, 4, 10),
  shin: new THREE.CapsuleGeometry(0.06, 0.28, 4, 10),
  knee: new THREE.SphereGeometry(0.07, 12, 10),
  pelvis: new THREE.BoxGeometry(0.32, 0.14, 0.2),
  abd: new THREE.CylinderGeometry(0.12, 0.15, 0.16, 14),
  torso: new THREE.BoxGeometry(0.46, 0.42, 0.27),
  plate: new THREE.BoxGeometry(0.36, 0.2, 0.04),
  core: new THREE.CylinderGeometry(0.065, 0.065, 0.03, 20),
  shoulder: new THREE.SphereGeometry(0.11, 14, 12),
  arm: new THREE.CapsuleGeometry(0.055, 0.34, 4, 10),
  hand: new THREE.SphereGeometry(0.055, 10, 8),
  neck: new THREE.CylinderGeometry(0.05, 0.06, 0.09, 10),
  helm: new THREE.SphereGeometry(0.165, 22, 16),
  visor: new THREE.BoxGeometry(0.24, 0.055, 0.05),
  ant: new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6),
  tip: new THREE.SphereGeometry(0.02, 8, 6),
};

export interface Drone {
  root: THREE.Group;
  body: THREE.Group;
  armor: THREE.MeshStandardMaterial;
  eye: THREE.MeshBasicMaterial;
  hp: number;
  dead: number;
  spawn: number;
  flash: number;
  x: number;
  z: number;
  ax: number;
  az: number;
  range: number;
  sp: number;
  ph: number;
  bar: THREE.Sprite;
  hpG: CanvasRenderingContext2D;
  hpT: THREE.CanvasTexture;
}

/** ドローンの体(見た目だけ)を作る */
export function buildDroneBody(armor: THREE.Material, eye: THREE.Material) {
  const body = new THREE.Group();
  const M = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    px: number,
    py: number,
    pz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    m.rotation.set(rx, ry, rz);
    body.add(m);
    return m;
  };
  M(DG.torus, eye, 0, 0.07, 0, Math.PI / 2);
  M(DG.disc, jointMat, 0, 0.1, 0);
  for (const s of [-1, 1]) {
    M(DG.thigh, armor, s * 0.11, 0.64, 0);
    M(DG.knee, jointMat, s * 0.11, 0.45, 0.02);
    M(DG.shin, armor, s * 0.11, 0.27, 0);
    M(DG.shoulder, armor, s * 0.29, 1.29, 0);
    M(DG.arm, armor, s * 0.33, 1.03, 0, 0, 0, s * 0.12);
    M(DG.hand, jointMat, s * 0.36, 0.8, 0);
  }
  M(DG.pelvis, armor, 0, 0.87, 0);
  M(DG.abd, jointMat, 0, 0.97, 0);
  M(DG.torso, armor, 0, 1.15, 0);
  M(DG.plate, jointMat, 0, 1.19, 0.14);
  M(DG.core, eye, 0, 1.19, 0.165, Math.PI / 2);
  M(DG.neck, jointMat, 0, 1.4, 0);
  const helm = M(DG.helm, armor, 0, 1.62, 0);
  helm.scale.set(1, 1.05, 1.05);
  M(DG.visor, eye, 0, 1.63, 0.14);
  M(DG.ant, jointMat, 0.09, 1.82, -0.03);
  M(DG.tip, eye, 0.09, 1.9, -0.03);
  return body;
}

export const drones: Drone[] = [];
for (const [x, z, ax, az, range, sp] of TGT) {
  const root = new THREE.Group();
  const armor = armorBase.clone();
  const eye = eyeBase.clone();
  const body = buildDroneBody(armor, eye);
  root.add(body);
  const c = mkCanvas(128, 20);
  const hpT = toTex(c, false);
  const bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: hpT, transparent: true, depthWrite: false }));
  bar.scale.set(0.7, 0.11, 1);
  bar.position.y = 2.1;
  bar.visible = false;
  root.add(bar);
  root.position.set(x, 0, z);
  scene.add(root);
  drones.push({
    root,
    body,
    armor,
    eye,
    hp: 100,
    dead: 0,
    spawn: 0,
    flash: 0,
    x,
    z,
    ax,
    az,
    range,
    sp,
    ph: Math.random() * 6.28,
    bar,
    hpG: ctx2d(c),
    hpT,
  });
}

function drawHp(t: Drone) {
  const g = t.hpG;
  const f = clamp(t.hp / 100, 0, 1);
  g.clearRect(0, 0, 128, 20);
  g.fillStyle = 'rgba(5,8,18,.8)';
  g.fillRect(0, 0, 128, 20);
  g.fillStyle = '#ff8a2a';
  g.fillRect(3, 3, 122 * f, 14);
  g.fillStyle = 'rgba(0,0,0,.5)';
  for (let i = 1; i < 10; i++) g.fillRect(3 + i * 12.2, 3, 2, 14);
  t.hpT.needsUpdate = true;
}

/** 撃てるドローンの中で、レイにいちばん近く当たるもの */
export function raycastDrones(
  o: Vec3,
  d: Vec3,
  far: number,
): { drone: Drone; t: number; part: HitPart } | null {
  let best: { drone: Drone; t: number; part: HitPart } | null = null;
  for (const drone of drones) {
    if (drone.dead || drone.spawn) continue;
    const h = rayHitbox(o, d, drone.root.position, best ? best.t : far);
    if (h && (!best || h.t < best.t)) best = { drone, t: h.t, part: h.part };
  }
  return best;
}

function shatter(t: Drone) {
  t.body.updateMatrixWorld(true);
  const c = t.root.position.clone().setY(1);
  t.body.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mat = (o.material as THREE.Material).clone();
    mat.transparent = true;
    const m = new THREE.Mesh(o.geometry, mat);
    o.getWorldPosition(m.position);
    o.getWorldQuaternion(m.quaternion);
    o.getWorldScale(m.scale);
    const v = m.position.clone().sub(c).setY(0).normalize().multiplyScalar(rnd(1.5, 4));
    v.y = rnd(2, 5.5);
    addDebris(m, v);
  });
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.8, 1, 48),
    new THREE.MeshBasicMaterial({
      color: HDR(4, 1.4, 0.3),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.copy(t.root.position).setY(0.06);
  ringFx(ring, 0.45, 0.3, 9);
  sprite(c, glow, HDR(5, 2, 0.6), 2.5, 0.25, 1.6);
  sparks.emit(c, 70, HDR(4, 1.6, 0.4), 7, null, 2);
  kLight.position.copy(c);
  kLight.intensity = 60;
}

/** ダメージを与える。倒したら true */
export function damageDrone(
  t: Drone,
  dmg: number,
  at: THREE.Vector3,
  head: boolean,
  dir: THREE.Vector3,
): boolean {
  t.hp -= dmg;
  t.flash = 0.08;
  sparks.emit(at, head ? 14 : 8, head ? HDR(4, 3, 0.8) : HDR(4, 1.4, 0.3), 3.5, dir.clone().negate(), 0.5);
  if (t.hp <= 0) {
    t.dead = 2.6;
    t.root.visible = false;
    shatter(t);
    return true;
  }
  t.bar.visible = true;
  drawHp(t);
  return false;
}

export function updateDrones(dt: number, time: number) {
  const P = player.move;
  for (const t of drones) {
    if (t.dead > 0) {
      t.dead -= dt;
      if (t.dead <= 0) {
        t.dead = 0;
        t.hp = 100;
        t.spawn = 0.6;
        t.root.visible = true;
        t.bar.visible = false;
        sparks.emit(t.root.position.clone().setY(1), 30, HDR(0.4, 2.5, 3.5), 2, null, 1.5);
      }
      continue;
    }
    const o = t.range ? Math.sin(time * t.sp + t.ph) * t.range : 0;
    t.root.position.set(t.x + t.ax * o, 0, t.z + t.az * o);
    t.root.rotation.y = Math.atan2(P.x - t.root.position.x, P.z - t.root.position.z);
    t.body.position.y = 0.08 + Math.sin(time * 2.4 + t.ph) * 0.04;
    if (t.spawn > 0) {
      t.spawn = Math.max(0, t.spawn - dt);
      const k = 1 - t.spawn / 0.6;
      t.body.scale.set(1, Math.max(0.01, 1 - (1 - k) ** 3), 1);
      t.armor.emissiveIntensity = (1 - k) * 2;
      t.armor.emissive.setHex(0x2ee6ff);
    } else if (t.flash > 0) {
      t.flash -= dt;
      t.armor.emissive.setHex(0xffffff);
      t.armor.emissiveIntensity = t.flash > 0 ? 1.6 : 0;
    } else t.armor.emissiveIntensity = 0;
    t.eye.color.setRGB(4 + Math.sin(time * 6 + t.ph) * 0.8, 1.3, 0.25);
  }
}
