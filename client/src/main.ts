/** 起動と毎フレームの処理(試作の frame / boot)。 */
import { MOVE_DT, SOLIDS, eyeHeight, horizontalSpeed, recoverRecoil, stepMove } from '@nova/shared';
import { S } from './audio.ts';
import { makeThumbs } from './buy.ts';
import { drones, updateDrones } from './drones.ts';
import { updateFx } from './fx.ts';
import { countFps, drawMinimap, hud, updateHudFx } from './hud.ts';
import { initInput, moveInput, setQ } from './input.ts';
import { connect } from './net.ts';
import { cam, renderFrame } from './render.ts';
import { G, curWeapon, player, stats } from './state.ts';
import { $, clamp, settings } from './util.ts';
import { buildVM, updateViewmodel } from './viewmodel.ts';
import { weaponUpdate } from './weapon.ts';
import { mLight, updateWorld } from './world.ts';

let prev = performance.now();
let acc = 0;

/** 固定刻みで移動を進める */
function stepPlayer(dt: number) {
  acc += dt;
  const m = player.move;
  while (acc >= MOVE_DT) {
    acc -= MOVE_DT;
    player.prev.x = m.x;
    player.prev.y = m.y;
    player.prev.z = m.z;
    if (stepMove(m, moveInput(), MOVE_DT, SOLIDS).landed) {
      S.land();
      G.shake += 0.01;
    }
    const hs = horizontalSpeed(m);
    if (m.ground && hs > 4.5) {
      G.stepD += hs * MOVE_DT;
      if (G.stepD > 2.3) {
        G.stepD = 0;
        S.step();
      }
    } else G.stepD = 1.6;
  }
}

function frame(now: number) {
  requestAnimationFrame(frame);
  const real = Math.max(0, (now - prev) / 1000);
  const dt = Math.min(0.05, real);
  prev = now;
  G.time += dt;
  if (G.locked) {
    stepPlayer(dt);
    G.playT += dt;
  } else acc = 0;
  const w = curWeapon();
  const m = player.move;

  if (!G.started) {
    const a = G.time * 0.07;
    cam.position.set(Math.sin(a) * 36, 13 + Math.sin(G.time * 0.2) * 2, Math.cos(a) * 36);
    cam.lookAt(0, 1, -4);
    if (Math.abs(cam.fov - 60) > 0.01) {
      cam.fov = 60;
      cam.updateProjectionMatrix();
    }
  } else {
    // 刻みの間を補間して滑らかに見せる
    const k = acc / MOVE_DT;
    const p = player.prev;
    cam.position.set(p.x + (m.x - p.x) * k, p.y + (m.y - p.y) * k + eyeHeight(m), p.z + (m.z - p.z) * k);
    const sx = (Math.random() - 0.5) * G.shake;
    const sy = (Math.random() - 0.5) * G.shake;
    cam.rotation.set(
      clamp(player.pitch + G.recoil.pitch + sy, -1.55, 1.55),
      player.yaw + G.recoil.yaw + sx,
      0,
    );
    const tf = (G.scoped && w.zoom ? w.zoom : settings.fov) + G.fovKick;
    if (Math.abs(cam.fov - tf) > 0.01) {
      cam.fov += (tf - cam.fov) * Math.min(1, dt * 18);
      cam.updateProjectionMatrix();
    }
  }
  G.shake *= Math.exp(-dt * 16);
  G.fovKick *= Math.exp(-dt * 12);
  if (G.locked) weaponUpdate(dt);
  recoverRecoil(G.recoil, dt);

  updateDrones(dt, G.time);
  updateWorld(dt, G.time);
  updateFx(dt);
  updateHudFx(dt);
  updateViewmodel(dt);
  mLight.position.copy(cam.position);
  mLight.intensity = G.flashT > 0 ? 30 : 0;

  renderFrame(G.started && !G.scoped);
  if (G.started) {
    hud();
    drawMinimap();
  }
  countFps(real);
}

function boot() {
  initInput();
  setQ(settings.hq);
  buildVM();
  makeThumbs();
  $<HTMLButtonElement>('go').disabled = false;
  $('go').textContent = '練習場に入る';
  requestAnimationFrame(frame);
  void connect(`Player-${Math.floor(Math.random() * 1000)}`);
}

boot();

// 開発中だけ、自動テストから状態を読めるようにする
if (import.meta.env.DEV) Object.assign(window, { __nova: { G, player, stats, drones, cam } });
