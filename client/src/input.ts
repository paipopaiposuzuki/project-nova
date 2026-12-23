/** 入力:ポインターロック・マウス・キー。 */
import { audio } from './audio.ts';
import { closeBuy, openBuy } from './buy.ts';
import { closeRules, openRules } from './rules.ts';
import { skipGuide } from './practice.ts';
import { cv } from './render.ts';
import { setMessage } from './screens.ts';
import { sendMark } from './session.ts';
import { closeSettings } from './settingsPanel.ts';
import { G, curWeapon, player, self, sim, world } from './state.ts';
import { clamp, settings } from './util.ts';

export function lock() {
  audio();
  try {
    const r = cv.requestPointerLock() as unknown as Promise<void> | undefined;
    if (r && r.catch) r.catch(() => setMessage('1秒ほど待って、もう一度クリックしてください'));
  } catch {
    /* 対応していないブラウザ */
  }
}

function clearKeys() {
  for (const k in G.keys) G.keys[k] = false;
}

export function initInput() {
  document.addEventListener('pointerlockchange', () => {
    G.locked = document.pointerLockElement === cv;
    if (G.locked) {
      setMessage('');
      closeBuy();
      closeRules();
      closeSettings();
    } else {
      G.mouseDown = false;
      clearKeys();
    }
  });
  document.addEventListener('mousemove', (e) => {
    if (!G.locked) return;
    const mxv = clamp(e.movementX, -400, 400);
    const myv = clamp(e.movementY, -400, 400);
    const w = curWeapon();
    const k = 0.0022 * settings.sens * (sim().scoped && w.zoom ? w.zoom / settings.fov : 1);
    player.yaw -= mxv * k;
    player.pitch = clamp(player.pitch - myv * k, -1.5, 1.5);
    G.swayX = clamp(G.swayX - mxv * 0.00012, -0.03, 0.03);
    G.swayY = clamp(G.swayY + myv * 0.00012, -0.03, 0.03);
  });
  cv.addEventListener('mousedown', (e) => {
    if (!G.locked) return;
    // 倒されて観戦している間は、クリックで見る味方を切り替える
    if (world.online && !self.alive) {
      if (e.button === 0) G.pend.spec = true;
      return;
    }
    if (e.button === 0) {
      G.mouseDown = true;
      // 1刻みより短いクリックでも1発は撃てるよう、次の入力まで覚えておく
      G.pend.fire = true;
    }
    if (e.button === 1) {
      // 中クリックの自動スクロールを止めて、合図を出す
      e.preventDefault();
      sendMark();
    }
    if (e.button === 2) G.pend.scope = true;
  });
  addEventListener('mouseup', (e) => {
    if (e.button === 0) G.mouseDown = false;
  });
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('keydown', (e) => {
    if (G.buyOpen && (e.code === 'KeyB' || e.code === 'Escape')) {
      e.preventDefault();
      closeBuy();
      if (e.code === 'KeyB') lock();
      return;
    }
    if (G.rulesOpen) {
      if (e.repeat || (e.code !== 'KeyH' && e.code !== 'Escape')) return;
      e.preventDefault();
      closeRules(e.code === 'KeyH');
      return;
    }
    if (G.settingsOpen) {
      if (e.code === 'Escape') {
        e.preventDefault();
        closeSettings();
      }
      return;
    }
    // 名前の入力中や購入画面では開かない
    if (e.code === 'KeyH' && !e.repeat && !G.buyOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!(e.target instanceof HTMLInputElement && e.target.type === 'text')) {
        e.preventDefault();
        openRules();
        return;
      }
    }
    if (!G.locked) return;
    G.keys[e.code] = true;
    if (
      [
        'Space',
        'KeyB',
        'KeyQ',
        'KeyR',
        'Digit1',
        'Digit2',
        'Digit3',
        'Digit4',
        'Digit5',
        'KeyC',
        'KeyF',
        'KeyG',
        'KeyE',
        'KeyX',
        'Tab',
      ].includes(e.code)
    )
      e.preventDefault();
    if (e.repeat) return;
    switch (e.code) {
      case 'Digit1':
        G.pend.slot = 1;
        break;
      case 'Digit2':
        G.pend.slot = 2;
        break;
      case 'Digit3':
        G.pend.slot = 3;
        break;
      case 'Digit4':
        G.pend.slot = 4;
        break;
      case 'Digit5':
        G.pend.slot = 5;
        break;
      case 'KeyQ':
        G.pend.slot = 9;
        break;
      case 'KeyR':
        G.pend.reload = true;
        break;
      case 'KeyG':
        G.pend.drop = true;
        break;
      case 'KeyE':
        G.pend.pickup = true;
        break;
      case 'KeyX':
        skipGuide();
        break;
      case 'KeyB':
        // 対戦中は購入フェーズの間だけ開ける
        if (!world.online || world.round?.phase === 'buy') openBuy();
        break;
    }
  });
  addEventListener('keyup', (e) => {
    G.keys[e.code] = false;
  });
  addEventListener('blur', () => {
    clearKeys();
    G.mouseDown = false;
  });
}
