/**
 * クライアントの状態。移動と武器の状態は shared の PlayerSimState(オンラインでは予測中の値)、
 * ここにあるのは視点・入力・演出用の値。
 */
import {
  DEFAULT_BOT_LEVEL,
  WEAPONS,
  createMoveState,
  initWeapons,
  weaponAt,
  type BotLevel,
  type PlayerSimState,
  type WeaponDef,
  type WeaponId,
} from '@nova/shared';

import type { ScoreRow } from './board.ts';

/** 視点(マウスで直接動かす。入力として送る) */
export const player = { yaw: 0, pitch: 0 };

/** 描画に使う自分の位置(刻みの間を補間した値) */
export interface View {
  x: number;
  y: number;
  z: number;
  cr: number;
}

export function newSim(x = 0, z = 26): PlayerSimState {
  const s = { ...createMoveState(x, 0, z) } as PlayerSimState;
  initWeapons(s, 'rifle', 'classic');
  s.shots = 0;
  return s;
}

export const self = {
  /** 今の自分の状態を返す(オンラインなら予測中の値) */
  sim: newSim(),
  view: { x: 0, y: 0, z: 26, cr: 0 } as View,
  alive: true,
  hp: 100,
  armor: 0,
  kills: 0,
  team: 'attack' as 'attack' | 'defense',
  money: 0,
  hasDevice: false,
  /** 設置・解除を続けている秒数と種類(1=設置、2=解除) */
  act: 0,
  actKind: 0,
  /** フラッシュで見えない残り秒数 */
  blind: 0,
};

/** ラウンドの進行(サーバーの写し。オフラインでは練習場のまま) */
export interface RoundView {
  phase: string;
  num: number;
  timeLeft: number;
  score0: number;
  score1: number;
  winner: string;
  reason: string;
  matchWinner: number;
  teamSize: number;
  humans: number;
  bots: number;
  /** 中央の端末:'' なし | 'closed' | 'ready' | 'used' */
  terminal: string;
}
export interface DeviceView {
  status: string;
  carrier: string;
  x: number;
  y: number;
  z: number;
  site: string;
  timeLeft: number;
}
export interface DropView {
  w: number;
  ammo: number;
  x: number;
  y: number;
  z: number;
}
export const world = {
  online: false,
  /** 通信が切れて、つなぎ直しているところ */
  reconnecting: false,
  /** 部屋を作ったPCの LAN の IP(招待 URL 用) */
  lan: [] as string[],
  /** 招待 URL に使う画面の住所(空なら、今開いている場所) */
  publicUrl: '',
  /** 自分のチーム(0 / 1) */
  group: 0,
  /** 部屋の Bot の強さ */
  botLevel: DEFAULT_BOT_LEVEL as BotLevel,
  round: null as RoundView | null,
  /** 得点表(全員の分が届く) */
  scores: null as { forEach(fn: (row: ScoreRow, id: string) => void): void } | null,
  /** 友達の部屋か(すぐ対戦の部屋では、チーム替えを出さない) */
  lobby: false,
  device: null as DeviceView | null,
  drops: new Map<string, DropView>(),
};

export const G = {
  locked: false,
  buyOpen: false,
  rulesOpen: false,
  settingsOpen: false,
  mouseDown: false,
  keys: {} as Record<string, boolean>,
  /** 次の入力で一度だけ送るもの(キーを押した瞬間の操作) */
  pend: { fire: false, reload: false, scope: false, slot: 0, drop: false, pickup: false, spec: false },

  // 演出用
  vmKick: 0,
  flashT: 0,
  fireT: 9,
  /** 投げ物を投げた手の動き(秒) */
  throwT: 0,
  bobT: 0,
  hmT: 0,
  shake: 0,
  fovKick: 0,
  stepD: 0,
  playT: 0,
  lastKill: -9,
  streak: 0,
  swayX: 0,
  swayY: 0,
  time: 0,
};

export const stats = { shots: 0, hits: 0, heads: 0, kills: 0 };

export const sim = () => self.sim;
export const wid = (): WeaponId => weaponAt(self.sim.cur === 1 ? self.sim.w1 : self.sim.w2) ?? 'classic';
export const curWeapon = (): WeaponDef => WEAPONS[wid()];
export const loadoutName = (slot: 1 | 2) => {
  const id = weaponAt(slot === 1 ? self.sim.w1 : self.sim.w2);
  return id ? WEAPONS[id].name : '-';
};
