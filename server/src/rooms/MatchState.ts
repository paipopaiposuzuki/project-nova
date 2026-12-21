import { MapSchema, Schema, type } from '@colyseus/schema';
import type { PlayerSimState } from '@nova/shared';

export type Team = 'attack' | 'defense';

/**
 * プレイヤーの状態。移動と武器のフィールドは shared の PlayerSimState と同じ名前にして、
 * サーバーは stepPlayer() でそのまま書き換え、クライアントは同じ名前で予測と照合をする。
 */
export class PlayerState extends Schema implements PlayerSimState {
  @type('string') name = '';
  /** 'attack' | 'defense' */
  @type('string') team: Team = 'attack';
  /** 弾のぶれの乱数の種 */
  @type('uint32') seed = 0;
  @type('boolean') alive = true;
  @type('uint8') hp = 100;
  @type('uint8') armor = 0;
  @type('uint16') kills = 0;
  @type('uint16') deaths = 0;

  // 移動(shared/src/movement.ts)
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
  @type('number') vx = 0;
  @type('number') vy = 0;
  @type('number') vz = 0;
  @type('boolean') ground = true;
  @type('number') cr = 0;
  /** 視点(他プレイヤーの表示用。本人の分は入力から決まる) */
  @type('float32') yaw = 0;
  @type('float32') pitch = 0;

  // 武器(shared/src/playersim.ts)
  @type('int8') w1 = -1;
  @type('int8') w2 = 0;
  @type('uint8') cur = 2;
  @type('uint8') last = 1;
  @type('uint8') ammo1 = 0;
  @type('uint8') ammo2 = 0;
  @type('number') fireCd = 0;
  @type('number') reloading = 0;
  @type('uint8') rStage = 0;
  @type('number') swapT = 0;
  @type('boolean') scoped = false;
  @type('number') recP = 0;
  @type('number') recY = 0;
  @type('number') spray = 0;
  @type('number') sprayIdle = 1;
  @type('uint32') shots = 0;
  @type('boolean') latch = false;
}

export class MatchState extends Schema {
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
}

/** クライアントから届く1刻みぶんの入力(shared の PlayerCommand と同じ形) */
export class PlayerInput extends Schema {
  @type('int8') forward = 0;
  @type('int8') strafe = 0;
  @type('boolean') jump = false;
  @type('boolean') crouch = false;
  @type('boolean') walk = false;
  @type('boolean') fire = false;
  @type('boolean') reload = false;
  @type('boolean') scope = false;
  @type('uint8') slot = 0;
  @type('float32') yaw = 0;
  @type('float32') pitch = 0;
}
