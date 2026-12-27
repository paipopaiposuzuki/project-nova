/**
 * Bot の強さ(3段階)。「ふつう」は、段階を入れる前の Bot と同じ数値。
 * tuning.json の bots.<段階>.<項目> で上書きできる。角度は度、時間は秒、距離は m。
 */
export type BotLevel = 'easy' | 'normal' | 'hard';

export interface BotLevelDef {
  /** 振り向く速さ(度/秒) */
  turnSpeed: number;
  /** 見える距離 */
  sight: number;
  /** 視野の広さ(左右合わせて) */
  fov: number;
  /** 敵を見つけてから撃つまでの遅れ:reactMin 〜 reactMin + reactRange */
  reactMin: number;
  reactRange: number;
  /** 見つけた瞬間の照準のずれ(片側の最大。左右 / 上下) */
  errYaw: number;
  errPitch: number;
  /** ずれの減る速さ(1秒で e の -errDecay 乗になる。大きいほど早く合う) */
  errDecay: number;
  /** 狙い続けている間の照準の揺れ(片側の最大) */
  jitter: number;
  /** 反動を戻す割合(0 = 戻さない、1 = 完全に戻す) */
  recoilControl: number;
  /** 連射武器の指切り:撃つ時間 / 止める時間 */
  burstOn: number;
  burstOff: number;
  /** 1なら、撃ちながら横へ歩く(ぶれが大きくなり当たりにくい) */
  moveWhileFiring: number;
  /** 1なら、撃っていない間だけ横へ動く(当てにくくなる。撃つ前に止まる) */
  dodge: number;
  /** この所持金以上で買う(ライフル / SMG / ヘビーピストル / フルアーマー) */
  rifleMoney: number;
  smgMoney: number;
  sheriffMoney: number;
  fullArmorMoney: number;
  /** 買えるときにスナイパー / ショットガンを選ぶ確率(0〜1) */
  sniperChance: number;
  shotgunChance: number;
  /** 守り方の割合:1人ずつ / 片方に2人+中央1人 / 設置場所の外で控え、設置後に取り返す(合計が1でなくてもよい) */
  holdSplit: number;
  holdStack: number;
  holdRetake: number;
  /** 1なら、守りが足音にも反応する(0なら、見たときと味方が倒されたときだけ) */
  hear: number;
  /** 敵の来る側がわかってから、味方が寄り始めるまでの秒数 */
  callDelay: number;
  /** 1なら、設置された後、そろってから一緒に取り返しに入る(0ならばらばらに入る) */
  regroup: number;
  /** 設置後の攻撃側が、分担した方向を見ている割合(0〜1)。残りは北ばかり見て、すきができる */
  watch: number;
}

// 1行1段階で並べて比べやすくする
// prettier-ignore
export const BOT_LEVELS: Readonly<Record<BotLevel, Readonly<BotLevelDef>>> = {
  easy: { turnSpeed: 200, sight: 35, fov: 90, reactMin: 0.7, reactRange: 0.5, errYaw: 12, errPitch: 6, errDecay: 1.8, jitter: 1.2, recoilControl: 0, burstOn: 0.5, burstOff: 0.4, moveWhileFiring: 1, dodge: 0, rifleMoney: 4500, smgMoney: 2200, sheriffMoney: 1500, fullArmorMoney: 2500, sniperChance: 0, shotgunChance: 0.4, holdSplit: 0.45, holdStack: 0.2, holdRetake: 0.35, hear: 0, callDelay: 2, regroup: 1, watch: 0.3 },
  normal: { turnSpeed: 401, sight: 45, fov: 110, reactMin: 0.35, reactRange: 0.3, errYaw: 6.875, errPitch: 3.4375, errDecay: 3.5, jitter: 0.2865, recoilControl: 0, burstOn: 0.3, burstOff: 0.25, moveWhileFiring: 0, dodge: 0, rifleMoney: 2900, smgMoney: 1600, sheriffMoney: 400, fullArmorMoney: 1000, sniperChance: 0.2, shotgunChance: 0.4, holdSplit: 0.3, holdStack: 0.3, holdRetake: 0.4, hear: 1, callDelay: 1.2, regroup: 1, watch: 1 },
  hard: { turnSpeed: 600, sight: 60, fov: 130, reactMin: 0.2, reactRange: 0.15, errYaw: 3.5, errPitch: 1.75, errDecay: 6, jitter: 0.15, recoilControl: 0.7, burstOn: 0.35, burstOff: 0.3, moveWhileFiring: 0, dodge: 1, rifleMoney: 2900, smgMoney: 1600, sheriffMoney: 400, fullArmorMoney: 1000, sniperChance: 0, shotgunChance: 0, holdSplit: 0.3, holdStack: 0.3, holdRetake: 0.15, hear: 1, callDelay: 0.7, regroup: 0, watch: 1 },
};

export const BOT_LEVEL_IDS = Object.keys(BOT_LEVELS) as BotLevel[];
export const BOT_LEVEL_NAMES: Readonly<Record<BotLevel, string>> = {
  easy: 'やさしい',
  normal: 'ふつう',
  hard: 'つよい',
};
export const DEFAULT_BOT_LEVEL: BotLevel = 'normal';

/** 知らない値(古いクライアントや不正な値)は「ふつう」にする */
export const toBotLevel = (v: unknown): BotLevel =>
  BOT_LEVEL_IDS.includes(v as BotLevel) ? (v as BotLevel) : DEFAULT_BOT_LEVEL;
