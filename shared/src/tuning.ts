/**
 * 数値の上書き(tuning.json)。サーバーが試合の始めに読み、同じものをクライアントへ配る。
 * 両方が同じ数値で計算するので、予測もずれない。
 *
 * 書ける項目は TUNABLE の表のとおり。数値だけを上書きでき、知らない項目や数値でない値は無視する。
 * 適用するたびに初期値へ戻してから上書きするので、ファイルから消した項目は初期値に戻る。
 */
import { BOT_LEVELS } from '../config/bots.ts';
import { GRENADES, KNIFE, WEAPONS } from '../config/weapons.ts';
import { SPEED } from './movement.ts';
import { DEVICE, ECONOMY, MATCH, PLAYER, ROUND_TIME, SHOP, TERMINAL, UTILITY } from './rules.ts';

type Obj = Record<string, unknown>;

/** 上書きできるもの:グループ名 → 実際の定数(実行中に書き換える) */
const TUNABLE: Record<string, Obj> = {
  weapons: WEAPONS as unknown as Obj,
  knife: KNIFE as unknown as Obj,
  grenades: GRENADES as unknown as Obj,
  match: MATCH as unknown as Obj,
  round: ROUND_TIME as unknown as Obj,
  economy: ECONOMY as unknown as Obj,
  shop: SHOP as unknown as Obj,
  player: PLAYER as unknown as Obj,
  utility: UTILITY as unknown as Obj,
  speed: SPEED as unknown as Obj,
  device: DEVICE as unknown as Obj,
  terminal: TERMINAL as unknown as Obj,
  bots: BOT_LEVELS as unknown as Obj,
};

/** 上書きしてはいけない項目(壊れるもの) */
const LOCKED = new Set(['slot', 'maxPlayersPerTeam', 'minPlayersPerTeam']);

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const DEFAULTS: Record<string, Obj> = clone(TUNABLE);

/** 初期値と、上書きできる項目の一覧(一覧表を作るのに使う) */
export function tuningDefaults(): Record<string, Obj> {
  return clone(DEFAULTS);
}

function restore(target: Obj, base: Obj) {
  for (const [k, v] of Object.entries(base)) {
    if (v && typeof v === 'object') restore(target[k] as Obj, v as Obj);
    else target[k] = v;
  }
}

/** 初期値に戻す */
export function resetTuning() {
  for (const [g, target] of Object.entries(TUNABLE)) restore(target, DEFAULTS[g]!);
}

export interface TuningResult {
  applied: string[];
  ignored: string[];
}

function merge(target: Obj, over: unknown, path: string, out: TuningResult) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) {
    out.ignored.push(path);
    return;
  }
  for (const [k, v] of Object.entries(over as Obj)) {
    const p = `${path}.${k}`;
    const cur = target[k];
    if (cur === undefined || LOCKED.has(k)) out.ignored.push(p);
    else if (cur && typeof cur === 'object') merge(cur as Obj, v, p, out);
    else if (typeof cur === 'number' && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      target[k] = v;
      out.applied.push(`${p}=${v}`);
    } else out.ignored.push(p);
  }
}

/** 初期値に戻してから、tuning.json の中身を上書きする */
export function applyTuning(t: unknown): TuningResult {
  resetTuning();
  const out: TuningResult = { applied: [], ignored: [] };
  if (t === null || t === undefined) return out;
  if (typeof t !== 'object' || Array.isArray(t)) {
    out.ignored.push('(全体)');
    return out;
  }
  for (const [g, v] of Object.entries(t as Obj)) {
    if (g.startsWith('$') || g.startsWith('_')) continue; // コメント用の項目
    const target = TUNABLE[g];
    if (!target) out.ignored.push(g);
    else merge(target, v, g, out);
  }
  return out;
}
