import { Client, Callbacks, type Room } from '@colyseus/sdk';
import { DEFAULT_SERVER_PORT, ROOM_NAME } from '@nova/shared';

export interface PlayerView {
  name: string;
  team: string;
}

export function serverUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.hostname}:${DEFAULT_SERVER_PORT}`;
}

/** URL に ?room=ID があればそのルームへ、なければ空いているルームへ入る。 */
export async function joinMatch(name: string): Promise<Room> {
  const client = new Client(serverUrl());
  const roomId = new URLSearchParams(location.search).get('room');
  return roomId ? client.joinById(roomId, { name }) : client.joinOrCreate(ROOM_NAME, { name });
}

export function watchPlayers(room: Room, onChange: (players: Map<string, PlayerView>) => void) {
  const players = new Map<string, PlayerView>();
  const cb = Callbacks.get(room);
  cb.onAdd('players', (p, id) => {
    players.set(id as string, p as PlayerView);
    onChange(players);
  });
  cb.onRemove('players', (_p, id) => {
    players.delete(id as string);
    onChange(players);
  });
}
