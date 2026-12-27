/** 試合のルール定数(docs/design.md「ゲーム」「経済」「投げ物」)。 */

export const MATCH = {
  roundsToWin: 5,
  /** このラウンド数で攻守交代 */
  halfLength: 4,
  maxPlayersPerTeam: 3,
  minPlayersPerTeam: 2,
} as const;

/** 秒 */
export const ROUND_TIME = {
  buy: 20,
  combat: 90,
  /** 設置から爆発まで */
  detonate: 40,
  defuse: 7,
  /** 解除をここまで進めると、離しても次はここから再開できる(味方も引き継げる)。0 か、defuse 以上なら無効 */
  defuseKeep: 3.5,
  /** 設置にかかる時間(仕様になし。2026-12-21 決定) */
  plant: 4,
  /** ラウンドの結果を見せてから次へ進むまで(仕様になし) */
  roundEnd: 5,
  /** 試合の結果を見せてから次の試合を始めるまで(全員が「もう1回」を選べば、すぐ始まる) */
  matchEnd: 15,
} as const;

/** 切断した人の席を残しておく秒数。この間は Bot がその人の体を動かす */
export const SEAT_HOLD = 60;

/** 合図:印が消えるまでの秒数と、次を出せるまでの秒数 */
export const MARK = { life: 5, cooldown: 1 } as const;

/** 装置まわりの距離(m) */
export const DEVICE = {
  /** 解除できる距離 */
  defuseRange: 1.6,
  /** 同じ人が解除を始めた音は、この秒数に1回まで */
  defuseSoundGap: 1,
  /** 落ちている装置を拾える距離(攻撃側が近づくと自動で拾う) */
  pickupRange: 1.4,
} as const;

/** 中央の端末(試作)。両チーム合わせて1ラウンドに1回、F を押し続けると敵の位置が味方の地図に出る */
export const TERMINAL = {
  /** 起動にかかる秒数(0 なら端末を置かない) */
  hold: 3,
  /** 戦闘が始まってから使えるようになるまでの秒数 */
  opens: 15,
  /** 使える距離(m) */
  range: 1.6,
  /** 敵の位置を地図に出しておく秒数 */
  show: 3,
} as const;

/** 落ちている武器を拾える距離(m)。持っていない枠の武器は近づくと自動で拾い、E で持ち替えて拾う */
export const WEAPON_PICKUP_RANGE = 1.6;

export const PLAYER = {
  maxHp: 100,
  maxArmor: 50,
  /** アーマーが残っている間、受けたダメージのこの割合をアーマーが引き受ける(仕様になし。2026-12-21 決定) */
  armorAbsorb: 0.5,
} as const;

export const ECONOMY = {
  startMoney: 800,
  winReward: 3000,
  lossReward: 1900,
  lossStreakBonus: 500,
  lossRewardMax: 2900,
  killReward: 200,
  plantReward: 300,
  maxMoney: 9000,
} as const;

export const SHOP = {
  lightArmor: { armor: 25, price: 400 },
  fullArmor: { armor: 50, price: 1000 },
  smoke: { price: 300, max: 1 },
  flash: { price: 200, max: 2 },
} as const;

export const UTILITY = {
  /** スモーク:止まるか2秒たつと広がる */
  smoke: { diameter: 6, duration: 15, maxFuse: 2 },
  /** フラッシュ:投げて1秒後に炸裂。向いていた相手を最大2秒盲目に(味方にも効く)。full の距離までは全力、far で効かなくなる */
  flash: {
    fuse: 1,
    maxBlind: 2,
    full: 15,
    far: 40,
    /** 煙の中か近くで炸裂すると、その煙がこの秒数だけ晴れる(0 なら無効) */
    smokeClear: 1.5,
    /** 煙の外で炸裂しても晴れる距離(煙の端から、m)。間に壁があれば晴れない */
    smokeReach: 2,
  },
} as const;

/**
 * 購入フェーズ中に動ける範囲(出現位置のまわり)。仕様になし。
 * 購入もこの範囲の中で、購入フェーズの間だけできる。
 */
export const BUY_ZONES = {
  attack: { minX: -10, maxX: 10, minZ: 21, maxZ: 29.6 },
  defense: { minX: -10, maxX: 10, minZ: -29.6, maxZ: -24.5 },
} as const;
export type Zone = { minX: number; maxX: number; minZ: number; maxZ: number };
