/** 通信まわりの定数。 */

export const ROOM_NAME = 'match';

/** サーバーの更新回数(回/秒) */
export const TICK_RATE = 30;

/**
 * 巻き戻し判定の上限(ms)。仕様は200msだが、必要な巻き戻しは「他プレイヤー表示の遅れ100ms + 往復の遅延」なので、
 * 200msだと往復100msまでしか合わない。往復200msでも当たるよう350msにしている(ユーザー確認待ち)
 */
export const MAX_REWIND_MS = 350;

/** 他プレイヤーの表示を遅らせる量(ms) */
export const INTERP_DELAY_MS = 100;

export const DEFAULT_SERVER_PORT = 2567;

/** 計算の刻み(回/秒)。1つの入力 = 1刻み */
export const SIM_RATE = 60;
/** 状態の配信(回/秒) */
export const PATCH_RATE = 30;
/** 入力をため込める刻み数の上限(パケットが詰まった後の追いつき用。これ以上は速く動けない) */
export const MAX_INPUT_CREDIT = 8;

/** サーバー → 撃った人以外:誰かが撃った(弾道の表示と音) */
export interface ShotMsg {
  /** 撃った人の sessionId */
  id: string;
  /** 武器の番号(WEAPON_IDS) */
  w: number;
  /** 銃口のあたり [x, y, z] */
  o: [number, number, number];
  /** 弾の止まった点(最大4粒) */
  e: [number, number, number][];
}

/** サーバー → 撃った人:当たった */
export interface HitMsg {
  /** 当てた相手の sessionId */
  id: string;
  dmg: number;
  head: boolean;
  kill: boolean;
  /** 当たった点 */
  at: [number, number, number];
}

/** サーバー → 全員:倒した */
export interface KillMsg {
  killer: string;
  victim: string;
  /** 武器の番号(WEAPON_IDS) */
  w: number;
  head: boolean;
}

/** クライアント → サーバー:武器を買う(フェーズ2はお金なし) */
export interface BuyMsg {
  weapon: string;
}
