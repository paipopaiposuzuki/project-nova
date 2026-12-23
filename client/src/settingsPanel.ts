/** 設定:名前、Bot の強さ、感度、視野角、音量、画質、FPS、操作一覧。値はこのブラウザに覚えておく。 */
import { toBotLevel, type BotLevel } from '@nova/shared';
import { setVolume } from './audio.ts';
import { resize } from './render.ts';
import { CONTROLS } from './rulebook.ts';
import { keysHtml } from './rules.ts';
import { focusBack, focusInto } from './screens.ts';
import { chooseBotLevel, lobbyInfo, rename } from './session.ts';
import { G } from './state.ts';
import { $, settings, store, type SettingKey } from './util.ts';

/** すぐ対戦と、作る部屋の Bot の強さ */
let botLevel: BotLevel = toBotLevel(store.get('botLevel', 'normal'));
export const entryBotLevel = () => botLevel;

const fallbackName = `Player-${Math.floor(Math.random() * 1000)}`;
export const playerName = () => (store.get('name', '') as string).trim().slice(0, 16) || fallbackName;

/** 名前の欄(設定と待合室)。どちらで変えても同じ名前になる */
const nameInputs = () => [$<HTMLInputElement>('pname'), $<HTMLInputElement>('lbName')];
function showName() {
  for (const el of nameInputs()) if (document.activeElement !== el) el.value = playerName();
}

export function setQ(hq: boolean) {
  settings.hq = hq;
  store.set('hq', hq);
  $('qHi').setAttribute('aria-pressed', String(hq));
  $('qLo').setAttribute('aria-pressed', String(!hq));
  resize();
}

const levelButtons = () => [...$('lv').querySelectorAll<HTMLButtonElement>('button')];
/** 部屋にいる間は部屋の強さを出し、変えられるのは待合室で部屋を作った人だけ */
function showLevel() {
  const info = lobbyInfo();
  const level = info ? info.botLevel : botLevel;
  const enabled = !info || (info.phase === 'lobby' && info.host === info.me);
  for (const b of levelButtons()) {
    b.setAttribute('aria-pressed', String(b.dataset.lv === level));
    b.disabled = !enabled;
  }
}

export function openSettings() {
  if (G.settingsOpen) return;
  G.settingsOpen = true;
  showName();
  showLevel();
  $('settings').hidden = false;
  focusInto('setClose');
}
export function closeSettings() {
  if (!G.settingsOpen) return;
  // 名前の欄を書きかけのまま閉じても、入れた名前を使う
  (document.activeElement as HTMLElement | null)?.blur();
  G.settingsOpen = false;
  $('settings').hidden = true;
  // 後ろの画面は次のフレームで操作できるようになるので、それから戻る
  requestAnimationFrame(() => requestAnimationFrame(focusBack));
}
/** 毎フレーム:開いている間だけ、部屋の強さの変化を映す */
export function refreshSettings() {
  if (G.settingsOpen) showLevel();
}

export function initSettings() {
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
  setQ(settings.hq);
  for (const b of levelButtons())
    b.addEventListener('click', () => {
      botLevel = toBotLevel(b.dataset.lv);
      store.set('botLevel', botLevel);
      chooseBotLevel(botLevel);
      showLevel();
    });
  for (const el of nameInputs()) {
    el.addEventListener('change', () => {
      store.set('name', el.value.trim().slice(0, 16));
      rename(playerName());
      el.value = playerName();
      showName();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') el.blur();
    });
  }
  showName();
  $('controls').innerHTML = keysHtml(CONTROLS);
  $('setBtn').addEventListener('click', openSettings);
  $('setClose').addEventListener('click', closeSettings);
}
