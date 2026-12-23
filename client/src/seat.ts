/**
 * ページを読み込み直したり、閉じて開き直したり、ブラウザが急に終わったりしても、60秒以内なら自分の席に戻れるようにする。
 * 遊んでいる間、席の合鍵(Colyseus の reconnectionToken)を1秒ごとに書いておき、ページを閉じるときに「閉じた」と印を付ける。
 * 開いたときに、印がなくても書き込みが止まっていれば、その席に戻る。書き込みが続いていれば別のタブで遊んでいるので、取らない。
 */
import { SEAT_HOLD } from '@nova/shared';
import { store } from './util.ts';

interface Seat {
  /** 書いたタブ */
  tab: string;
  token: string;
  room: string;
  /** 最後に書いた時刻(ms) */
  at: number;
  closed: boolean;
}

/** 書き込みの間隔と、止まっていると判断するまでの時間(ms) */
export const SEAT_BEAT = 1000;
const STOPPED = 2500;
const TAB = Math.random().toString(36).slice(2);

const load = () =>
  (store.get('seats', []) as Seat[]).filter((s) => s.token && Date.now() - s.at < SEAT_HOLD * 1000);

/** 今の席を書く。closed はページを閉じるとき */
export function keepSeat(room: string, token: string, closed = false) {
  store.set('seats', [
    ...load().filter((s) => s.tab !== TAB),
    { tab: TAB, token, room, at: Date.now(), closed },
  ]);
}

/** 部屋を出た:このタブの席を消す */
export function dropSeat() {
  store.set(
    'seats',
    load().filter((s) => s.tab !== TAB),
  );
}

/** その部屋の、だれも使っていない席の合鍵を取り出す(取り出したら消える)。なければ null */
export async function takeSeat(room: string): Promise<string | null> {
  const mine = () => load().filter((s) => s.room === room);
  const free = (s: Seat) => s.closed || Date.now() - s.at > STOPPED;
  let seat = mine().filter(free).pop();
  if (!seat && mine().length) {
    // 使用中に見える:書き込みが続いているかを、少し待って確かめる
    await new Promise((r) => setTimeout(r, STOPPED + 200));
    seat = mine().filter(free).pop();
  }
  if (!seat) return null;
  const { tab } = seat;
  store.set(
    'seats',
    load().filter((s) => s.tab !== tab),
  );
  return seat.token;
}
