/**
 * クライアントの状態。移動と武器の状態は shared の PlayerSimState(オンラインでは予測中の値)、
 * ここにあるのは視点・入力・演出用の値。
 */
import {
  WEAPONS,
  createMoveState,
  initWeapons,
  weaponAt,
  type PlayerSimState,
  type WeaponDef,
  type WeaponId,
} from '@nova/shared';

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
};

export const G = {
  locked: false,
  buyOpen: false,
  started: false,
  mouseDown: false,
  keys: {} as Record<string, boolean>,
  /** 次の入力で一度だけ送るもの(キーを押した瞬間の操作) */
  pend: { fire: false, reload: false, scope: false, slot: 0 },

  // 演出用
  vmKick: 0,
  flashT: 0,
  fireT: 9,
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
