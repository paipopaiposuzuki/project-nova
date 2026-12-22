/**
 * 入口と待合室。
 * - 入口:名前を入れて「すぐ遊ぶ(Bot と)」「部屋を作る(3対3 / 2対2)」「練習場」
 * - 招待 URL(?room=ID)で開いたら、その部屋へ自動で入る
 * - 待合室:招待 URL のコピー、チームの選択、部屋を作った人の「開始する」
 */
import { lock } from './input.ts';
import { toBotLevel, type BotLevel } from '@nova/shared';
import { chooseBotLevel, chooseTeam, connect, lobbyInfo, startMatch, type ConnectMode } from './session.ts';
import { G, world } from './state.ts';
import { $, store } from './util.ts';

const nameInput = $<HTMLInputElement>('pname');
const goBtn = $<HTMLButtonElement>('go');
const msg = $('entryMsg');
let busy = false;
let practice = false;

/** 入口で選んだ Bot の強さ(次に開いたときも覚えておく) */
let entryLevel: BotLevel = toBotLevel(store.get('botLevel', 'normal'));

const levelButtons = (id: string) => [...$(id).querySelectorAll<HTMLButtonElement>('button')];
function showLevel(id: string, level: BotLevel, enabled = true) {
  for (const b of levelButtons(id)) {
    b.setAttribute('aria-pressed', String(b.dataset.lv === level));
    b.disabled = !enabled;
  }
}

const playerName = () => nameInput.value.trim().slice(0, 16) || `Player-${Math.floor(Math.random() * 1000)}`;

async function enter(mode: ConnectMode) {
  if (busy) return;
  busy = true;
  store.set('name', nameInput.value.trim());
  msg.textContent = 'サーバーにつないでいます…';
  const ok = await connect(playerName(), mode);
  busy = false;
  msg.textContent = ok ? '' : 'サーバーにつながりませんでした。「練習場(ひとり)」なら遊べます。';
  refreshEntry();
  // 待合室でなければそのままゲームへ(ブラウザが許せばマウスを固定する)
  if (ok && !('create' in mode) && lobbyInfo()?.phase !== 'lobby') lock();
}

function refreshEntry() {
  const online = world.online;
  $('entryBtns').hidden = online;
  $('lvEntry').hidden = online;
  nameInput.parentElement!.hidden = online;
  goBtn.disabled = busy;
  goBtn.textContent = online || practice ? 'ゲームに入る' : 'すぐ遊ぶ(Bot と)';
}

export function initEntry() {
  nameInput.value = store.get('name', '');
  goBtn.addEventListener('click', () => {
    if (world.online || practice) lock();
    else void enter({ quick: { size: 3, botLevel: entryLevel } });
  });
  $('mkRoom3').addEventListener('click', () => void enter({ create: { size: 3, botLevel: entryLevel } }));
  $('mkRoom2').addEventListener('click', () => void enter({ create: { size: 2, botLevel: entryLevel } }));
  showLevel('lvEntry', entryLevel);
  for (const b of levelButtons('lvEntry'))
    b.addEventListener('click', () => {
      entryLevel = toBotLevel(b.dataset.lv);
      store.set('botLevel', entryLevel);
      showLevel('lvEntry', entryLevel);
    });
  for (const b of levelButtons('lvLobby'))
    b.addEventListener('click', () => chooseBotLevel(toBotLevel(b.dataset.lv)));
  $('practice').addEventListener('click', () => {
    practice = true;
    refreshEntry();
    lock();
  });
  $('invCopy').addEventListener('click', async () => {
    const u = $<HTMLInputElement>('invUrl');
    try {
      await navigator.clipboard.writeText(u.value);
      $('invCopy').textContent = 'コピーしました';
    } catch {
      u.select();
      document.execCommand('copy');
    }
    setTimeout(() => ($('invCopy').textContent = 'コピー'), 1500);
  });
  for (const g of [0, 1] as const)
    $('tm' + g)
      .querySelector('button')!
      .addEventListener('click', () => chooseTeam(g));
  $('lbStart').addEventListener('click', () => {
    startMatch();
    // 開始を押した操作でそのままマウスを固定する
    lock();
  });
  // 招待 URL で開いたら自動で入る
  const roomId = new URLSearchParams(location.search).get('room');
  if (roomId) void enter({ join: roomId });
  refreshEntry();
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

let wasLobby = false;
let t = 0;
let shown = '';

/** 毎フレーム:待合室の表示と、待合室 ↔ 試合の切り替え */
export function updateLobby(dt: number) {
  refreshEntry();
  const info = lobbyInfo();
  const inLobby = !!info && info.phase === 'lobby';
  $('lobby').hidden = !inLobby;
  if (inLobby) {
    $('ov').hidden = true;
    if (G.locked) document.exitPointerLock();
  } else if (wasLobby && !G.locked) {
    // 試合が始まった:クリックでゲームへ
    $('ov').hidden = false;
    $('go').textContent = 'ゲームに入る';
    $('tag').textContent = '試合が始まりました。「ゲームに入る」を押してください。';
  }
  wasLobby = inLobby;
  if (!inLobby || !info) return;
  t -= dt;
  if (t > 0) return;
  t = 0.2;
  const { url, lan } = inviteUrl(info.roomId);
  const key = JSON.stringify([info, url]);
  if (key === shown) return;
  shown = key;
  $<HTMLInputElement>('invUrl').value = url;
  $('invLan').textContent = lan
    ? `localhost を、この PC の LAN の IP(${world.lan[0]})に置き換えています。同じネットワークの人が入れます。`
    : '';
  for (const g of [0, 1] as const) {
    const tm = $('tm' + g);
    const members = info.players.filter((p) => p.group === g && !p.isBot);
    tm.querySelector('ol')!.innerHTML = '';
    for (const p of members) {
      const li = document.createElement('li');
      li.textContent =
        p.name + (p.id === info.host ? '(部屋を作った人)' : '') + (p.id === info.me ? '(あなた)' : '');
      if (p.id === info.me) li.className = 'me';
      tm.querySelector('ol')!.appendChild(li);
    }
    for (let i = members.length; i < info.teamSize; i++) {
      const li = document.createElement('li');
      li.className = 'bot';
      li.textContent = '(空き:Bot が入る)';
      tm.querySelector('ol')!.appendChild(li);
    }
    const mine = info.players.find((p) => p.id === info.me)?.group === g;
    tm.querySelector('button')!.disabled = mine || members.length >= info.teamSize;
  }
  const host = info.host === info.me;
  showLevel('lvLobby', info.botLevel, host);
  $('lbStart').hidden = !host;
  $('lbWait').textContent = host ? '' : '部屋を作った人が開始するのを待っています。';
}
