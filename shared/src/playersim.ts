/**
 * プレイヤー1人の固定刻み計算(移動+武器)。サーバーとクライアントの予測で同じものを使う。
 * 1つの入力 = 1刻み(MOVE_DT)。試作の move() → weaponUpdate() → 反動の戻り の順。
 */
import {
  GRENADES,
  KNIFE,
  WEAPONS,
  WEAPON_IDS,
  type GrenadeKind,
  type WeaponDef,
  type WeaponId,
} from '../config/weapons.ts';
import {
  applyShotRecoil,
  recoverRecoil,
  shotDirection,
  spreadFor,
  spreadOffset,
  type RecoilState,
} from './combat.ts';
import { SOLIDS } from './map.ts';
import { clamp, type Vec3 } from './math.ts';
import { eyeHeight, horizontalSpeed, stepMove, type MoveState } from './movement.ts';
import { shotRng } from './rng.ts';

/** 1刻みぶんの入力(通信で送るもの) */
export interface PlayerCommand {
  /** 前 +1 / 後ろ -1 */
  forward: number;
  /** 右 +1 / 左 -1 */
  strafe: number;
  jump: boolean;
  crouch: boolean;
  walk: boolean;
  /** 引き金を引いている */
  fire: boolean;
  /** この刻みでリロードを押した */
  reload: boolean;
  /** この刻みでスコープを切り替えた */
  scope: boolean;
  /** この刻みで選んだもの:0=なし、1=メイン、2=サブ、3=ナイフ、4=スモーク、5=フラッシュ、9=直前の武器(Q) */
  slot: number;
  /** 視点の左右(ラジアン、-π〜π) */
  yaw: number;
  /** 視点の上下(ラジアン) */
  pitch: number;
  /** F を押している(設置・解除。押している間は歩けない) */
  use: boolean;
  /** この刻みで G を押した(持っている武器を捨てる) */
  drop: boolean;
  /** この刻みで E を押した(近くの武器を拾う) */
  pickup: boolean;
}

export const emptyCommand = (): PlayerCommand => ({
  forward: 0,
  strafe: 0,
  jump: false,
  crouch: false,
  walk: false,
  fire: false,
  reload: false,
  scope: false,
  slot: 0,
  yaw: 0,
  pitch: 0,
  use: false,
  drop: false,
  pickup: false,
});

/** 刻みの計算の条件(ラウンドの段階で変わる。サーバーとクライアントで同じものを渡す) */
export interface StepOptions {
  /** 購入フェーズ:この範囲の外へは出られない */
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  /** false なら撃てない(購入フェーズ) */
  canFire?: boolean;
}

/** 武器の状態。武器は WEAPON_IDS の番号で持つ(-1 = なし) */
export interface WeaponSimState extends RecoilState {
  w1: number;
  w2: number;
  cur: number;
  last: number;
  ammo1: number;
  ammo2: number;
  /** 次に撃てるまでの秒数 */
  fireCd: number;
  /** リロードの残り秒数 */
  reloading: number;
  /** リロード音の段階 0〜3 */
  rStage: number;
  /** 持ち替えの残り秒数 */
  swapT: number;
  scoped: boolean;
  /** 撃った数(乱数の種に使う) */
  shots: number;
  /** 引き金を一度離すまで撃てない(単発の武器、弾切れ) */
  latch: boolean;
  /** 持っている投げ物の数 */
  nSmoke: number;
  nFlash: number;
}

/** 枠の番号 */
export const SLOT = { primary: 1, secondary: 2, knife: 3, smoke: 4, flash: 5, last: 9 } as const;

export type PlayerSimState = MoveState & WeaponSimState;

export const weaponIndex = (id: WeaponId) => WEAPON_IDS.indexOf(id);
export const weaponAt = (i: number): WeaponId | null => WEAPON_IDS[i] ?? null;

export function initWeapons(s: WeaponSimState, primary: WeaponId | null, secondary: WeaponId) {
  s.w1 = primary ? weaponIndex(primary) : -1;
  s.w2 = weaponIndex(secondary);
  s.cur = primary ? 1 : 2;
  s.last = primary ? 2 : 1;
  s.ammo1 = primary ? WEAPONS[primary].mag : 0;
  s.ammo2 = WEAPONS[secondary].mag;
  s.fireCd = 0;
  s.reloading = 0;
  s.rStage = 0;
  s.swapT = 0;
  s.scoped = false;
  s.recP = 0;
  s.recY = 0;
  s.spray = 0;
  s.sprayIdle = 1;
  s.latch = false;
  s.nSmoke ??= 0;
  s.nFlash ??= 0;
}

/** 今持っている銃(ナイフや投げ物を持っているときは null) */
export function heldWeapon(s: WeaponSimState): WeaponDef | null {
  if (s.cur !== 1 && s.cur !== 2) return null;
  const id = weaponAt(s.cur === 1 ? s.w1 : s.w2);
  return id ? WEAPONS[id] : null;
}

/** 今手に持っているもの */
export type HeldKind = 'gun' | 'knife' | GrenadeKind | 'none';
export function heldKind(s: WeaponSimState): HeldKind {
  if (s.cur === SLOT.knife) return 'knife';
  if (s.cur === SLOT.smoke) return 'smoke';
  if (s.cur === SLOT.flash) return 'flash';
  return heldWeapon(s) ? 'gun' : 'none';
}

/** その枠に持ち替えられるか */
export function hasSlot(s: WeaponSimState, slot: number): boolean {
  if (slot === 1) return s.w1 >= 0;
  if (slot === 2) return s.w2 >= 0;
  if (slot === SLOT.knife) return true;
  if (slot === SLOT.smoke) return s.nSmoke > 0;
  if (slot === SLOT.flash) return s.nFlash > 0;
  return false;
}

function swapTime(s: WeaponSimState, slot: number): number {
  if (slot === SLOT.knife) return KNIFE.swap;
  if (slot === SLOT.smoke) return GRENADES.smoke.swap;
  if (slot === SLOT.flash) return GRENADES.flash.swap;
  const id = weaponAt(slot === 1 ? s.w1 : s.w2);
  return id ? WEAPONS[id].swap : 0.5;
}

/** 投げ物を投げたあとなどに持つもの:メイン → サブ → ナイフ */
function bestSlot(s: WeaponSimState): number {
  return s.w1 >= 0 ? 1 : s.w2 >= 0 ? 2 : SLOT.knife;
}
export const ammoOf = (s: WeaponSimState) => (s.cur === 1 ? s.ammo1 : s.cur === 2 ? s.ammo2 : 0);
const setAmmo = (s: WeaponSimState, n: number) => {
  if (s.cur === 1) s.ammo1 = n;
  else s.ammo2 = n;
};

/** 1回の射撃(ショットガンは粒の数だけ向きがある) */
export interface Shot {
  weapon: WeaponId;
  origin: Vec3;
  dirs: Vec3[];
}

/** ナイフを振った */
export interface Swing {
  origin: Vec3;
  dir: Vec3;
}

/** 投げ物を投げた */
export interface Throw {
  kind: GrenadeKind;
  origin: Vec3;
  vel: Vec3;
}

/** 1刻みで起きたこと(音や演出に使う。サーバーは shot / swing / thrown を使う) */
export interface StepEvents {
  shot: Shot | null;
  swing: Swing | null;
  thrown: Throw | null;
  landed: boolean;
  reloadStarted: boolean;
  /** リロード音の段階が進んだ(1〜3) */
  reloadStage: number;
  swapped: boolean;
  scopeToggled: boolean;
}

function switchTo(s: WeaponSimState, slot: number): boolean {
  if (slot === s.cur || !hasSlot(s, slot)) return false;
  s.last = s.cur;
  s.cur = slot;
  s.reloading = 0;
  s.scoped = false;
  s.swapT = swapTime(s, slot);
  return true;
}

function startReload(s: WeaponSimState, w: WeaponDef): boolean {
  if (s.reloading > 0 || ammoOf(s) >= w.mag) return false;
  s.reloading = w.reload;
  s.rStage = 0;
  s.scoped = false;
  return true;
}

/**
 * 1刻み進める。s を書き換える。seed はプレイヤーごとの乱数の種。
 * 撃ったときは、撃つ直前の反動を足した向きで弾を出す(試作と同じ)。
 */
export function stepPlayer(
  s: PlayerSimState,
  c: PlayerCommand,
  dt: number,
  seed: number,
  opts: StepOptions = {},
): StepEvents {
  const ev: StepEvents = {
    shot: null,
    swing: null,
    thrown: null,
    landed: false,
    reloadStarted: false,
    reloadStage: 0,
    swapped: false,
    scopeToggled: false,
  };
  // F(設置・解除)を押している間は歩けない
  const still = c.use;
  ev.landed = stepMove(
    s,
    {
      forward: still ? 0 : c.forward,
      strafe: still ? 0 : c.strafe,
      jump: still ? false : c.jump,
      crouch: c.crouch,
      walk: c.walk,
      yaw: c.yaw,
    },
    dt,
    SOLIDS,
  ).landed;
  const b = opts.bounds;
  if (b) {
    if (s.x < b.minX || s.x > b.maxX) {
      s.x = clamp(s.x, b.minX, b.maxX);
      s.vx = 0;
    }
    if (s.z < b.minZ || s.z > b.maxZ) {
      s.z = clamp(s.z, b.minZ, b.maxZ);
      s.vz = 0;
    }
  }

  // 持ち替え・リロード・スコープ(キーを押した刻みに一度だけ)
  if (c.slot >= 1 && c.slot <= 5) ev.swapped = switchTo(s, c.slot);
  else if (c.slot === SLOT.last) ev.swapped = switchTo(s, hasSlot(s, s.last) ? s.last : bestSlot(s));
  // 持っていた投げ物がなくなった、銃を落としたなど
  if (!hasSlot(s, s.cur)) {
    s.cur = bestSlot(s);
    s.swapT = swapTime(s, s.cur);
  }
  const kind = heldKind(s);
  const ready = s.swapT <= 0 && opts.canFire !== false && !c.use;
  if (kind === 'knife' || kind === 'smoke' || kind === 'flash') {
    s.fireCd -= dt;
    s.swapT -= dt;
    if (!c.fire && !c.scope) s.latch = false;
    if (kind === 'knife') {
      if (c.fire && ready && s.fireCd <= 0) {
        s.fireCd = Math.max(s.fireCd, -dt) + 1 / KNIFE.rate;
        ev.swing = {
          origin: { x: s.x, y: s.y + eyeHeight(s), z: s.z },
          dir: shotDirection(c.yaw, clamp(c.pitch, -1.55, 1.55)),
        };
      }
    } else if ((c.fire || c.scope) && ready && !s.latch) {
      // 左クリックで遠く、右クリックで近くへ投げる
      const speed = c.fire ? GRENADES.throwSpeed : GRENADES.lobSpeed;
      const d = shotDirection(c.yaw, clamp(c.pitch + 0.08, -1.55, 1.55));
      ev.thrown = {
        kind,
        origin: { x: s.x, y: s.y + eyeHeight(s) - 0.1, z: s.z },
        vel: { x: d.x * speed + s.vx * 0.6, y: d.y * speed + s.vy * 0.3, z: d.z * speed + s.vz * 0.6 },
      };
      if (kind === 'smoke') s.nSmoke--;
      else s.nFlash--;
      s.latch = true;
      const back = hasSlot(s, s.last) && s.last !== s.cur ? s.last : bestSlot(s);
      s.last = s.cur;
      s.cur = back;
      s.swapT = swapTime(s, back);
    }
    recoverRecoil(s, dt);
    return ev;
  }
  const w = heldWeapon(s);
  if (!w) return ev;
  if (c.reload) ev.reloadStarted = startReload(s, w);
  if (c.scope && w.scope && s.swapT <= 0 && s.reloading <= 0) {
    s.scoped = !s.scoped;
    ev.scopeToggled = true;
  }

  // 試作の weaponUpdate
  s.fireCd -= dt;
  s.swapT -= dt;
  if (s.reloading > 0) {
    s.reloading -= dt;
    const f = 1 - s.reloading / w.reload;
    if (s.rStage === 0 && f > 0.25) ev.reloadStage = s.rStage = 1;
    if (s.rStage === 1 && f > 0.68) ev.reloadStage = s.rStage = 2;
    if (s.rStage === 2 && f > 0.9) ev.reloadStage = s.rStage = 3;
    if (s.reloading <= 0) {
      s.reloading = 0;
      setAmmo(s, w.mag);
    }
  }
  if (!c.fire) s.latch = false;
  if (
    c.fire &&
    !s.latch &&
    s.fireCd <= 0 &&
    s.reloading <= 0 &&
    s.swapT <= 0 &&
    opts.canFire !== false &&
    !c.use
  ) {
    if (ammoOf(s) > 0) {
      ev.shot = fire(s, c, w, seed);
      // 端数を持ち越して、刻みに丸めても平均の連射速度が武器の値になるようにする
      s.fireCd = Math.max(s.fireCd, -dt) + 1 / w.rate;
      if (!w.auto) s.latch = true;
    } else {
      ev.reloadStarted = startReload(s, w);
      s.latch = true;
    }
  }
  recoverRecoil(s, dt);
  return ev;
}

function fire(s: PlayerSimState, c: PlayerCommand, w: WeaponDef, seed: number): Shot {
  const rng = shotRng(seed, s.shots);
  s.shots++;
  setAmmo(s, ammoOf(s) - 1);
  const spread = spreadFor(w, {
    speed: horizontalSpeed(s),
    ground: s.ground,
    crouch: s.cr,
    scoped: s.scoped,
    spray: s.spray,
  });
  const pitch = clamp(c.pitch + s.recP, -1.55, 1.55);
  const yaw = c.yaw + s.recY;
  const dirs: Vec3[] = [];
  for (let i = 0; i < (w.pellets || 1); i++) {
    const o = spreadOffset(rng, spread);
    dirs.push(shotDirection(yaw, pitch, o.x, o.y));
  }
  applyShotRecoil(s, w, rng);
  return { weapon: w.id, origin: { x: s.x, y: s.y + eyeHeight(s), z: s.z }, dirs };
}

/** 武器を持たせる(購入)。その武器の枠に入れて満タンにし、持ち替える */
export function equipWeapon(s: WeaponSimState, id: WeaponId) {
  const w = WEAPONS[id];
  if (w.slot === 1) {
    s.w1 = weaponIndex(id);
    s.ammo1 = w.mag;
  } else {
    s.w2 = weaponIndex(id);
    s.ammo2 = w.mag;
  }
  if (s.cur !== w.slot) {
    s.last = s.cur;
    s.cur = w.slot;
  }
  s.reloading = 0;
  s.scoped = false;
  s.swapT = w.swap;
}

/** 手に持っているものの名前(見た目を選ぶのに使う) */
export type ItemId = WeaponId | 'knife' | GrenadeKind;
export function heldItem(s: WeaponSimState): ItemId | null {
  if (s.cur === SLOT.knife) return 'knife';
  if (s.cur === SLOT.smoke) return 'smoke';
  if (s.cur === SLOT.flash) return 'flash';
  return weaponAt(s.cur === 1 ? s.w1 : s.w2);
}
