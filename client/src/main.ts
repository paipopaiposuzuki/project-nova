/** 起動と毎フレームの処理(試作の frame / boot)。 */
import { eyeHeight } from '@nova/shared';
import { refreshBuy } from './buy.ts';
import { cameraInSmoke, updateProps } from './props.ts';
import { updateFx } from './fx.ts';
import { clearDeath, countFps, deathBanner, drawMinimap, hud, roundHud, updateHudFx } from './hud.ts';
import { initInput } from './input.ts';
import { initRules, refreshRules } from './rules.ts';
import { cam, renderFrame } from './render.ts';
import { debug, updateSession } from './session.ts';
import { initEntry, isBusy, statusText, updateLobby } from './lobby.ts';
import { aliveAllies, hideRemote, remoteEye } from './others.ts';
import { initBoard, updateBoard } from './board.ts';
import { startPractice, updateGuide } from './practice.ts';
import { updateScreens } from './screens.ts';
import { initSettings, refreshSettings } from './settingsPanel.ts';
import { S, at, listener } from './audio.ts';
import { G, curWeapon, player, self, sim, stats, world } from './state.ts';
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
  // 相手の情報が届いていれば、そちらを出している(showDeath)
  if (wasAlive && !self.alive && $('death').hidden) deathBanner();
  // 倒された知らせは状態より先に届くので、「生きている間」ではなく生き返った瞬間に消す
  if (!wasAlive && self.alive) clearDeath();
  wasAlive = self.alive;

  if ((spec = spectate())) {
    // 観戦:生きている味方の目から見る
    cam.position.set(spec.x, spec.y, spec.z);
    cam.rotation.set(spec.pitch, spec.yaw, 0);
    if (Math.abs(cam.fov - settings.fov) > 0.01) {
      cam.fov = settings.fov;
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

  listener.x = cam.position.x;
  listener.z = cam.position.z;
  listener.yaw = cam.rotation.y;
  updateLobby(dt);
  updateScreens(isBusy(), statusText());
  refreshSettings();
  updateBoard();
  updateScreenFx(dt);
  updateWorld(dt, G.time);
  updateFx(dt);
  updateProps(dt, G.time);
  refreshBuy();
  refreshRules(G.time);
  updateHudFx(dt);
  updateViewmodel(dt);
  mLight.position.copy(cam.position);
  mLight.intensity = G.flashT > 0 ? 30 : 0;

  if (!noRender) renderFrame(!s.scoped && self.alive);
  hud();
  roundHud();
  drawMinimap();
  updateGuide();
  countFps(real);
}

/* ---------- 観戦 ---------- */
let spec: ReturnType<typeof remoteEye> = null;
let specId = '';
/** 倒されている間は生きている味方を見る。クリックで次の味方へ */
function spectate(): ReturnType<typeof remoteEye> {
  const phase = world.round?.phase ?? '';
  if (!world.online || self.alive || phase === 'lobby' || phase === 'waiting') {
    specId = '';
    hideRemote('');
    $('spec').hidden = true;
    return null;
  }
  const allies = aliveAllies();
  let i = allies.findIndex((a) => a.id === specId);
  if (i < 0 || G.pend.spec) i = allies.length ? (i + 1) % allies.length : -1;
  G.pend.spec = false;
  const a = allies[i];
  specId = a?.id ?? '';
  hideRemote(specId);
  $('spec').hidden = !a;
  if (!a) return null;
  $('spec').textContent = `観戦中:${a.name}(クリックで切り替え)`;
  return remoteEye(a.id);
}

/* ---------- フラッシュとスモークの画面効果 ---------- */
let lastBlind = 0;
function updateScreenFx(dt: number) {
  void dt;
  const b = world.online ? self.blind : 0;
  if (b > lastBlind + 0.3) at(cam.position, 1, () => S.ring(b));
  lastBlind = b;
  // 最後の0.6秒で戻る
  $('blind').style.opacity = String(Math.min(1, b / 0.6));
  $('smokeScr').style.opacity = String(cameraInSmoke * 0.85);
}

function boot() {
  initInput();
  initSettings();
  initRules();
  startPractice();
  initEntry();
  initBoard();
  buildVM();
  requestAnimationFrame(frame);
}

boot();

// 開発中だけ、自動テストから状態を読めるようにする
if (import.meta.env.DEV) Object.assign(window, { __nova: { G, player, self, stats, cam, debug } });
