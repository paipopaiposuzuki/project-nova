/** 射撃・リロード・持ち替え・スコープ(試作の fire / weaponUpdate と同じ流れ)。 */
import * as THREE from 'three';
import {
  BULLET_BOXES,
  WEAPONS,
  applyShotRecoil,
  damageFor,
  raycastBoxes,
  shotDirection,
  spreadOffset,
  type WeaponSlot,
} from '@nova/shared';
import { S } from './audio.ts';
import { damageDrone, raycastDrones } from './drones.ts';
import { decal, sparks, sprite, tracer } from './fx.ts';
import { currentSpread, hitFx, onKill } from './hud.ts';
import { cam } from './render.ts';
import { G, curWeapon, stats, wid } from './state.ts';
import { glow } from './textures.ts';
import { HDR, V3 } from './util.ts';
import { buildVM, onFireVM } from './viewmodel.ts';

const RAY_FAR = 300;

function fire() {
  const id = wid();
  const w = WEAPONS[id];
  G.ammo[id]--;
  stats.shots++;
  cam.updateMatrixWorld();
  const s = currentSpread(w);
  const origin = cam.position.clone();
  const mz = V3(0.17, -0.13, -0.9).applyMatrix4(cam.matrixWorld);
  let hit = false;
  let head = false;
  let dmg = 0;
  let killed = false;
  let hp: THREE.Vector3 | null = null;
  for (let i = 0; i < (w.pellets || 1); i++) {
    const off = spreadOffset(Math.random, s);
    const d = shotDirection(cam.rotation.y, cam.rotation.x, off.x, off.y);
    const dir = V3(d.x, d.y, d.z);
    const wh = raycastBoxes(origin, d, BULLET_BOXES, RAY_FAR);
    const dh = raycastDrones(origin, d, wh ? wh.t : RAY_FAR);
    const t = dh ? dh.t : wh ? wh.t : 150;
    const end = origin.clone().addScaledVector(dir, t);
    if (i < 4) tracer(mz, end);
    if (dh) {
      const isHead = dh.part === 'head';
      const d2 = damageFor(w, dh.part, dh.t);
      dmg += d2;
      hit = true;
      if (isHead) head = true;
      hp = end;
      if (damageDrone(dh.drone, d2, end, isHead, dir)) {
        killed = true;
        stats.kills++;
      }
    } else if (wh) {
      const n = V3(wh.normal.x, wh.normal.y, wh.normal.z);
      decal(end, n);
      sparks.emit(end.clone().addScaledVector(n, 0.02), 6, HDR(1.2, 3, 4), 3, n, 0.3);
      sprite(end.clone().addScaledVector(n, 0.03), glow, HDR(2, 3.5, 4), 0.35, 0.12);
    }
  }
  if (hit) stats.hits++;
  if (head) stats.heads++;
  applyShotRecoil(G.recoil, w, Math.random);
  G.shake += w.shake;
  G.fovKick += w.slot === 1 && !w.auto ? 1.2 : 0.25;
  G.vmKick = 1;
  G.flashT = 0.05;
  G.fireT = 0;
  onFireVM();
  S.shot(w);
  if (hit) hitFx(dmg, head, killed, hp);
  if (killed) onKill(w, head);
}

export function startReload() {
  const id = wid();
  const w = WEAPONS[id];
  if (G.reloading > 0 || G.ammo[id] >= w.mag) return;
  G.reloading = w.reload;
  G.rStage = 0;
  G.scoped = false;
  S.click(1800);
}

export function switchTo(slot: WeaponSlot) {
  if (slot === G.cur || !G.loadout[slot]) return;
  G.last = G.cur;
  G.cur = slot;
  G.reloading = 0;
  G.scoped = false;
  G.swapT = curWeapon().swap;
  buildVM();
  S.swap();
}

export function toggleScope() {
  const w = curWeapon();
  if (w.scope && G.swapT <= 0 && G.reloading <= 0) {
    G.scoped = !G.scoped;
    S.scope();
  }
}

export function weaponUpdate(dt: number) {
  const id = wid();
  const w = WEAPONS[id];
  G.fireCd -= dt;
  G.swapT -= dt;
  if (G.reloading > 0) {
    G.reloading -= dt;
    const f = 1 - G.reloading / w.reload;
    if (G.rStage === 0 && f > 0.25) {
      G.rStage = 1;
      S.click(2200);
    }
    if (G.rStage === 1 && f > 0.68) {
      G.rStage = 2;
      S.click(3200);
    }
    if (G.rStage === 2 && f > 0.9) {
      G.rStage = 3;
      S.click(1500);
      S.click(2600, 0.07);
    }
    if (G.reloading <= 0) {
      G.reloading = 0;
      G.ammo[id] = w.mag;
    }
  }
  if (G.mouseDown && G.fireCd <= 0 && G.reloading <= 0 && G.swapT <= 0) {
    if (G.ammo[id] > 0) {
      fire();
      G.fireCd = 1 / w.rate;
      if (!w.auto) G.mouseDown = false;
    } else {
      startReload();
      G.mouseDown = false;
    }
  }
}
