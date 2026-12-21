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
} as const;

export const PLAYER = {
  maxHp: 100,
  maxArmor: 50,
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
  smoke: { diameter: 6, duration: 15 },
  flash: { fuse: 1, maxBlind: 2 },
} as const;

/** フェーズ2の仮ルール:倒されてから復活するまでの秒数(フェーズ3でラウンド制に置き換える) */
export const RESPAWN_SEC = 3;
