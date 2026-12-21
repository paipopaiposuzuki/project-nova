// 2つのヘッドレスブラウザで撃ち合いを確かめる道具。サーバーは NOVA_DEBUG=1(瞬間移動を許可)で起動しておく。
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

export const CLIENT_URL =
  process.env.CLIENT_URL ?? `http://localhost:5173/${process.env.RENDER === '1' ? '' : '?render=0'}`;

export async function openPair() {
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  const pages = [];
  let url = CLIENT_URL;
  for (let i = 0; i < 2; i++) {
    const page = await (await browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('nova:hq', 'false'));
    await page.goto(url);
    await page.waitForFunction(() => !document.getElementById('go').disabled, null, { timeout: 30000 });
    // 1人目は「すぐ遊ぶ」、2人目は招待 URL(?room=ID)で開くと自動で入る
    if (i === 0) await page.click('#go');
    await page.waitForFunction(() => window.__nova?.debug.selfState, null, { timeout: 20000 });
    url = page.url() + (CLIENT_URL.includes('render=0') ? '&render=0' : '');
    await enterGame(page);
    pages.push(page);
  }
  for (const p of pages)
    // Bot を除いて2人そろうまで待つ
    await p.waitForFunction(
      () => [...window.__nova.debug.room.state.players.values()].filter((x) => !x.isBot).length === 2,
      null,
      { timeout: 10000 },
    );
  return { browser, pages, errors };
}

export const sid = (page) => page.evaluate(() => window.__nova.debug.room.sessionId);

export async function teleport(page, x, z) {
  await page.evaluate(([x, z]) => window.__nova.debug.room.send('debug:teleport', { x, z }), [x, z]);
}

/** shooter が見ている target の胴の中心へ、毎フレーム照準を合わせ続ける */
export async function startAiming(shooter, targetId) {
  await shooter.evaluate((tid) => {
    const n = window.__nova;
    const aim = () => {
      const st = n.debug.room?.state.players.get(tid);
      if (st) {
        const v = n.debug.remoteValue;
        const tx = v(st, 'x');
        const ty = v(st, 'y') + 0.725 - 0.25 * v(st, 'cr');
        const tz = v(st, 'z');
        const c = n.cam.position;
        const dx = tx - c.x;
        const dz = tz - c.z;
        n.player.yaw = Math.atan2(-dx, -dz);
        n.player.pitch = Math.atan2(ty - c.y, Math.hypot(dx, dz));
      }
    };
    // 入力を作る直前に、そのとき画面に見えている相手の位置へ合わせる
    n.debug.hooks.beforeCommand = aim;
  }, targetId);
}

export const serverPlayer = (page, id) =>
  page.evaluate((id) => {
    const p = window.__nova.debug.room.state.players.get(id);
    return p && { alive: p.alive, hp: p.hp, x: p.x, z: p.z, kills: p.kills };
  }, id);

export const stats = (page) => page.evaluate(() => ({ ...window.__nova.stats }));

/** 「ゲームに入る」を押してマウスを固定する(固定されていなければ) */
export async function enterGame(page) {
  for (let i = 0; i < 3; i++) {
    if (await page.evaluate(() => window.__nova.G.locked)) return;
    await page.waitForTimeout(300);
    if (await page.isVisible('#go')) await page.click('#go');
  }
}
