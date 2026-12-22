/**
 * 武器の数値。試作(reference/nova-prototype.html)の `const W` をもとに、
 * 即死を減らすためダメージ(head / body)を下げ、SMG とライフルの得意な距離を分けた(2026-12-22。docs/design.md「武器の得意距離」)。
 * 調整はこのファイルだけで行う。値を変えるときは docs/design.md も直す。
 */

export type WeaponId = 'classic' | 'sheriff' | 'smg' | 'shotgun' | 'rifle' | 'sniper';

/** 1 = メイン、2 = サブ */
export type WeaponSlot = 1 | 2;

export interface WeaponDef {
  id: WeaponId;
  name: string;
  slot: WeaponSlot;
  price: number;
  /** 頭に当たったときのダメージ(ショットガンは1粒あたり) */
  head: number;
  /** 胴に当たったときのダメージ(ショットガンは1粒あたり) */
  body: number;
  /** 連射(発/秒) */
  rate: number;
  mag: number;
  /** リロード時間(秒) */
  reload: number;
  /** 静止時のぶれ(ラジアン相当) */
  spread: number;
  /** 移動中に足されるぶれ(最高速のとき) */
  move: number;
  /** 連射で1発ごとに足されるぶれ(10発まで) */
  bloom: number;
  /** 反動 */
  kick: number;
  auto: boolean;
  /** 持ち替え時間(秒) */
  swap: number;
  /** ショットガン:粒の数 */
  pellets?: number;
  /** この距離(m)を超えるとダメージが falloffMult 倍になる */
  falloff?: number;
  falloffMult?: number;
  /** スナイパー:スコープあり */
  scope?: boolean;
  /** スナイパー:スコープ中のぶれ */
  scoped?: number;
  /** スナイパー:スコープ中の視野角 */
  zoom?: number;
  /** 見た目・音用:射撃音の高さ */
  snd: number;
  /** 見た目・音用:手元の武器の反動の大きさ */
  sl: number;
  /** 見た目用:画面の揺れ */
  shake: number;
}

// 1行1武器で並べて比べやすくする
// prettier-ignore
export const WEAPONS: Readonly<Record<WeaponId, Readonly<WeaponDef>>> = {
  classic: { id: 'classic', name: '標準ピストル', slot: 2, price: 0, head: 50, body: 20, rate: 6.5, mag: 12, reload: 1.75, spread: 0.004, move: 0.03, bloom: 0, kick: 0.012, auto: false, snd: 2600, sl: 0.12, swap: 0.45, shake: 0.004 },
  sheriff: { id: 'sheriff', name: 'ヘビーピストル', slot: 2, price: 400, head: 85, body: 34, rate: 2.5, mag: 7, reload: 2.25, spread: 0.003, move: 0.05, bloom: 0, kick: 0.05, auto: false, snd: 1100, sl: 0.32, swap: 0.45, shake: 0.012 },
  smg: { id: 'smg', name: 'SMG', slot: 1, price: 1200, head: 42, body: 20, rate: 13, mag: 25, reload: 2.25, spread: 0.009, move: 0.014, bloom: 0.0025, kick: 0.008, auto: true, falloff: 15, falloffMult: 0.7, snd: 3000, sl: 0.1, swap: 0.5, shake: 0.003 },
  shotgun: { id: 'shotgun', name: 'ショットガン', slot: 1, price: 1100, head: 22, body: 15, rate: 1.1, mag: 6, reload: 2.5, spread: 0.065, move: 0.012, bloom: 0, kick: 0.07, auto: false, pellets: 8, falloff: 9, falloffMult: 0.6, snd: 800, sl: 0.38, swap: 0.5, shake: 0.02 },
  rifle: { id: 'rifle', name: 'ライフル', slot: 1, price: 2900, head: 80, body: 26, rate: 8, mag: 25, reload: 2.5, spread: 0.0025, move: 0.06, bloom: 0.0035, kick: 0.014, auto: true, snd: 1800, sl: 0.17, swap: 0.5, shake: 0.005 },
  sniper: { id: 'sniper', name: 'スナイパー', slot: 1, price: 4700, head: 255, body: 120, rate: 0.75, mag: 5, reload: 3.7, spread: 0.09, scoped: 0, move: 0.12, bloom: 0, kick: 0.09, auto: false, scope: true, zoom: 28, snd: 600, sl: 0.6, swap: 0.8, shake: 0.025 },
};

export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];

/**
 * ナイフ(キー3)。仕様の武器表にないため数値は仮(2026-12-21、ユーザー了承済みの案)。
 * 振ると前方 range m 以内の相手に当たる。
 */
export const KNIFE = {
  name: 'ナイフ',
  head: 100,
  body: 50,
  /** 振る回数(回/秒) */
  rate: 2,
  /** 届く距離(m) */
  range: 2,
  swap: 0.4,
} as const;

/** 投げ物(キー4 スモーク、キー5 フラッシュ)。効果の数値は shared/src/rules.ts の UTILITY */
export const GRENADES = {
  smoke: { name: 'スモーク', swap: 0.4 },
  flash: { name: 'フラッシュ', swap: 0.4 },
  /** 左クリック(遠く)と右クリック(近く)の投げる速さ(m/s) */
  throwSpeed: 17,
  lobSpeed: 8,
} as const;
export type GrenadeKind = 'smoke' | 'flash';
