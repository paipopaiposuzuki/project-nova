import { DEFAULT_SERVER_PORT } from '@nova/shared';
import { createServer } from './app.ts';
import { refreshTuning } from './tuning.ts';

// 数値の上書き(tuning.json)があれば読む
refreshTuning();

// 公開先(Render など)は PORT を渡してくる
const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
const server = createServer();
await server.listen(port);
console.log(`[nova] server listening on port ${port}`);
