// 画面表示の確認:1280×720 と 1920×1080 で、購入・戦闘・設置・倒された・結果の画面を撮り、
// 文字の重なりと切れ、戦闘中にいつも出ている表示を調べる。
// 使い方: node e2e/screens.mjs(ポート 2567 と 5173 を使う。画像を残すときは OUT=フォルダ)
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { enterGame, teleport } from './duel-lib.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const SIZES = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
];
const root = new globalThis.URL('..', import.meta.url);
const run = (cwd, args, env = {}) =>
  spawn(process.execPath, args, {
    cwd: new globalThis.URL(cwd, root),
    stdio: 'ignore',
    env: { ...process.env, ...env },
  });
// 撮っている間に場面が進まないよう、この確認の間だけ段階を長くし、2ラウンドで試合を終える
const tuning = join(tmpdir(), `nova-screens-${process.pid}.json`);
writeFileSync(
  tuning,
  JSON.stringify({
    round: { buy: 60, roundEnd: 60, matchEnd: 60, plant: process.env.OUT ? 25 : 6 },
    match: { roundsToWin: 2 },
    // Bot に途中で倒されないよう、撃ち始めるまでの時間を長くする
    bots: { easy: { reactMin: 90 } },
  }),
);
const procs = [
  run('server/', ['--import', 'tsx', 'src/index.ts'], { NOVA_DEBUG: '1', NOVA_TUNING: tuning }),
  run('client/', ['../node_modules/vite/bin/vite.js', '--strictPort']),
];
let ok = true;
const check = (name, pass, detail = '') => {
  ok &&= pass;
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`);
};

/** 見えている文字(部品ごとの四角)を集め、重なりと画面からのはみ出しを調べる */
const inspect = (page, scope) =>
  page.evaluate((scope) => {
    const boxes = [];
    for (const root of document.querySelectorAll(scope)) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const text = w.currentNode.textContent.trim();
        const el = w.currentNode.parentElement;
        // 当たった場所に浮く数字は重なってよい
        if (
          !text ||
          el.closest('#nums') ||
          !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        )
          continue;
        const range = document.createRange();
        range.selectNodeContents(w.currentNode);
        // 行の上下の余白を除いた、文字そのものの高さで比べる
        const h = parseFloat(getComputedStyle(el).fontSize) * 0.45;
        for (const r of range.getClientRects()) {
          const y = (r.top + r.bottom) / 2;
          boxes.push({ text, id: el.closest('[id]').id, l: r.left, t: y - h, r: r.right, b: y + h });
        }
      }
    }
    const bad = [];
    boxes.forEach((a, i) => {
      if (a.l < 0 || a.t < 0 || a.r > innerWidth || a.b > innerHeight) bad.push(`切れ「${a.text}」`);
      for (const b of boxes.slice(i + 1)) {
        const x = Math.min(a.r, b.r) - Math.max(a.l, b.l);
        const y = Math.min(a.b, b.b) - Math.max(a.t, b.t);
        if (x > 1 && y > 1) bad.push(`重なり「${a.text}」と「${b.text}」`);
      }
    });
    return { bad, texts: boxes.map((b) => b.text), ids: [...new Set(boxes.map((b) => b.id))].sort() };
  }, scope);

let browser;
try {
  for (const url of ['http://localhost:2567/health', 'http://localhost:5173/'])
    for (let i = 0; ; i++) {
      if (await fetch(url).catch(() => null)) break;
      if (i > 80) throw new Error(`起動しません: ${url}`);
      await new Promise((r) => setTimeout(r, 300));
    }
  browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: SIZES[0] });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    localStorage.setItem('nova:hq', 'false');
    localStorage.setItem('nova:botLevel', '"easy"');
  });
  // 画像を残さないときは、描画を止めて速くする
  await page.goto(`http://localhost:5173/${process.env.OUT ? '' : '?render=0'}`);
  await page.waitForFunction(() => !document.getElementById('play').disabled);
  const font = await page.evaluate(
    async () => (await document.fonts.load('600 20px "IBM Plex Sans JP"', '購入A')).length,
  );
  check('フォント IBM Plex Sans JP を読み込めた', font > 0);
  const send = (t, m) => page.evaluate(([t, m]) => window.__nova.debug.room.send(t, m), [t, m]);
  const phase = () => page.evaluate(() => window.__nova.debug.room.state.round.phase);
  /** 目的の段階まで進める。描画が遅いと反映も遅れるので、変わったのを見てから次を送る */
  const skipTo = async (want) => {
    for (let i = 0; i < 20; i++) {
      const now = await phase();
      if (now === want) return;
      await send('debug:skip');
      await page
        .waitForFunction((p) => window.__nova.debug.room.state.round.phase !== p, now, { timeout: 5000 })
        .catch(() => {});
    }
  };
  /** 2つの大きさで撮って調べる */
  const shoot = async (name, sel, scope = '#hud') => {
    let last;
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.waitForTimeout(700);
      last = await inspect(page, scope);
      const at = `${size.width}x${size.height}`;
      // 目的の場面(sel が見えている)かも確かめる
      if (!(await page.isVisible(sel))) last.bad.unshift(`${sel} が出ていない`);
      check(`${name} ${at}:文字の重なりと切れがない`, last.bad.length === 0, last.bad.slice(0, 4).join('、'));
      if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/${name}_${at}.png` });
    }
    return last;
  };

  // ホーム・練習場・設定・待合室
  await shoot('ホーム', '#play', '#top, #home');
  await page.click('#setBtn');
  await shoot('設定', '#controls', '#settings');
  await page.keyboard.press('Escape');
  await page.click('#friends');
  await page.waitForSelector('#lobby:not([hidden]) li.me');
  await shoot('待合室', '#lbStart', '#top, #lobby');
  await page.click('#lbLeave');
  await page.waitForSelector('#quick:visible');
  await page.click('#quick');
  await page.waitForFunction(() => window.__nova?.debug.selfState);
  await enterGame(page);

  const self = () => page.evaluate(() => ({ ...window.__nova.self, sim: null, view: null }));
  // 自分が装置を持つまで、試合を始め直す
  for (let i = 0; i < 40; i++) {
    // 反映が遅れることがあるので、少し待っても持っているかを見る
    if ((await self()).hasDevice) {
      await page.waitForTimeout(600);
      if ((await self()).hasDevice) break;
    }
    await send('debug:restart');
    await page.waitForTimeout(300);
  }
  await send('debug:money', { money: 9000 });
  await page.waitForTimeout(300);
  await page.keyboard.press('KeyB');
  await page.waitForFunction(() => window.__nova.G.buyOpen);
  // Tab で品物を選べて、選択中の位置が見える
  await page.focus('#cards1 .card:not(:disabled)');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const focus = await page.evaluate(() => {
    const e = document.activeElement;
    return { k: e.dataset.k, outline: getComputedStyle(e).outlineStyle };
  });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const kept = await page.evaluate(() => document.activeElement.dataset.k);
  check(
    '購入画面をキーボードで選んで買え、選択中の位置が見える',
    focus.k === 'rifle' && focus.outline !== 'none' && kept === 'rifle' && (await self()).money === 6100,
    `${focus.k}、所持金 ${(await self()).money}`,
  );
  await send('buy', { weapon: 'flash' });
  await send('buy', { weapon: 'lightArmor' });
  await shoot('購入画面', '#cards1 .card', 'body');
  await page.keyboard.press('KeyB');
  await page.waitForTimeout(400);
  await shoot('購入フェーズ', '#moneyRow');

  // 戦闘:出現位置のまま6秒待つ(装置の知らせと、武器の一覧が消えてから)
  await skipTo('combat');
  await page.waitForTimeout(6500);
  const combat = await shoot('戦闘', '#mmc');
  const allowed = ['scU', 'phT', 'scE', 'hpN', 'arN', 'wname', 'mag', 'res', 'vit', 'feed'];
  const extra = combat.ids.filter((id) => !allowed.includes(id));
  const visible = await page.evaluate(() =>
    [...document.querySelectorAll('#hud > *')]
      .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map((e) => e.id),
  );
  // nums・act・feed などの入れ物は、中身がなければ何も描かない
  const shapes = visible.filter(
    (id) => !['notice', 'hint', 'nums', 'marks', 'hurt', 'feed', 'rnd', 'vit', 'gun'].includes(id),
  );
  check(
    '戦闘中にいつも出るのは、得点・時間・地図・体力・アーマー・武器名・弾数・照準だけ',
    extra.length === 0 && shapes.sort().join() === 'ch,mmc',
    `文字 ${combat.ids.join(',')}、図 ${shapes.join(',')}`,
  );

  await page.keyboard.down('Tab');
  await shoot('得点表', '#boardRows', '#board, #hud');
  await page.keyboard.up('Tab');

  // 設置(途中で倒されないよう、体力を戻し続ける)
  const heal = setInterval(() => void send('debug:heal').catch(() => {}), 150);
  await teleport(page, -20.5, -11.5);
  await page.waitForTimeout(500);
  await page.keyboard.down('KeyF');
  await page.waitForFunction(() => window.__nova.self.act > 0.1);
  await shoot('設置中', '#act');
  await page.waitForFunction(() => window.__nova.debug.room.state.device.status === 'planted');
  await page.keyboard.up('KeyF');
  await shoot('設置後', '#rnd.planted');
  clearInterval(heal);

  // 倒されて観戦 → ラウンドの結果 → 試合の結果
  // 倒された理由と撃たれた方向は、届いたことにして出す(形の確認)
  await page.evaluate(async () => {
    const { showDeath, showHurt } = await import('/src/hud.ts');
    showHurt({ dir: window.__nova.player.yaw - 1.2 });
    showHurt({ dir: window.__nova.player.yaw + 2.6 });
    showDeath({
      name: 'とてもながいなまえのひとです',
      w: 1,
      head: true,
      dist: 23.4,
      hp: 100,
      x: -10,
      z: -21,
    });
  });
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/撃たれた方向.png` });
  await send('debug:kill');
  await page.waitForTimeout(1500);
  await shoot('倒された', '#death');
  await skipTo('end');
  await shoot('ラウンドの結果', '#rend');
  await skipTo('matchEnd');
  await shoot('試合の結果', '#again', '#board, #top, #endLeave, #hud');
  check('ページのエラーなし', errors.length === 0, errors.join(' / '));
} catch (e) {
  console.error(e);
  ok = false;
} finally {
  await browser?.close();
  for (const p of procs) p.kill();
  rmSync(tuning, { force: true });
}
process.exit(ok ? 0 : 1);
