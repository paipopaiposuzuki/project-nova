/**
 * ルール画面。右上の「ルール」と、H キー(ホーム・待合室・試合中のどこでも)で開く。
 * 中身は開いたときの数値から作り(rulebook.ts)、開いている間に数値が配り直されたら作り直す。
 */
import { applyTuning } from '@nova/shared';
import { lock } from './input.ts';
import { focusBack, focusInto } from './screens.ts';
import { ruleSections, type RuleSection } from './rulebook.ts';
import { serverHttpUrl } from './session.ts';
import { G, world } from './state.ts';
import { $ } from './util.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** キーと説明の一覧 */
export const keysHtml = (keys: NonNullable<RuleSection['keys']>) =>
  `<div class="rk">${keys.map(([k, t]) => `<span>${k.map((x) => `<kbd>${esc(x)}</kbd>`).join('')}${esc(t)}</span>`).join('')}</div>`;

function sectionHtml(s: RuleSection): string {
  const items = s.items ? `<ul>${s.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
  const keys = s.keys ? keysHtml(s.keys) : '';
  const table = s.table
    ? `<div class="rt"><table><thead><tr>${s.table.head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.table.rows
        .map(
          (r) =>
            `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`,
        )
        .join('')}</tbody></table></div>`
    : '';
  const note = s.note ? `<p class="note">${esc(s.note)}</p>` : '';
  return `<section${s.table && s.table.head.length > 2 ? ' class="wide"' : ''}><h3>${esc(s.title)}</h3>${items}${keys}${table}${note}</section>`;
}

let shown = '';
let nextCheck = 0;
/** 遊んでいる最中に H で開いたか(閉じたらゲームへ戻る) */
let fromGame = false;

function render() {
  const html = ruleSections(world.online ? world.botLevel : undefined)
    .map(sectionHtml)
    .join('');
  if (html === shown) return;
  shown = html;
  $('rulesBody').innerHTML = html;
}

/** 部屋に入る前は、サーバーが今使っている数値を取ってくる(つながらなければ元の数値のまま) */
async function loadTuning() {
  try {
    const res = await fetch(serverHttpUrl() + '/tuning', { signal: AbortSignal.timeout(4000) });
    const { t } = (await res.json()) as { t: unknown };
    // 待っている間に部屋へ入っていたら、部屋から配られた数値を使う
    if (!world.online) applyTuning(t);
  } catch {
    /* オフライン */
  }
}

export function openRules() {
  if (G.rulesOpen) return;
  fromGame = G.locked;
  G.rulesOpen = true;
  render();
  $('rules').hidden = false;
  $('rulesBody').scrollTop = 0;
  focusInto('rclose');
  if (G.locked) document.exitPointerLock();
  if (!world.online) void loadTuning();
}

/** 閉じる。resume なら、遊んでいる最中に開いたときはゲームへ戻る */
export function closeRules(resume = true) {
  if (!G.rulesOpen) return;
  G.rulesOpen = false;
  $('rules').hidden = true;
  if (fromGame && resume) lock();
  else requestAnimationFrame(() => requestAnimationFrame(focusBack));
  fromGame = false;
}

/** 毎フレーム:開いている間だけ、ときどき作り直して違えば入れ替える */
export function refreshRules(time: number) {
  if (!G.rulesOpen || time < nextCheck) return;
  nextCheck = time + 0.5;
  render();
}

export function initRules() {
  $('rulesBtn').addEventListener('click', openRules);
  $('rclose').addEventListener('click', () => closeRules());
}
