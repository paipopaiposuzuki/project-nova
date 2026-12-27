/** 通信まわりの定数。 */

export const ROOM_NAME = 'match';

/**
 * 通信の形の番号。画面とサーバーは別々に更新されるので、食い違ったまま遊ばないように /health で比べる。
 * このファイルか server/src/rooms/MatchState.ts の形を変えたら1つ増やす(server/test/protocol.test.ts が知らせる)
 */
export const PROTOCOL = 5;

/** 部屋の番号として受け付ける形(招待 URL の ?room=) */
export const ROOM_ID_PATTERN = /^[\w-]{6,20}$/;

/** サーバーの更新回数(回/秒) */
export const TICK_RATE = 30;

/**
 * 巻き戻し判定の上限(ms)。必要な巻き戻しは「他プレイヤー表示の遅れ100ms + 往復の遅延」なので、
 * 当初の200msでは往復100msまでしか合わない。往復約250msまで当たるよう350msにした(2026-12-21 決定)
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
  /** 名前(見えていない相手の名前も出せるように) */
  kn: string;
  vn: string;
}

/** サーバー → 撃たれた本人だけ:どちらから撃たれたか。位置は送らない */
export interface HurtMsg {
  /** 撃った人のほうを向いたときの視点の角度(yaw、ラジアン) */
  dir: number;
}

/** サーバー → 倒された本人だけ:だれに、何で、どこから倒されたか */
export interface DeathMsg {
  name: string;
  /** 武器の番号(WEAPON_IDS、ナイフは KNIFE_INDEX) */
  w: number;
  head: boolean;
  /** 相手との距離(m) */
  dist: number;
  /** 相手の残り体力 */
  hp: number;
  /** 倒された瞬間の相手の位置(その後の動きは送らない) */
  x: number;
  z: number;
}

/** サーバー → 近くの人:足音(見えていない相手の足音も聞こえるように) */
export interface StepMsg {
  x: number;
  z: number;
}

/** サーバー → 近くの人(敵にも):解除を始めた音。離したことは知らせない */
export interface DefuseMsg {
  x: number;
  z: number;
}

/** サーバー → 全員:中央の端末が起動した */
export interface TerminalMsg {
  /** 自分のチームが起動したか */
  ally: boolean;
  /** 起動した瞬間の、生きている敵の位置 [x, z]。起動したチームにだけ入る(その後の動きは送らない) */
  at: [number, number][];
}

/** サーバー → 味方だけ:合図(中クリック)。位置と種類はサーバーが決める */
export interface MarkMsg {
  /** 出した人の sessionId(1人の印は1つ。次を出すと移る) */
  id: string;
  /** 'enemy' = 見えている敵を指した / 'here' = それ以外 */
  kind: 'enemy' | 'here';
  x: number;
  y: number;
  z: number;
}

/** 足音と、解除を始めた音が届く距離(m) */
export const STEP_HEAR_RANGE = 30;

/** クライアント → サーバー:武器を買う(フェーズ2はお金なし) */
export interface BuyMsg {
  weapon: string;
}

/** サーバー → 全員:投げ物の出来事(音と演出) */
export interface NadeMsg {
  /** 'throw' | 'bounce' | 'flash' | 'smoke' */
  e: string;
  x: number;
  y: number;
  z: number;
}

/** サーバー → 撃った人以外:ナイフを振った(音) */
export interface SwingMsg {
  id: string;
  hit: boolean;
}

/** サーバー → 入った人:招待 URL を作るための情報 */
export interface HelloMsg {
  /** 部屋を作ったPCの LAN の IP(localhost を置き換える) */
  lan: string[];
  /** 招待 URL に使う画面の住所(サーバーの環境変数 NOVA_PUBLIC_URL。なければ空) */
  url: string;
}

/** 撃破の武器の番号:ナイフ */
export const KNIFE_INDEX = -1;
