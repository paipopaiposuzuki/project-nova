import { MapSchema, Schema, type, view } from '@colyseus/schema';
import { DEFAULT_BOT_LEVEL, type BotLevel, type PlayerSimState } from '@nova/shared';

export type Team = 'attack' | 'defense';

/**
 * プレイヤーの状態。移動と武器のフィールドは shared の PlayerSimState と同じ名前にして、
 * サーバーは stepPlayer() でそのまま書き換え、クライアントは同じ名前で予測と照合をする。
 */
export class PlayerState extends Schema implements PlayerSimState {
  @type('string') name = '';
  /** 今のラウンドの攻守('attack' | 'defense')。前後半で入れ替わる */
  @type('string') team: Team = 'attack';
  /** 固定のチーム(0 / 1) */
  @type('uint8') group = 0;
  @type('boolean') isBot = false;
  @type('uint16') money = 0;
  /** 装置を持っている */
  @type('boolean') hasDevice = false;
  /** 設置・解除を続けている秒数(actKind 1=設置、2=解除、3=端末の起動)。守りの人は、押していないときは解除の保存された秒数 */
  @type('float32') act = 0;
  @type('uint8') actKind = 0;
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
  @type('uint8') nSmoke = 0;
  @type('uint8') nFlash = 0;
  /** フラッシュで見えない残り秒数 */
  @type('float32') blind = 0;
}

/** ラウンドの進行 */
export class RoundState extends Schema {
  /** 'waiting' | 'lobby' | 'buy' | 'combat' | 'end' | 'matchEnd' */
  @type('string') phase = 'waiting';
  /** 何ラウンド目か(1〜) */
  @type('uint8') num = 0;
  /** 今の段階の残り秒数 */
  @type('float32') timeLeft = 0;
  @type('uint8') score0 = 0;
  @type('uint8') score1 = 0;
  /** 終わったラウンドの勝ち('attack' | 'defense' | '') */
  @type('string') winner = '';
  /** 'eliminated' | 'detonated' | 'defused' | 'timeout' | '' */
  @type('string') reason = '';
  /** 試合に勝ったチーム(-1 = まだ) */
  @type('int8') matchWinner = -1;
  @type('uint8') teamSize = 3;
  /** 部屋にいる人と Bot の数(見えている人しか届かないので、人数はここで知らせる) */
  @type('uint8') humans = 0;
  @type('uint8') bots = 0;
  /** 中央の端末:'' なし | 'closed' まだ使えない | 'ready' 使える | 'used' 使い終わった */
  @type('string') terminal = '';
}

/** 装置 */
export class DeviceState extends Schema {
  /** 'none' | 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded' */
  @type('string') status = 'none';
  @type('string') carrier = '';
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
  /** 'A' | 'B' | '' */
  @type('string') site = '';
  /** 爆発までの秒数 */
  @type('float32') timeLeft = 0;
}

/** 床に落ちている武器 */
export class DropState extends Schema {
  /** 武器の番号(WEAPON_IDS) */
  @type('int8') w = 0;
  @type('uint8') ammo = 0;
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
}

/** 飛んでいる投げ物と、広がったスモーク */
export class GrenadeState extends Schema {
  /** 'smoke' | 'flash' */
  @type('string') kind = 'smoke';
  /** 'fly' | 'smoke' */
  @type('string') state = 'fly';
  @type('number') x = 0;
  @type('number') y = 0;
  @type('number') z = 0;
  /** スモークの残り秒数 */
  @type('float32') left = 0;
  /** フラッシュで晴れている残り秒数(0 なら、いつもどおり視線を遮る) */
  @type('float32') clear = 0;
}

/**
 * 得点表の1行。全員に届くので、見えない敵の手がかりになるもの(位置・体力・所持金・生死)は入れない。
 * 倒した数と倒された数は、撃破ログ(全員に届く)からわかる範囲。
 */
export class ScoreState extends Schema {
  @type('string') name = '';
  /** 固定のチーム(0 / 1) */
  @type('uint8') group = 0;
  @type('boolean') isBot = false;
  @type('uint16') kills = 0;
  @type('uint16') deaths = 0;
  /** つながっているか(切れている間は false) */
  @type('boolean') connected = true;
  /** 試合のあと「もう1回」を選んだ */
  @type('boolean') again = false;
}

export class MatchState extends Schema {
  /** 部屋を作った人(待合室で開始を押せる) */
  @type('string') host = '';
  /** 友達と遊ぶ部屋(待合室で集まってから始める)か */
  @type('boolean') lobby = false;
  /** Bot の強さ('easy' | 'normal' | 'hard')。待合室では部屋を作った人が選ぶ */
  @type('string') botLevel: BotLevel = DEFAULT_BOT_LEVEL;
  @type({ map: GrenadeState }) grenades = new MapSchema<GrenadeState>();
  /**
   * プレイヤー。@view() なので、各クライアントには StateView に入れた人だけが届く
   * (壁の向こうの敵は送らない。MatchRoom.updateViews)
   */
  @view() @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
  /** 得点表(players と違い、全員の分がいつも届く) */
  @type({ map: ScoreState }) scores = new MapSchema<ScoreState>();
  @type(RoundState) round = new RoundState();
  @type(DeviceState) device = new DeviceState();
  @type({ map: DropState }) drops = new MapSchema<DropState>();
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
  @type('boolean') use = false;
  @type('boolean') drop = false;
  @type('boolean') pickup = false;
}
