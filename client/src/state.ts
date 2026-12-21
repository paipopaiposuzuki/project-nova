/** 試作で散らばっていた状態をまとめたもの。各モジュールはここを読み書きする。 */
import { WEAPONS, createMoveState, createRecoil, type WeaponId, type WeaponSlot } from '@nova/shared';

export const player = {
  move: createMoveState(0, 0, 26),
  /** 描画の補間用:1刻み前の位置 */
  prev: { x: 0, y: 0, z: 26 },
  yaw: 0,
  pitch: 0,
};

export const ammoInit = () =>
  Object.fromEntries(Object.keys(WEAPONS).map((k) => [k, WEAPONS[k as WeaponId].mag]));

export const G = {
  locked: false,
  buyOpen: false,
  started: false,
  mouseDown: false,
  keys: {} as Record<string, boolean>,

  loadout: { 1: 'rifle', 2: 'classic' } as Record<WeaponSlot, WeaponId>,
  cur: 1 as WeaponSlot,
  last: 2 as WeaponSlot,
  ammo: ammoInit() as Record<WeaponId, number>,
  fireCd: 0,
  reloading: 0,
  rStage: 0,
  swapT: 0,
  scoped: false,
  recoil: createRecoil(),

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

export const wid = () => G.loadout[G.cur];
export const curWeapon = () => WEAPONS[wid()];
