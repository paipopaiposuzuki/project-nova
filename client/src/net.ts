/** サーバーとの接続。フェーズ1では同じルームに入って人数を表示するだけ(判定はまだクライアント)。 */
import { Client, Callbacks, type Room } from '@colyseus/sdk';
import { DEFAULT_SERVER_PORT, ROOM_NAME } from '@nova/shared';
import { $ } from './util.ts';

export function serverUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.hostname}:${DEFAULT_SERVER_PORT}`;
}

export let room: Room | null = null;

/** URL に ?room=ID があればそのルームへ、なければ空いているルームへ入る。つながらなくても一人で遊べる */
export async function connect(name: string) {
  const status = $('net');
  try {
    const client = new Client(serverUrl());
    const roomId = new URLSearchParams(location.search).get('room');
    const r = roomId
      ? await client.joinById(roomId, { name })
      : await client.joinOrCreate(ROOM_NAME, { name });
    room = r;
    status.textContent = '接続しました';
    $('room-id').textContent = r.roomId;
    $('pcw').hidden = false;
    history.replaceState(null, '', `?room=${r.roomId}`);
    let count = 0;
    const cb = Callbacks.get(r);
    cb.onAdd('players', () => ($('pc').textContent = String(++count)));
    cb.onRemove('players', () => ($('pc').textContent = String(--count)));
    r.onLeave(() => {
      status.textContent = '切断されました';
      room = null;
    });
  } catch {
    status.textContent = 'オフライン';
  }
}
