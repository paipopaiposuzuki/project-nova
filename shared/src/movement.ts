/**
 * プレイヤーの移動(試作の move() と同じ計算)。サーバーとクライアントの両方で使う。
 * 結果がそろうよう、固定刻み MOVE_DT ごとに呼ぶ。
 */
import { overlapsBox } from './collision.ts';
import { clamp, type AABB } from './math.ts';

/** 移動計算の刻み(秒) */
export const MOVE_DT = 1 / 60;

export const BODY = {
  radius: 0.35,
  height: 1.8,
  /** しゃがみで縮む高さ */
  crouchDrop: 0.5,
  /** 目の高さ(立ち) */
  eye: 1.62,
} as const;

export const SPEED = {
  run: 6.75,
  walk: 3.7,
  crouch: 2.6,
  jump: 7,
  gravity: 20,
  accelGround: 16,
  accelAir: 2.5,
  crouchRate: 8,
} as const;

export interface MoveState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ground: boolean;
  /** しゃがみ具合 0〜1 */
  cr: number;
}

export interface MoveInput {
  /** 前 +1 / 後ろ -1 */
  forward: number;
  /** 右 +1 / 左 -1 */
  strafe: number;
  jump: boolean;
  crouch: boolean;
  walk: boolean;
  yaw: number;
}

export interface MoveResult {
  /** 強く着地した(試作では -6m/s より速く落ちたとき) */
  landed: boolean;
}

export const createMoveState = (x = 0, y = 0, z = 0): MoveState => ({
  x,
  y,
  z,
  vx: 0,
  vy: 0,
  vz: 0,
  ground: true,
  cr: 0,
});

export const bodyHeight = (s: MoveState) => BODY.height - BODY.crouchDrop * s.cr;
export const eyeHeight = (s: MoveState) => BODY.eye - BODY.crouchDrop * s.cr;
export const horizontalSpeed = (s: MoveState) => Math.hypot(s.vx, s.vz);

/** 1刻みぶん動かす。s を書き換える */
export function stepMove(s: MoveState, inp: MoveInput, dt: number, solids: readonly AABB[]): MoveResult {
  const R = BODY.radius;
  s.cr = clamp(s.cr + (inp.crouch ? 1 : -1) * dt * SPEED.crouchRate, 0, 1);
  const f = clamp(inp.forward, -1, 1);
  const st = clamp(inp.strafe, -1, 1);
  const sy = Math.sin(inp.yaw);
  const cy = Math.cos(inp.yaw);
  let wx = -sy * f + cy * st;
  let wz = -cy * f - sy * st;
  const l = Math.hypot(wx, wz);
  if (l > 0) {
    wx /= l;
    wz /= l;
  }
  const max = inp.crouch ? SPEED.crouch : inp.walk ? SPEED.walk : SPEED.run;
  const k = Math.min(1, (s.ground ? SPEED.accelGround : SPEED.accelAir) * dt);
  s.vx += (wx * max - s.vx) * k;
  s.vz += (wz * max - s.vz) * k;
  if (inp.jump && s.ground) {
    s.vy = SPEED.jump;
    s.ground = false;
  }
  s.vy -= SPEED.gravity * dt;
  const h = bodyHeight(s);
  const wasAir = !s.ground;
  const vy = s.vy;

  s.x += s.vx * dt;
  for (const b of solids)
    if (overlapsBox(s, R, h, b)) {
      s.x = s.vx > 0 ? b.min.x - R - 0.001 : b.max.x + R + 0.001;
      s.vx = 0;
    }
  s.z += s.vz * dt;
  for (const b of solids)
    if (overlapsBox(s, R, h, b)) {
      s.z = s.vz > 0 ? b.min.z - R - 0.001 : b.max.z + R + 0.001;
      s.vz = 0;
    }
  s.y += s.vy * dt;
  s.ground = false;
  if (s.y <= 0) {
    s.y = 0;
    s.vy = 0;
    s.ground = true;
  }
  for (const b of solids)
    if (overlapsBox(s, R, h, b)) {
      if (s.vy <= 0) {
        s.y = b.max.y;
        s.ground = true;
      } else s.y = b.min.y - h;
      s.vy = 0;
    }
  return { landed: wasAir && s.ground && vy < -6 };
}
