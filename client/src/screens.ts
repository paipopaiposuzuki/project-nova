/**
 * どの画面を出すかを、毎フレーム今の状態から決める。
 * - 遊んでいる間(マウス固定中)と購入中:何も重ねない
 * - それ以外:ホーム(練習場)か、対戦中の一時停止。待合室のときは待合室
 * - ルールと設定は、その上に重ねて開く
 */
import { G, world } from './state.ts';
import { $ } from './util.ts';

let message = '';
/** ホームに出す知らせ(つないでいるとき、つながらなかったときなど)。空なら消す */
export function setMessage(text: string) {
  message = text;
}

let opener: HTMLElement | null = null;
/** 重ねて開く画面:閉じるボタンに移り、閉じたら開いた所に戻る */
export function focusInto(id: string) {
  opener = document.activeElement as HTMLElement | null;
  $(id).focus({ preventScroll: true });
}
export function focusBack() {
  opener?.focus({ preventScroll: true });
  opener = null;
}

let entered = false;
let wasEnded = false;
export function updateScreens(busy: boolean, status: string) {
  const inLobby = world.round?.phase === 'lobby';
  if (!world.online || inLobby) entered = false;
  else if (G.locked) entered = true;
  const overlay = G.rulesOpen || G.settingsOpen;
  // 試合の結果が出ている間は、もう1回・チーム替えを選べるようにマウスを放す
  const ended = world.round?.phase === 'matchEnd';
  if (ended && !wasEnded && G.locked) document.exitPointerLock();
  wasEnded = ended;
  const menu = !G.locked && !G.buyOpen;
  document.body.classList.toggle('menu', menu);
  $('top').hidden = !menu || overlay;
  $('home').hidden = !menu || inLobby || overlay || ended;
  $('endLeave').hidden = !menu || !ended || overlay;
  $('lobby').hidden = !inLobby;
  // ルールや設定を開いている間は、後ろの画面を操作できないようにする
  $('lobby').inert = overlay;
  $('friends').hidden = $('quick').hidden = world.online;
  $('leave').hidden = !world.online;
  for (const id of ['friends', 'quick', 'play']) $<HTMLButtonElement>(id).disabled = busy;
  $('play').textContent = !world.online ? 'クリックで練習' : entered ? 'クリックで再開' : 'クリックで参加';
  const text = message || status;
  $('homeMsg').textContent = text;
  // 練習中は、画面の上に小さく出す
  $('notice').textContent = G.locked ? text : '';
  // 対戦中は、得点と残り時間の下に出す
  $('notice').classList.toggle('low', world.online);
}
