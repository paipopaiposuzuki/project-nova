import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '@nova/shared';
import { MatchRoom } from './rooms/MatchRoom.ts';

export function createServer() {
  return defineServer({
    transport: new WebSocketTransport(),
    greet: false,
    rooms: {
      // 1チームの人数(size)が違う部屋は分ける
      [ROOM_NAME]: defineRoom(MatchRoom).filterBy(['size']),
    },
  });
}
