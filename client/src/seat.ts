/**
 * ページを読み込み直したり、閉じて開き直したりしても、60秒以内なら自分の席に戻れるようにする。
 * 合鍵(Colyseus の reconnectionToken)は、ページを閉じる瞬間にだけ残し、使うときに消す。
 * 遊んでいる間は残っていないので、同じ URL を別のタブで開いても、席を取り合わない。
 */
import { SEAT_HOLD } from '@nova/shared';
import { store } from './util.ts';

interface Seat {
  token: string;
  room: string;
  /** 閉じた時刻(ms) */
  at: number;
}

const fresh = (now: number) =>
  (store.get('seats', []) as Seat[]).filter((s) => s.token && now - s.at < SEAT_HOLD * 1000);

/** ページを閉じる:席の合鍵を残す(同じブラウザで2つ開いていることもあるので、並べて持つ) */
export function saveSeat(room: string, token: string) {
  const now = Date.now();
  store.set('seats', [...fresh(now).filter((s) => s.token !== token), { token, room, at: now }]);
}

/** その部屋の合鍵を取り出す(取り出したら消える)。なければ null */
export function takeSeat(room: string): string | null {
  const seats = fresh(Date.now());
  const i = seats.map((s) => s.room).lastIndexOf(room);
  const [seat] = i < 0 ? [] : seats.splice(i, 1);
  store.set('seats', seats);
  return seat?.token ?? null;
}
