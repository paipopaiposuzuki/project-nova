/**
 * 床に落ちている武器と、装置(落ちている・設置された)の表示。爆発と解除の演出もここ。
 * 試作に装置のモデルはないので、試作の材質(GM)と光の色で小さく作った。
 */
import * as THREE from 'three';
import { weaponAt } from '@nova/shared';
import { S } from './audio.ts';
import { ringFx, sparks, sprite } from './fx.ts';
import { cam, scene } from './render.ts';
import { G, world, type DropView } from './state.ts';
import { glow } from './textures.ts';
import { HDR } from './util.ts';
import { GM, buildGun } from './viewmodel.ts';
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
