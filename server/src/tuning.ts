/**
 * tuning.json を読んで数値を上書きする(shared/src/tuning.ts)。
 * 試合が始まるたびに読み直し、中身が変わっていたら適用して、つながっている全員に配る。
 * 置き場所はリポジトリの一番上(NOVA_TUNING で変えられる)。
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyTuning } from '@nova/shared';

export const TUNING_PATH =
  process.env.NOVA_TUNING ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../tuning.json');

let lastText: string | null = null;
let current: unknown = null;
const listeners = new Set<(t: unknown) => void>();

export const currentTuning = () => current;

export function onTuningChange(fn: (t: unknown) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** ファイルを読み直す。変わっていたら適用して true */
export function refreshTuning(path = TUNING_PATH): boolean {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    text = ''; // ファイルがなければ初期値
  }
  if (text === lastText) return false;
  let parsed: unknown = null;
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      console.warn(`[nova] tuning.json を読めませんでした(前の数値のまま): ${String(e)}`);
      return false;
    }
  }
  lastText = text;
  current = parsed;
  const r = applyTuning(parsed);
  if (text) {
    console.log(`[nova] tuning.json を適用: ${r.applied.join(', ') || '(なし)'}`);
    if (r.ignored.length) console.warn(`[nova] tuning.json の無視した項目: ${r.ignored.join(', ')}`);
  }
  for (const fn of listeners) fn(current);
  return true;
}
