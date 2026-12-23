/**
 * ホームと待合室の操作。
 * - ホーム:「クリックで練習」「友達と遊ぶ」「すぐ対戦」。招待 URL(?room=ID)で開いたら、その部屋へ自動で入る
 * - 待合室:招待 URL のコピー、チーム、人数、名前、部屋を作った人の「開始」
 */
import { BOT_LEVEL_NAMES } from '@nova/shared';
import { lock } from './input.ts';
import { setMessage } from './screens.ts';
import {
  chooseSize,
  chooseTeam,
  connect,
  leaveRoom,
  lobbyInfo,
  startMatch,
  type ConnectMode,
} from './session.ts';
import { entryBotLevel, playerName } from './settingsPanel.ts';
import { G, world } from './state.ts';
import { $ } from './util.ts';

let busy = false;
export const isBusy = () => busy;

async function enter(mode: ConnectMode) {
  if (busy) return;
  busy = true;
  setMessage('サーバーにつないでいます…');
  const ok = await connect(playerName(), mode);
  busy = false;
  setMessage(ok ? '' : 'つながりませんでした。少し待って、もう一度試してください。練習はできます。');
  // 待合室でなければそのまま対戦へ(ブラウザが許せばマウスを固定する)
  if (ok && 'quick' in mode) lock();
}

export function initEntry() {
  // 文字のほかは、画面のどこを押しても練習(対戦中なら再開)
  $('home').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (busy || (b && b.id !== 'play')) return;
    lock();
  });
  $('friends').addEventListener(
    'click',
    () => void enter({ create: { size: 3, botLevel: entryBotLevel() } }),
  );
  $('quick').addEventListener('click', () => void enter({ quick: { size: 3, botLevel: entryBotLevel() } }));
  for (const id of ['leave', 'lbLeave']) $(id).addEventListener('click', leaveRoom);
  $('invCopy').addEventListener('click', async () => {
    const u = $<HTMLInputElement>('invUrl');
    try {
      await navigator.clipboard.writeText(u.value);
    } catch {
      u.select();
      document.execCommand('copy');
    }
    $('invCopy').textContent = 'コピーしました';
    setTimeout(() => ($('invCopy').textContent = 'コピー'), 1500);
  });
  $('invUrl').addEventListener('focus', () => $<HTMLInputElement>('invUrl').select());
  for (const g of [0, 1] as const)
    $('tm' + g)
      .querySelector('button')!
      .addEventListener('click', () => chooseTeam(g));
  for (const b of $('lbSize').querySelectorAll('button'))
    b.addEventListener('click', () => chooseSize(b.dataset.n === '2' ? 2 : 3));
  $('lbStart').addEventListener('click', () => {
    startMatch();
    // 開始を押した操作でそのままマウスを固定する
    lock();
  });
  // 招待 URL で開いたら自動で入る
  const roomId = new URLSearchParams(location.search).get('room');
  if (roomId) void enter({ join: roomId });
}

/** 招待 URL。localhost で開いているときは、このPCの LAN の IP に置き換える */
function inviteUrl(roomId: string): { url: string; lan: boolean } {
  const u = new URL(location.href);
  u.search = `?room=${roomId}`;
  let lan = false;
  if ((u.hostname === 'localhost' || u.hostname === '127.0.0.1') && world.lan[0]) {
    u.hostname = world.lan[0];
    lan = true;
  }
  return { url: u.toString(), lan };
}

let t = 0;
let shown = '';

/** 毎フレーム:待合室の表示 */
export function updateLobby(dt: number) {
  const info = lobbyInfo();
  if (!info || info.phase !== 'lobby') {
    shown = '';
    return;
  }
  if (G.locked) document.exitPointerLock();
  t -= dt;
  if (t > 0) return;
  t = 0.2;
  const { url, lan } = inviteUrl(info.roomId);
  const key = JSON.stringify([info, url]);
  if (key === shown) return;
  shown = key;
  $<HTMLInputElement>('invUrl').value = url;
  $('invLan').textContent = lan ? '同じネットワークの人が入れます。' : '';
  const host = info.host === info.me;
  for (const g of [0, 1] as const) {
    const tm = $('tm' + g);
    const members = info.players.filter((p) => p.group === g && !p.isBot);
    const list = tm.querySelector('ul')!;
    list.innerHTML = '';
    const add = (text: string, cls: string) => {
      const li = document.createElement('li');
      li.textContent = text;
      li.className = cls;
      list.appendChild(li);
    };
    for (const p of members) add(p.name, p.id === info.me ? 'me' : '');
    for (let i = members.length; i < info.teamSize; i++) add(`Bot(${BOT_LEVEL_NAMES[info.botLevel]})`, 'bot');
    const mine = info.players.find((p) => p.id === info.me)?.group === g;
    const join = tm.querySelector('button')!;
    join.disabled = members.length >= info.teamSize;
    // 今いるチームでは出さない(場所は空けておき、並びが動かないようにする)
    join.style.visibility = mine ? 'hidden' : '';
  }
  const humans = info.players.filter((p) => !p.isBot).length;
  for (const b of $('lbSize').querySelectorAll('button')) {
    const n = Number(b.dataset.n);
    b.setAttribute('aria-pressed', String(n === info.teamSize));
    b.disabled = !host || humans > n * 2;
  }
  $('lbStart').hidden = !host;
  $('lbWait').hidden = host;
}
