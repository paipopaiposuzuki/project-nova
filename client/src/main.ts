/** 起動と毎フレームの処理(試作の frame / boot)。 */
import { eyeHeight } from '@nova/shared';
import { makeThumbs, refreshBuy } from './buy.ts';
import { updateProps } from './props.ts';
import { updateFx } from './fx.ts';
import { countFps, deathBanner, drawMinimap, hud, roundHud, updateHudFx } from './hud.ts';
import { initInput, setQ } from './input.ts';
import { cam, renderFrame } from './render.ts';
import { connect, debug, updateSession } from './session.ts';
import { G, curWeapon, player, self, sim, stats } from './state.ts';
import { $, clamp, settings } from './util.ts';
import { buildVM, updateViewmodel } from './viewmodel.ts';
import { mLight, updateWorld } from './world.ts';

let prev = performance.now();
let wasAlive = true;
/** 開発中の自動テスト用:?render=0 で描画を止めて軽くする */
const noRender = import.meta.env.DEV && new URLSearchParams(location.search).get('render') === '0';

function frame(now: number) {
  requestAnimationFrame(frame);
  const real = Math.max(0, (now - prev) / 1000);
  const dt = Math.min(0.05, real);
  prev = now;
  G.time += dt;
  if (G.locked) G.playT += dt;
  updateSession(dt, G.time);
  const w = curWeapon();
  const s = sim();
  if (wasAlive && !self.alive) deathBanner();
  wasAlive = self.alive;

  if (!G.started) {
    const a = G.time * 0.07;
    cam.position.set(Math.sin(a) * 36, 13 + Math.sin(G.time * 0.2) * 2, Math.cos(a) * 36);
    cam.lookAt(0, 1, -4);
    if (Math.abs(cam.fov - 60) > 0.01) {
      cam.fov = 60;
      cam.updateProjectionMatrix();
    }
  } else {
    const v = self.view;
    cam.position.set(v.x, v.y + eyeHeight({ cr: v.cr } as Parameters<typeof eyeHeight>[0]), v.z);
    const sx = (Math.random() - 0.5) * G.shake;
    const sy = (Math.random() - 0.5) * G.shake;
    cam.rotation.set(clamp(player.pitch + s.recP + sy, -1.55, 1.55), player.yaw + s.recY + sx, 0);
    const tf = (s.scoped && w.zoom ? w.zoom : settings.fov) + G.fovKick;
    if (Math.abs(cam.fov - tf) > 0.01) {
      cam.fov += (tf - cam.fov) * Math.min(1, dt * 18);
      cam.updateProjectionMatrix();
    }
  }
  G.shake *= Math.exp(-dt * 16);
  G.fovKick *= Math.exp(-dt * 12);

  updateWorld(dt, G.time);
  updateFx(dt);
  updateProps(dt, G.time);
  refreshBuy();
  updateHudFx(dt);
  updateViewmodel(dt);
  mLight.position.copy(cam.position);
  mLight.intensity = G.flashT > 0 ? 30 : 0;

  if (!noRender) renderFrame(G.started && !s.scoped && self.alive);
  if (G.started) {
    hud();
    roundHud();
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
  $('go').textContent = 'ゲームに入る';
  requestAnimationFrame(frame);
  void connect(`Player-${Math.floor(Math.random() * 1000)}`);
}

boot();

// 開発中だけ、自動テストから状態を読めるようにする
if (import.meta.env.DEV) Object.assign(window, { __nova: { G, player, self, stats, cam, debug } });
