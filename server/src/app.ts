import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { PROTOCOL, ROOM_NAME } from '@nova/shared';
import { MatchRoom } from './rooms/MatchRoom.ts';
import { currentTuning } from './tuning.ts';

/** ビルドしたクライアント(npm run build で client/dist にできる) */
const CLIENT_DIST = resolve(dirname(fileURLToPath(import.meta.url)), '../../client/dist');

/**
 * サーバーを作る。client/dist があれば(本番)、ゲームの画面も同じ URL で配る。
 * 開発中(npm run dev)は画面を Vite が配るので、ここでは配らない。
 */
export function createServer(opts: { serveClient?: boolean } = {}) {
  const serveClient = opts.serveClient ?? (process.env.NODE_ENV === 'production' && existsSync(CLIENT_DIST));
  return defineServer({
    // 返事のない相手を3〜4.5秒で切断とみなす(既定は6〜9秒)。早く気づいて Bot に代わるため。戻れるので、短くてよい
    transport: new WebSocketTransport({ pingInterval: 1500, pingMaxRetries: 2 }),
    greet: false,
    rooms: {
      // 1チームの人数(size)と Bot の強さ(botLevel)が違う部屋は分ける
      [ROOM_NAME]: defineRoom(MatchRoom).filterBy(['size', 'botLevel']),
    },
    express: (app) => {
      // 公開先の死活確認と、画面が「起きたか」「通信の形が合うか」を確かめるため(画面は別の URL から読む)
      app.get('/health', (_req, res) => {
        res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-store');
        res.json({ ok: true, protocol: PROTOCOL });
      });
      // 今の数値の上書き。部屋に入る前のルール画面が使う(画面は別の URL なので、どこからでも読める)
      app.get('/tuning', (_req, res) => {
        res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-store');
        res.json({ t: currentTuning() });
      });
      if (serveClient) {
        app.use(express.static(CLIENT_DIST, { index: 'index.html', maxAge: '1h' }));
        console.log(`[nova] serving client from ${CLIENT_DIST}`);
      }
    },
  });
}
