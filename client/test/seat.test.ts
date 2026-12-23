import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** タブごとに別のモジュールとして読み込む(保存場所は同じ) */
const openTab = async () => {
  vi.resetModules();
  return import('../src/seat.ts');
};

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => m.set(k, v),
  });
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const take = async (tab: Awaited<ReturnType<typeof openTab>>, room: string) => {
  const p = tab.takeSeat(room);
  await vi.advanceTimersByTimeAsync(3000);
  return p;
};

describe('席の合鍵', () => {
  it('閉じた席は、同じ部屋の URL を開くとすぐ取り出せ、1度しか使えない', async () => {
    (await openTab()).keepSeat('room-1', 'T1', true);
    const b = await openTab();
    expect(await take(b, 'room-2')).toBeNull();
    expect(await b.takeSeat('room-1')).toBe('T1');
    expect(await take(b, 'room-1')).toBeNull();
  });
  it('急に終わって印がなくても、書き込みが止まっていれば取り出せる', async () => {
    (await openTab()).keepSeat('room-1', 'T1');
    expect(await take(await openTab(), 'room-1')).toBe('T1');
  });
  it('別のタブで遊んでいる間(書き込みが続いている間)は取らない', async () => {
    const a = await openTab();
    a.keepSeat('room-1', 'T1');
    const id = setInterval(() => a.keepSeat('room-1', 'T1'), a.SEAT_BEAT);
    expect(await take(await openTab(), 'room-1')).toBeNull();
    clearInterval(id);
  });
  it('60秒たった席と、自分で出た席は残らない', async () => {
    const a = await openTab();
    a.keepSeat('room-1', 'T1', true);
    vi.advanceTimersByTime(60_000);
    expect(await take(await openTab(), 'room-1')).toBeNull();
    a.keepSeat('room-1', 'T2');
    a.dropSeat();
    expect(await take(await openTab(), 'room-1')).toBeNull();
  });
});
