import { joinMatch, watchPlayers } from './net.ts';

const $ = (id: string) => document.getElementById(id)!;

async function main() {
  const name = `Player-${Math.floor(Math.random() * 1000)}`;
  try {
    const room = await joinMatch(name);
    $('status').textContent = '接続しました';
    $('room-id').textContent = room.roomId;
    history.replaceState(null, '', `?room=${room.roomId}`);
    watchPlayers(room, (players) => {
      $('players').replaceChildren(
        ...[...players].map(([id, p]) => {
          const li = document.createElement('li');
          li.className = p.team;
          li.textContent = `${p.name}${id === room.sessionId ? '(自分)' : ''} — ${p.team === 'attack' ? '攻撃' : '防衛'}`;
          return li;
        }),
      );
    });
    room.onLeave(() => ($('status').textContent = '切断されました'));
  } catch (e) {
    $('status').textContent = `接続できませんでした: ${String(e)}`;
  }
}

void main();
