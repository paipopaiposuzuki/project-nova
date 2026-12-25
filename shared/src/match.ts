/** 試合の進行と経済の計算(仕様「ゲーム」「経済」)。サーバーが使い、単体テストで確かめる。 */
import { WEAPONS, type WeaponId } from '../config/weapons.ts';
import { BUY_ZONES, ECONOMY, MATCH, PLAYER, ROUND_TIME, SHOP } from './rules.ts';
import type { StepOptions } from './playersim.ts';

export type Side = 'attack' | 'defense';
/** 固定のチーム(0 / 1)。攻守はラウンドで入れ替わる */
export type Group = 0 | 1;

export type RoundEndReason = 'eliminated' | 'detonated' | 'defused' | 'timeout';

/**
 * そのラウンドでグループ0が攻撃側か。1〜4ラウンドはグループ0が攻撃、5ラウンド以降は入れ替わる。
 * 4-4 の第9ラウンドは後半の攻守のまま(仕様になし)。
 */
export function group0Attacks(round: number): boolean {
  return round <= MATCH.halfLength;
}
export function sideOf(group: Group, round: number): Side {
  return group0Attacks(round) === (group === 0) ? 'attack' : 'defense';
}
/** 後半の最初のラウンドか(所持金を戻し、装備を外す) */
export const isHalfStart = (round: number) => round === MATCH.halfLength + 1;

/** 勝ったチーム(まだ決まっていなければ null) */
export function matchWinner(score: readonly [number, number]): Group | null {
  if (score[0] >= MATCH.roundsToWin) return 0;
  if (score[1] >= MATCH.roundsToWin) return 1;
  return null;
}

/** ラウンドの勝敗を決める。決まらなければ null */
export function roundWinner(o: {
  attackersAlive: number;
  defendersAlive: number;
  planted: boolean;
  exploded: boolean;
  defused: boolean;
  timeUp: boolean;
}): { winner: Side; reason: RoundEndReason } | null {
  if (o.exploded) return { winner: 'attack', reason: 'detonated' };
  if (o.defused) return { winner: 'defense', reason: 'defused' };
  if (o.defendersAlive === 0) return { winner: 'attack', reason: 'eliminated' };
  // 設置後に攻撃側が全滅しても、解除されるか爆発するまで続く
  if (o.attackersAlive === 0 && !o.planted) return { winner: 'defense', reason: 'eliminated' };
  if (o.timeUp && !o.planted) return { winner: 'defense', reason: 'timeout' };
  return null;
}

/** 解除を act 秒まで進めて離したとき、次に再開できる秒数(半分の保存。届いていないか、無効なら0) */
export function defuseKept(act: number): number {
  const { defuse, defuseKeep } = ROUND_TIME;
  return defuseKeep > 0 && defuseKeep < defuse && act >= defuseKeep ? defuseKeep : 0;
}

/** ラウンドの報酬。lossStreak は今回を含めた連敗数(勝ったら0) */
export function roundReward(won: boolean, lossStreak: number): number {
  if (won) return ECONOMY.winReward;
  return Math.min(
    ECONOMY.lossRewardMax,
    ECONOMY.lossReward + ECONOMY.lossStreakBonus * Math.max(0, lossStreak - 1),
  );
}

export const addMoney = (money: number, amount: number) =>
  Math.max(0, Math.min(ECONOMY.maxMoney, money + amount));

export type ShopItem = WeaponId | 'lightArmor' | 'fullArmor' | 'smoke' | 'flash';
export const SHOP_ITEMS: readonly ShopItem[] = [
  'classic',
  'sheriff',
  'smg',
  'shotgun',
  'rifle',
  'sniper',
  'lightArmor',
  'fullArmor',
  'smoke',
  'flash',
];

export function priceOf(item: ShopItem): number {
  if (item === 'lightArmor') return SHOP.lightArmor.price;
  if (item === 'fullArmor') return SHOP.fullArmor.price;
  if (item === 'smoke') return SHOP.smoke.price;
  if (item === 'flash') return SHOP.flash.price;
  return WEAPONS[item].price;
}

/** アーマーを買う意味があるか(今のアーマーより多くなるときだけ買える) */
export function armorAfterBuy(item: 'lightArmor' | 'fullArmor', armor: number): number | null {
  const a = SHOP[item].armor;
  return a > armor ? a : null;
}

/**
 * ダメージを受ける。アーマーが残っている間は、ダメージの armorAbsorb(50%)をアーマーが引き受ける。
 * アーマーが足りない分は体力で受ける。
 */
export function applyDamage(hp: number, armor: number, dmg: number): { hp: number; armor: number } {
  const toArmor = Math.min(armor, Math.round(dmg * PLAYER.armorAbsorb));
  return { hp: Math.max(0, hp - (dmg - toArmor)), armor: armor - toArmor };
}

/** 段階と攻守から、刻みの計算の条件を作る(サーバーとクライアントの予測で同じものを使う) */
export function stepOptionsFor(phase: string, team: string): StepOptions {
  if (phase === 'buy') return { bounds: BUY_ZONES[team as Side] ?? null, canFire: false };
  if (phase === 'matchEnd') return { canFire: false };
  return {};
}
