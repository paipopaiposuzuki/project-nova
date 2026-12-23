/**
 * ゲームサーバーの住所と、起きているかの確認。
 * 無料のサーバーは15分使われないと眠り、起きるまで約1分かかる。画面は別の所(静的サイト)から配るので、
 * 眠っていても練習はできる。ここでは起きるまで /health を呼び続け、起きたら知らせる。
 */
import { DEFAULT_SERVER_PORT, PROTOCOL } from '@nova/shared';

/** http:// か https:// のサーバーの住所(末尾の / なし) */
export function serverHttpUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env.replace(/^ws/, 'http').replace(/\/+$/, '');
  // 開発中は Vite(5173)とサーバー(2567)が別。サーバーが画面も配るとき(今までの URL)は同じ場所
  if (import.meta.env.DEV) return `${location.protocol}//${location.hostname}:${DEFAULT_SERVER_PORT}`;
  return location.origin;
}

/**
 * - checking:確かめ始めたところ(すぐ返事が来れば、何も知らせずに ready になる)
 * - waking:返事がない(眠っていて起動中)
 * - down:長く返事がない
 * - updating:サーバーのほうが古い(入れ替え中)/ stale:画面のほうが古い(読み込み直しが必要)
 * - ready:つなげる
 */
export type ServerStatus = 'checking' | 'waking' | 'down' | 'updating' | 'stale' | 'ready';
export const server = {
  status: 'checking' as ServerStatus,
  /** 起動を待ってから ready になった時刻 */ wokeAt: 0,
};

/** 返事がないとき、起動中と知らせるまで / つながらないと知らせるまで(ms) */
const SLOW = 1500;
const GIVE_UP = 180_000;
const RETRY = 2000;

type Health = 'ok' | 'none' | 'older' | 'newer';
async function health(): Promise<Health> {
  try {
    const res = await fetch(`${serverHttpUrl()}/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    // 起動中は、公開先が代わりのページを返すことがある(JSON ではない)
    const h = (await res.json()) as { ok?: boolean; protocol?: number };
    if (!h.ok) return 'none';
    // 番号を返さないのは、この確認が入る前のサーバー
    const p = h.protocol ?? 0;
    return p === PROTOCOL ? 'ok' : p < PROTOCOL ? 'older' : 'newer';
  } catch {
    return 'none';
  }
}

let running: Promise<void> | null = null;
async function loop() {
  const t0 = performance.now();
  server.status = 'checking';
  const slow = setTimeout(() => {
    if (server.status === 'checking') server.status = 'waking';
  }, SLOW);
  for (;;) {
    const h = await health();
    if (h === 'ok') break;
    if (h === 'none') server.status = performance.now() - t0 > GIVE_UP ? 'down' : 'waking';
    else server.status = h === 'older' ? 'updating' : 'stale';
    await new Promise((r) => setTimeout(r, RETRY));
  }
  clearTimeout(slow);
  if (server.status !== 'checking') server.wokeAt = performance.now();
  server.status = 'ready';
}

/** サーバーが起きるのを待つ(起きていなければ起こす)。同時に何度呼んでも確認は1つ */
export function wakeServer(): Promise<void> {
  running ??= loop().finally(() => (running = null));
  return running;
}
