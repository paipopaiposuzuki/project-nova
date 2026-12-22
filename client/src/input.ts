/** 入力:ポインターロック・マウス・キー・設定画面(試作と同じ)。 */
import { audio, setVolume } from './audio.ts';
import { closeBuy, openBuy } from './buy.ts';
import { closeRules, openRules } from './rules.ts';
import { cv, resize } from './render.ts';
import { G, curWeapon, player, self, sim, stats, world } from './state.ts';
import { $, clamp, settings, store, type SettingKey } from './util.ts';

export function showOv(msg?: string) {
  $('ov').hidden = false;
  $('go').textContent = '再開する';
  $('tag').textContent = msg || '一時停止中です。設定を変えてから再開できます。';
}

export function lock() {
  audio();
  try {
    const r = cv.requestPointerLock() as unknown as Promise<void> | undefined;
    if (r && r.catch)
      r.catch(() => showOv('ブラウザが少し待つ必要があります。1秒ほどしてからもう一度押してください。'));
  } catch {
    /* 対応していないブラウザ */
  }
}

function clearKeys() {
  for (const k in G.keys) G.keys[k] = false;
}

export function setQ(hq: boolean) {
  settings.hq = hq;
  store.set('hq', hq);
  $('qHi').setAttribute('aria-pressed', String(hq));
  $('qLo').setAttribute('aria-pressed', String(!hq));
  resize();
}

export function initInput() {
  document.addEventListener('pointerlockchange', () => {
    G.locked = document.pointerLockElement === cv;
    if (G.locked) {
      $('ov').hidden = true;
      closeBuy();
      closeRules();
      if (!G.started) {
        G.started = true;
        document.body.classList.remove('menu');
      }
    } else {
      G.mouseDown = false;
      clearKeys();
      if (!G.buyOpen && !G.rulesOpen) showOv();
    }
  });
  const fmts: [SettingKey, (v: number) => string][] = [
    ['sens', (v) => v.toFixed(2)],
    ['fov', (v) => v + '°'],
    ['vol', (v) => Math.round(v * 100) + '%'],
  ];
  for (const [id, fmt] of fmts) {
    const el = $<HTMLInputElement>(id);
    el.value = String(settings[id]);
    $(id + 'O').textContent = fmt(settings[id]);
    el.addEventListener('input', () => {
      settings[id] = +el.value;
      store.set(id, settings[id]);
      $(id + 'O').textContent = fmt(+el.value);
      if (id === 'vol') setVolume(settings.vol);
    });
  }
  $('qHi').addEventListener('click', () => setQ(true));
  $('qLo').addEventListener('click', () => setQ(false));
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
      else showOv();
      return;
    }
    if (G.rulesOpen) {
      if (e.repeat || (e.code !== 'KeyH' && e.code !== 'Escape')) return;
      e.preventDefault();
      closeRules(e.code === 'KeyH');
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
        'KeyT',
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
      case 'KeyB':
        // 対戦中は購入フェーズの間だけ開ける
        if (!world.online || world.round?.phase === 'buy') openBuy();
        break;
      case 'KeyT':
        for (const k of Object.keys(stats) as (keyof typeof stats)[]) stats[k] = 0;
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
