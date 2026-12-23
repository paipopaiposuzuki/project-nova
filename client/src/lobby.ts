/**
 * ホームと待合室の操作。
 * - ホーム:「クリックで練習」「友達と遊ぶ」「すぐ対戦」。招待 URL(?room=ID)で開いたら、その部屋へ自動で入る
 * - 待合室:招待 URL のコピー、チーム、人数、名前、部屋を作った人の「開始」
 */
import { BOT_LEVEL_NAMES, ROOM_ID_PATTERN } from '@nova/shared';
import { lock } from './input.ts';
import { setMessage } from './screens.ts';
import { takeSeat } from './seat.ts';
import { server, wakeServer } from './server.ts';
import {
  balance,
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

/** サーバーが起きるのを待っている入り方。待っている間も練習でき、別の入り方を選び直せる */
let pending: ConnectMode | null = null;

async function enter(mode: ConnectMode) {
  if (busy) return;
  const waiting = pending !== null;
  pending = mode;
  setMessage('');
  // すでに待っているなら、入り方だけを差し替える
  if (waiting) return;
  // 起きていれば、すぐつなぐ。つながらなければ、起きるのを待ってもう一度だけ試す
  for (let retry = server.status === 'ready' ? 1 : 0; ; retry--) {
    if (server.status !== 'ready') await wakeServer();
    const m: ConnectMode = pending;
    busy = true;
    const result = await connect(playerName(), m);
    busy = false;
    if (result === 'failed' && retry > 0) {
      server.status = 'checking';
      continue;
    }
    pending = null;
    if (result === 'full') setMessage('この部屋は満員です');
    else if (result === 'failed') setMessage('つながりませんでした。もう一度試してください');
    // 待合室でなければそのまま対戦へ(押してすぐのときだけ、ブラウザがマウスの固定を許す)
    else if ('quick' in m && !G.locked && navigator.userActivation?.isActive) lock();
    return;
  }
}

/** サーバーと接続の様子(ホームと練習中に小さく出す)。知らせることがなければ空 */
export function statusText(): string {
  if (world.reconnecting) return 'つなぎ直しています';
  if (world.online) return '';
  if (busy) return 'サーバーにつないでいます';
  const goal = pending && ('quick' in pending ? '対戦が始まります' : '待合室に入ります');
  switch (server.status) {
    case 'waking':
      return 'サーバーを起動しています' + (goal ? `。準備ができたら${goal}` : '');
    case 'down':
      return 'サーバーにつながりません。練習はできます';
    case 'updating':
      return 'サーバーを新しくしています。少し待ってください';
    case 'stale':
      return '新しい版があります。ページを読み込み直してください';
    case 'ready':
      return server.wokeAt && performance.now() - server.wokeAt < 6000
        ? '準備ができました。対戦できます'
        : '';
    default:
      return '';
  }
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
  for (const id of ['leave', 'lbLeave', 'endLeave']) $(id).addEventListener('click', leaveRoom);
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
  $('lbBalance').addEventListener('click', balance);
  $('lbStart').addEventListener('click', () => {
    startMatch();
    startUntil = performance.now() + 3000;
    // 開始を押した操作でそのままマウスを固定する
    lock();
  });
  // 開いたらすぐ、裏でサーバーを起こす。招待 URL で開いたら、起きしだい自動で入る
  const roomId = new URLSearchParams(location.search).get('room');
  void wakeServer();
  if (roomId && ROOM_ID_PATTERN.test(roomId))
    void takeSeat(roomId).then((seat) => enter({ join: roomId, seat }));
}

/** 招待 URL。画面が静的サイトにあるときはその住所、localhost で開いているときはこのPCの LAN の IP にする */
function inviteUrl(roomId: string): { url: string; lan: boolean } {
  const u = new URL(world.publicUrl || location.href);
  u.search = `?room=${roomId}`;
  let lan = false;
  if (!world.publicUrl && (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && world.lan[0]) {
    u.hostname = world.lan[0];
    lan = true;
  }
  return { url: u.toString(), lan };
}

let t = 0;
let shown = '';
/** 「開始」を押してから、試合が始まるのを待つ期限(ms) */
let startUntil = 0;

/** 毎フレーム:待合室の表示 */
export function updateLobby(dt: number) {
  const info = lobbyInfo();
  if (!info || info.phase !== 'lobby') {
    shown = '';
    return;
  }
  // 開始を押した人は、始まった知らせが届くまでの間もマウスを固定したままにする
  if (G.locked && performance.now() > startUntil) document.exitPointerLock();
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
  // 1人だけのときは分ける相手がいない
  $('lbBalance').hidden = !host || humans < 2;
  $('lbStart').hidden = !host;
  $('lbWait').hidden = host;
}
