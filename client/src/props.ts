/**
 * 床に落ちている武器と、装置(落ちている・設置された)の表示。爆発と解除の演出もここ。
 * 試作に装置のモデルはないので、試作の材質(GM)と光の色で小さく作った。
 */
import * as THREE from 'three';
import { TERMINAL_POS, UTILITY, clearedDensity, weaponAt } from '@nova/shared';
import { S, at } from './audio.ts';
import { ringFx, sparks, sprite } from './fx.ts';
import { cam, scene } from './render.ts';
import { G, world, type DropView } from './state.ts';
import { glow } from './textures.ts';
import { HDR } from './util.ts';
import { GM, buildGun, buildItem } from './viewmodel.ts';
import { kLight } from './world.ts';

/* ---------- 落ちている武器 ---------- */
const drops = new Map<string, { g: THREE.Group; d: DropView; ph: number }>();

export function addDrop(id: string, d: DropView) {
  const wid = weaponAt(d.w);
  if (!wid) return;
  const g = new THREE.Group();
  const gun = buildGun(wid).g;
  // 横に寝かせて置く
  gun.rotation.z = Math.PI / 2;
  g.add(gun);
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow,
      color: HDR(0.3, 1.4, 1.8),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  halo.scale.setScalar(0.9);
  g.add(halo);
  g.position.set(d.x, d.y + 0.12, d.z);
  scene.add(g);
  drops.set(id, { g, d, ph: Math.random() * 6 });
}

export function removeDrop(id: string) {
  const e = drops.get(id);
  if (!e) return;
  scene.remove(e.g);
  e.g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
  drops.delete(id);
}

export function clearDrops() {
  for (const id of [...drops.keys()]) removeDrop(id);
}

/* ---------- 装置 ---------- */
const device = new THREE.Group();
{
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.24), GM.panel);
  body.position.y = 0.08;
  device.add(body);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 0.18), GM.dark);
  top.position.y = 0.17;
  device.add(top);
  for (const s of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.345, 0.012, 0.012), GM.warn);
    strip.position.set(0, 0.11, s * 0.115);
    device.add(strip);
  }
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 16), GM.metal);
  cyl.position.set(0.09, 0.2, 0);
  device.add(cyl);
}
const devLight = new THREE.Mesh(
  new THREE.SphereGeometry(0.03, 10, 8),
  new THREE.MeshBasicMaterial({ color: HDR(4, 0.6, 0.2) }),
);
devLight.position.set(-0.08, 0.19, 0);
device.add(devLight);
const devGlow = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: glow,
    color: HDR(3, 0.5, 0.2),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }),
);
devGlow.position.copy(devLight.position);
devGlow.scale.setScalar(0.5);
device.add(devGlow);
const devPL = new THREE.PointLight(0xff5a2a, 0, 4, 2);
devPL.position.y = 0.3;
device.add(devPL);
device.visible = false;
scene.add(device);

/* ---------- 中央の端末(床の円盤と、低い光。体も弾も通り抜ける) ---------- */
// 敵(黄)・味方(シアン)・設置場所(シアンと桃)・装置(橙)と見間違えないよう、緑にする
const terminal = new THREE.Group();
const TERM_GREEN = HDR(0.08, 1.5, 0.4);
const termMat = () =>
  new THREE.MeshBasicMaterial({ color: TERM_GREEN, transparent: true, side: THREE.DoubleSide });
const termRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 40), termMat());
termRing.rotation.x = -Math.PI / 2;
termRing.position.y = 0.03;
const termCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), termMat());
termCore.material.wireframe = true;
const termBase = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 0.07, 24), GM.panel);
termBase.position.y = 0.035;
// 使える間だけの、床から低く広がる光(遠くからでもわかるように)
const termGlow = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: glow,
    color: TERM_GREEN,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }),
);
termGlow.position.y = 0.4;
termGlow.scale.set(2.2, 1.2, 1);
terminal.add(termRing, termCore, termBase, termGlow);
terminal.position.set(TERMINAL_POS.x, 0, TERMINAL_POS.z);
terminal.visible = false;
scene.add(terminal);

let lastTerminal = '';
function updateTerminal(time: number) {
  const st = world.round?.terminal ?? '';
  if (st === 'ready' && lastTerminal === 'closed') at(TERMINAL_POS, 14, () => S.terminalReady());
  lastTerminal = st;
  terminal.visible = st !== '';
  const ready = st === 'ready';
  termRing.material.opacity = ready ? 0.75 + 0.2 * Math.sin(time * 3) : 0.15;
  termCore.visible = termGlow.visible = ready;
  termCore.position.y = 0.55 + Math.sin(time * 1.6) * 0.05;
  termCore.rotation.y = time;
}

let lastStatus = '';
let beepT = 0;

function explode(x: number, y: number, z: number) {
  const c = new THREE.Vector3(x, y + 1, z);
  sprite(c, glow, HDR(4, 1.6, 0.5), 6, 0.55, 2);
  sparks.emit(c, 220, HDR(4, 1.6, 0.4), 14, null, 4);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.8, 1, 64),
    new THREE.MeshBasicMaterial({
      color: HDR(4, 1.4, 0.3),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, y + 0.08, z);
  ringFx(ring, 0.9, 0.5, 30);
  kLight.position.copy(c);
  kLight.intensity = 200;
  const dist = cam.position.distanceTo(c);
  G.shake += Math.max(0.02, 0.25 - dist * 0.006);
  S.boom(Math.max(0.3, Math.min(1, 20 / Math.max(1, dist))));
}

export function updateProps(dt: number, time: number) {
  for (const e of drops.values()) {
    e.g.position.y = e.d.y + 0.12 + Math.sin(time * 2 + e.ph) * 0.03;
    e.g.rotation.y += dt * 0.6;
  }
  updateTerminal(time);
  const d = world.device;
  const status = d?.status ?? 'none';
  if (d && status !== lastStatus) {
    if (status === 'exploded') explode(d.x, d.y, d.z);
    if (status === 'defused') {
      sparks.emit(new THREE.Vector3(d.x, d.y + 0.3, d.z), 40, HDR(0.4, 2.5, 3.5), 2, null, 1.5);
      S.defused();
    }
    if (status === 'planted') beepT = 0;
    lastStatus = status;
  }
  device.visible = !!d && (status === 'dropped' || status === 'planted' || status === 'defused');
  if (!d || !device.visible) return;
  device.position.set(d.x, d.y, d.z);
  if (status === 'planted') {
    // 残り時間が減るほど速く点滅して鳴る
    const interval = Math.max(0.12, Math.min(1, d.timeLeft / 40));
    beepT -= dt;
    if (beepT <= 0) {
      beepT = interval;
      devGlow.scale.setScalar(0.9);
      devPL.intensity = 8;
      S.beep(Math.max(0.15, Math.min(0.8, 10 / Math.max(1, cam.position.distanceTo(device.position)))));
    }
    devGlow.scale.multiplyScalar(Math.exp(-dt * 8));
    devPL.intensity *= Math.exp(-dt * 8);
  } else {
    devGlow.scale.setScalar(status === 'defused' ? 0.2 : 0.4 + Math.sin(time * 4) * 0.1);
    devPL.intensity = 0;
  }
}

/* ---------- 投げ物とスモーク ---------- */
export interface GrenadeView {
  kind: string;
  state: string;
  x: number;
  y: number;
  z: number;
  left: number;
  clear: number;
}
type PosFn = (g: GrenadeView, f: 'x' | 'y' | 'z') => number;

interface NadeObj {
  g: GrenadeView;
  mesh: THREE.Group;
  smoke: THREE.Group | null;
  /** フラッシュで晴れてからの秒数と、前に見た残り秒数 */
  since: number;
  clear: number;
  puffs: { s: THREE.Sprite; base: THREE.Vector3; ph: number; size: number }[];
}
const nades = new Map<string, NadeObj>();
const smokeMat = new THREE.SpriteMaterial({
  map: glow,
  color: 0x7f88a6,
  transparent: true,
  depthWrite: false,
  opacity: 0,
});

export function addGrenade(id: string, g: GrenadeView) {
  const mesh = buildItem(g.kind === 'flash' ? 'flash' : 'smoke').g;
  mesh.scale.setScalar(1.4);
  scene.add(mesh);
  nades.set(id, { g, mesh, smoke: null, since: 0, clear: 0, puffs: [] });
}

export function removeGrenade(id: string) {
  const n = nades.get(id);
  if (!n) return;
  scene.remove(n.mesh);
  if (n.smoke) scene.remove(n.smoke);
  nades.delete(id);
}

export function clearGrenades() {
  for (const id of [...nades.keys()]) removeGrenade(id);
}

function makeSmoke(at: THREE.Vector3): NadeObj['smoke'] & THREE.Group {
  const grp = new THREE.Group();
  grp.position.copy(at);
  scene.add(grp);
  return grp;
}

/** カメラがスモークの中にいるか(画面を灰色にする) */
export let cameraInSmoke = 0;

export function updateGrenades(dt: number, time: number, pos: PosFn) {
  cameraInSmoke = 0;
  // 視線の判定(サーバー)と同じ大きさ・長さで描く
  const SMOKE_R = UTILITY.smoke.diameter / 2;
  for (const n of nades.values()) {
    const g = n.g;
    if (g.state !== 'smoke') {
      n.mesh.visible = true;
      n.mesh.position.set(pos(g, 'x'), pos(g, 'y') + 0.04, pos(g, 'z'));
      n.mesh.rotation.x += dt * 9;
      continue;
    }
    n.mesh.visible = false;
    if (!n.smoke) {
      // 広がったスモーク:灰色のやわらかい玉を球の中にたくさん置く(手前を隠す)
      n.smoke = makeSmoke(new THREE.Vector3(g.x, g.y, g.z));
      for (let i = 0; i < 70; i++) {
        const u = Math.random() * Math.PI * 2;
        const v = Math.acos(2 * Math.random() - 1);
        const r = Math.cbrt(Math.random()) * SMOKE_R * 0.85;
        const base = new THREE.Vector3(
          Math.sin(v) * Math.cos(u) * r,
          Math.abs(Math.cos(v)) * r * 0.8 + 0.6,
          Math.sin(v) * Math.sin(u) * r,
        );
        const s = new THREE.Sprite(smokeMat.clone());
        const size = 2.4 + Math.random() * 1.6;
        s.position.copy(base);
        n.smoke.add(s);
        n.puffs.push({ s, base, ph: Math.random() * 6, size });
      }
    }
    // 最初の1秒で広がり、最後の2秒で消える
    const total = UTILITY.smoke.duration;
    const age = total - g.left;
    const grow = Math.min(1, age / 1);
    // フラッシュで晴れている間は消し、視線を遮り始める瞬間に戻す
    if (g.clear > n.clear + 0.05) {
      n.since = 0;
      at(g, 12, () => S.whoosh());
    } else n.since += dt;
    n.clear = g.clear;
    const fade = Math.min(1, g.left / 2) * clearedDensity(g.clear, n.since);
    for (const p of n.puffs) {
      p.s.scale.setScalar(p.size * (0.3 + 0.7 * grow));
      p.s.position.set(
        p.base.x * grow,
        p.base.y * (0.5 + 0.5 * grow) + Math.sin(time * 0.5 + p.ph) * 0.08,
        p.base.z * grow,
      );
      (p.s.material as THREE.SpriteMaterial).opacity = 0.62 * fade;
    }
    const d = cam.position.distanceTo(n.smoke.position.clone().setY(n.smoke.position.y + 1));
    if (d < SMOKE_R) cameraInSmoke = Math.max(cameraInSmoke, fade * Math.min(1, (SMOKE_R - d) / 1));
  }
}
