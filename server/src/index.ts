import { DEFAULT_SERVER_PORT } from '@nova/shared';
import { createServer } from './app.ts';

const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
const server = createServer();
await server.listen(port);
console.log(`[nova] server listening on ws://localhost:${port}`);
