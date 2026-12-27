/**
 * 試合の進行(Colyseus から切り離したもの)。MatchRoom が入力と通信をつなぎ、テストは直接 tick() を回す。
 * 段階:waiting → buy(20秒)→ combat(90秒)→ end(5秒)→ 次のラウンド … → matchEnd(10秒)→ 次の試合
 */
import {
  BOT_LEVEL_IDS,
  BUY_ZONES,
  DEVICE,
  ECONOMY,
  BULLET_BOXES,
  KNIFE,
  KNIFE_INDEX,
  MARK,
  raycastBoxes,
  segmentThroughSmoke,
  smokeBlocks,
  PLAYER,
  RATING_MATCHES,
  ROUND_TIME,
  SHOP,
  UTILITY,
  createGrenade,
  defuseKept,
  flashBlindness,
  flashClearsSmoke,
  shotDirection,
  shouldDetonate,
  stepGrenade,
  siteAt,
  SPAWNS,
  TERMINAL,
  TERMINAL_POS,
  WEAPONS,
  WEAPON_IDS,
  WEAPON_PICKUP_RANGE,
  addMoney,
  applyDamage,
  armorAfterBuy,
  balanceTeams,
  createMoveState,
  damageFor,
  equipWeapon,
  heldWeapon,
  initWeapons,
  isHalfStart,
  matchWinner,
  priceOf,
  rating,
  roundReward,
  roundWinner,
  sideOf,
  stepPlayer,
  sumDamage,
  toBotLevel,
  tracePellet,
  weaponAt,
  weaponIndex,
  yawTo,
  type BotLevel,
  type Group,
  type GrenadeSim,
  type DeathMsg,
  type TerminalMsg,
  type HitMsg,
  type HurtMsg,
  type NadeMsg,
  type SwingMsg,
  type Swing,
  type Throw,
  type KillMsg,
  type MarkMsg,
  type MatchRecord,
  type PlayerCommand,
  type RoundEndReason,
  type Shot,
  type ShotMsg,
  type ShotTarget,
  type ShopItem,
  type Side,
  stepOptionsFor,
  type Vec3,
  type WeaponId,
} from '@nova/shared';
import { DropState, GrenadeState, PlayerState, ScoreState, type MatchState } from '../rooms/MatchState.ts';
import { BotBrain } from './Bot.ts';
import { BotTeam } from './BotTeam.ts';

export interface MatchHooks {
  /** 撃った人以外へ:弾道 */
  shot?(msg: ShotMsg): void;
  /** 撃った人へ:命中 */
  hit?(shooter: string, msg: HitMsg): void;
  /** 撃たれた本人だけへ:撃たれた方向 */
  hurt?(victim: string, msg: HurtMsg): void;
  /** 倒された本人だけへ:だれに、何で、どこから */
  death?(victim: string, msg: DeathMsg): void;
  /** 全員へ:撃破 */
  kill?(msg: KillMsg): void;
  /** 味方(出した本人も)だけへ:合図 */
  mark?(to: string[], msg: MarkMsg): void;
  /** 全員へ:投げ物の出来事 */
  nade?(msg: NadeMsg): void;
  /** 振った人以外へ:ナイフ */
  swing?(msg: SwingMsg): void;
  /** 試合が始まる直前(数値の読み直しに使う) */
  matchStart?(): void;
  /** 待合室で1チームの人数が変わった */
  size?(teamSize: number): void;
  /** 中央の端末が起動した(チームごとに中身が違う) */
  terminal?(to: string[], msg: TerminalMsg): void;
  /** 解除を始めた(装置の位置) */
  defuse?(x: number, z: number): void;
  /** 足音(走っている人) */
  step?(sid: string, x: number, z: number): void;
}

/** 撃った人が見ていた位置を返す(サーバーの巻き戻し)。Bot や巻き戻しなしでは今の位置 */
export type SeenFn = (
  shooter: string,
  target: PlayerState,
) => { x: number; y: number; z: number; cr: number };
const livePos: SeenFn = (_s, t) => ({ x: t.x, y: t.y, z: t.z, cr: t.cr });

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const inBox = (x: number, z: number, b: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
  x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
const BOT_NAMES = ['NOVA', 'ECHO', 'VOLT', 'RAZE', 'ONYX', 'LYNX'];

/** 見えている相手の判定:少し先(秒)の位置でも調べる / 見えなくなってから送り続ける秒数 */
const LOOKAHEAD = 0.15;
const VISIBLE_GRACE = 0.4;

/** 目のどれかから、体の点(頭・胸・足・左右の肩)のどれかが壁とスモークに遮られずに見えるか */
export function canSeeBody(
  eyes: readonly Vec3[],
  p: { x: number; y: number; z: number; vx: number; vz: number; cr: number },
  smokes: readonly Vec3[],
): boolean {
  const drop = 0.5 * p.cr;
  const bases = [
    { x: p.x, z: p.z },
    { x: p.x + p.vx * LOOKAHEAD, z: p.z + p.vz * LOOKAHEAD },
  ];
  for (const e of eyes)
    for (const b of bases) {
      // 目から見て左右の肩
      const dx = b.x - e.x;
      const dz = b.z - e.z;
      const len = Math.hypot(dx, dz) || 1;
      const sx = (-dz / len) * 0.35;
      const sz = (dx / len) * 0.35;
      const pts: Vec3[] = [
        { x: b.x, y: p.y + 1.64 - drop, z: b.z },
        { x: b.x, y: p.y + 1.0 - drop / 2, z: b.z },
        { x: b.x, y: p.y + 0.25, z: b.z },
        { x: b.x + sx, y: p.y + 1.25 - drop, z: b.z + sz },
        { x: b.x - sx, y: p.y + 1.25 - drop, z: b.z - sz },
      ];
      for (const t of pts) if (lineOfSight(e, t, smokes)) return true;
    }
  return false;
}

function lineOfSight(a: Vec3, b: Vec3, smokes: readonly Vec3[]): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.01) return true;
  const hit = raycastBoxes(a, { x: dx / dist, y: dy / dist, z: dz / dist }, BULLET_BOXES, dist);
  if (hit && hit.t < dist - 0.05) return false;
  return !smokes.some((c) => segmentThroughSmoke(a, b, c));
}

export class Match {
  teamSize: 2 | 3;
  /** 最後に使った入力で F を押していたか */
  private useHeld = new Map<string, boolean>();
  private bots = new Map<string, BotBrain>();
  /** Bot のチームとしての動き(守り方・寄り・設置後の役割) */
  readonly botTeam = new BotTeam(this);
  private lossStreak: [number, number] = [0, 0];
  private dropSeq = 0;
  /** 自分で捨てた武器は少しの間自動では拾わない */
  private dropOwner = new Map<string, { sid: string; until: number }>();
  private botSeq = 0;
  time = 0;
  /** このラウンドで攻撃側の Bot が向かう設置場所。守りの Bot は読まない */
  botSite: 'A' | 'B' = 'A';
  /** Bot の乱数(テストで固定できる) */
  rng: () => number;

  private grenades = new Map<string, GrenadeSim>();
  private grenadeSeq = 0;

  constructor(
    readonly state: MatchState,
    opts: { teamSize?: number; rng?: () => number; lobby?: boolean; botLevel?: BotLevel } = {},
    private hooks: MatchHooks = {},
  ) {
    this.teamSize = opts.teamSize === 2 ? 2 : 3;
    this.state.round.teamSize = this.teamSize;
    this.state.lobby = !!opts.lobby;
    this.state.botLevel = toBotLevel(opts.botLevel);
    if (opts.lobby) this.state.round.phase = 'lobby';
    this.rng = opts.rng ?? Math.random;
  }

  get round() {
    return this.state.round;
  }
  get device() {
    return this.state.device;
  }
  private humans() {
    return [...this.state.players.values()].filter((p) => !p.isBot);
  }

  /* ---------------- 参加・退出 ---------------- */

  addHuman(sid: string, name: string): PlayerState {
    const p = new PlayerState();
    p.name = name;
    p.seed = (this.rng() * 0xffffffff) >>> 0;
    // 人の少ないチームへ
    const count = (g: Group) => this.humans().filter((h) => h.group === g).length;
    p.group = count(1) < count(0) ? 1 : 0;
    p.money = ECONOMY.startMoney;
    initWeapons(p, null, 'classic');
    p.alive = false;
    p.team = sideOf(p.group as Group, Math.max(1, this.round.num));
    this.state.players.set(sid, p);
    if (!this.state.host) this.state.host = sid;
    const phase = this.round.phase;
    if (phase !== 'waiting' && phase !== 'buy') return p;
    if (phase === 'waiting') this.startMatch();
    else {
      // 購入フェーズ中なら、同じチームの Bot と入れ替わってすぐ参加
      this.removeOneBot(p.group as Group);
      this.spawn(sid, p, this.teamIndex(sid));
    }
    return p;
  }

  removePlayer(sid: string) {
    const p = this.state.players.get(sid);
    if (p?.alive) this.onDeath(sid, p);
    this.state.players.delete(sid);
    this.useHeld.delete(sid);
    this.bots.delete(sid);
    this.records.delete(sid);
    this.away.delete(sid);
    this.lastMark.delete(sid);
    this.played.delete(sid);
    if (this.founder === sid) this.founder = '';
    if (this.state.host === sid) this.passHost();
    if (this.humans().length === 0) this.round.phase = this.state.lobby ? 'lobby' : 'waiting';
  }

  /* ---------------- 切断と復帰 ---------------- */

  /** 切断していて、Bot が代わりに動かしている人 */
  private away = new Set<string>();
  /** 部屋を作った人。切断から戻ったら、開始などの役割も戻す */
  private founder = '';

  /** 切断した:席(所持金・武器・成績・チーム・位置)はそのままにして、Bot に動かさせる */
  disconnect(sid: string) {
    const p = this.state.players.get(sid);
    if (!p || p.isBot || this.away.has(sid)) return;
    this.away.add(sid);
    this.useHeld.set(sid, false);
    this.bots.set(sid, new BotBrain(sid, this, true));
    if (this.state.host === sid) {
      this.founder = sid;
      this.passHost();
    }
    this.syncScores();
  }

  /** 戻ってきた:Bot をやめて、本人の操作に戻す */
  reconnect(sid: string) {
    if (!this.away.delete(sid)) return;
    this.bots.delete(sid);
    this.useHeld.set(sid, false);
    if (this.founder === sid) {
      this.state.host = sid;
      this.founder = '';
    }
    this.syncScores();
  }

  /** 部屋を作った人の役割を、つながっている人に渡す。いなければ、残っている人に */
  private passHost() {
    const ids = [...this.state.players.entries()].filter(([, o]) => !o.isBot).map(([id]) => id);
    this.state.host = ids.find((id) => !this.away.has(id)) ?? ids[0] ?? '';
  }

  /* ---------------- 待合室(友達と遊ぶ部屋) ---------------- */

  /** チームを選ぶ(待合室の間だけ。人が teamSize 人いるチームには入れない) */
  chooseTeam(sid: string, group: Group): boolean {
    const p = this.state.players.get(sid);
    if (!p || this.round.phase !== 'lobby') return false;
    if (this.humans().filter((h) => h.group === group && h !== p).length >= this.teamSize) return false;
    p.group = group;
    p.team = sideOf(group, 1);
    return true;
  }

  /** この部屋での成績(人だけ。部屋が閉じると消える) */
  private records = new Map<string, MatchRecord[]>();
  /** この試合で参加したラウンド数 */
  private played = new Map<string, number>();

  /** 実力(直近3試合)が近くなるように、人をチームに分ける(待合室の間、部屋を作った人だけ) */
  autoTeams(sid: string): boolean {
    if (this.round.phase !== 'lobby' || sid !== this.state.host) return false;
    const list = [...this.state.players.entries()].filter(([, p]) => !p.isBot);
    const groups = balanceTeams(
      list.map(([id]) => rating(this.records.get(id) ?? [])),
      this.teamSize,
      this.rng,
    );
    list.forEach(([, p], i) => {
      p.group = groups[i]!;
      p.team = sideOf(p.group as Group, 1);
    });
    return true;
  }

  /** 試合のあと「もう1回」。人の全員が選ぶと、すぐ次の試合が始まる */
  voteAgain(sid: string): boolean {
    const row = this.state.scores.get(sid);
    if (!row || row.isBot || this.round.phase !== 'matchEnd') return false;
    row.again = true;
    return true;
  }

  /** 試合のあと「チーム替え」(友達の部屋だけ)。1人が選べば、全員が待合室へ戻る */
  voteTeams(sid: string): boolean {
    if (!this.state.lobby || this.round.phase !== 'matchEnd' || !this.state.players.has(sid)) return false;
    this.backToLobby();
    return true;
  }

  /** 人数と得点表を、今の顔ぶれと成績に合わせる */
  private syncScores() {
    const { players, scores } = this.state;
    const humans = this.humans().length;
    this.round.humans = humans;
    this.round.bots = players.size - humans;
    for (const id of [...scores.keys()]) if (!players.has(id)) scores.delete(id);
    for (const [id, p] of players) {
      let row = scores.get(id);
      if (!row) scores.set(id, (row = new ScoreState()));
      row.name = p.name;
      row.group = p.group;
      row.isBot = p.isBot;
      row.kills = p.kills;
      row.deaths = p.deaths;
      row.connected = !this.away.has(id);
    }
  }

  /** 名前を変える(待合室の間だけ) */
  rename(sid: string, name: unknown): boolean {
    const p = this.state.players.get(sid);
    if (!p || this.round.phase !== 'lobby' || typeof name !== 'string') return false;
    const n = name.trim().slice(0, 16);
    if (!n) return false;
    p.name = n;
    return true;
  }

  /** 1チームの人数(2 か 3)を選ぶ(待合室の間、部屋を作った人だけ)。人が入りきらないときは変えない */
  chooseSize(sid: string, size: unknown): boolean {
    if (this.round.phase !== 'lobby' || sid !== this.state.host) return false;
    if ((size !== 2 && size !== 3) || this.humans().length > size * 2) return false;
    this.teamSize = size;
    this.round.teamSize = size;
    // あふれた人は、あとから入った人からもう一方のチームへ移す
    for (const g of [0, 1] as Group[]) {
      const over = this.humans()
        .filter((h) => h.group === g)
        .slice(size);
      for (const p of over) {
        p.group = 1 - g;
        p.team = sideOf(p.group as Group, 1);
      }
    }
    this.hooks.size?.(size);
    return true;
  }

  /** Bot の強さを選ぶ(待合室の間、部屋を作った人だけ) */
  chooseBotLevel(sid: string, level: unknown): boolean {
    if (this.round.phase !== 'lobby' || sid !== this.state.host) return false;
    if (!BOT_LEVEL_IDS.includes(level as BotLevel)) return false;
    this.state.botLevel = level as BotLevel;
    return true;
  }

  /** 部屋を作った人が開始を押した:足りない分を Bot で埋めて始める */
  startFromLobby(sid: string): boolean {
    if (this.round.phase !== 'lobby' || sid !== this.state.host) return false;
    this.startMatch();
    return true;
  }

  /** 待合室へ戻る(Bot は外す) */
  private backToLobby() {
    for (const [sid, p] of [...this.state.players.entries()])
      if (p.isBot) {
        this.state.players.delete(sid);
        this.bots.delete(sid);
      } else {
        p.alive = false;
        p.hasDevice = false;
        p.team = sideOf(p.group as Group, 1);
      }
    this.clearRoundObjects();
    this.round.phase = 'lobby';
    this.round.num = 0;
    this.round.timeLeft = 0;
  }

  private clearRoundObjects() {
    this.state.drops.clear();
    this.dropOwner.clear();
    this.state.grenades.clear();
    this.grenades.clear();
    const d = this.device;
    d.status = 'none';
    d.carrier = '';
    this.kept = 0;
    this.combatT = 0;
    this.round.terminal = TERMINAL.hold > 0 ? 'closed' : '';
    this.lastDefuseSound.clear();
  }

  private addBot(group: Group) {
    const sid = `bot${++this.botSeq}`;
    const p = new PlayerState();
    p.isBot = true;
    p.name = `BOT ${BOT_NAMES[(this.botSeq - 1) % BOT_NAMES.length]}`;
    p.seed = (this.rng() * 0xffffffff) >>> 0;
    p.group = group;
    p.money = ECONOMY.startMoney;
    initWeapons(p, null, 'classic');
    p.alive = false;
    this.state.players.set(sid, p);
    this.bots.set(sid, new BotBrain(sid, this));
  }

  private removeOneBot(group: Group) {
    for (const [sid, p] of this.state.players)
      if (p.isBot && p.group === group) {
        this.state.players.delete(sid);
        this.bots.delete(sid);
        return;
      }
  }

  /** テスト用:Bot を足さない */
  botsDisabled = false;

  /** 各チームを teamSize 人にそろえる(人が足りない分を Bot で埋め、多すぎる Bot を外す) */
  private fillBots() {
    if (this.botsDisabled) return;
    for (const g of [0, 1] as Group[]) {
      const members = () => [...this.state.players.values()].filter((p) => p.group === g);
      while (members().length < this.teamSize) this.addBot(g);
      while (members().length > this.teamSize && members().some((p) => p.isBot)) this.removeOneBot(g);
    }
  }

  /* ---------------- 試合とラウンド ---------------- */

  startMatch() {
    this.hooks.matchStart?.();
    const r = this.round;
    r.num = 0;
    r.score0 = 0;
    r.score1 = 0;
    r.matchWinner = -1;
    this.lossStreak = [0, 0];
    this.played.clear();
    for (const row of this.state.scores.values()) row.again = false;
    for (const p of this.state.players.values()) {
      p.money = ECONOMY.startMoney;
      p.kills = 0;
      p.deaths = 0;
      p.alive = false;
    }
    this.startRound(1);
  }

  private teamIndex(sid: string): number {
    const p = this.state.players.get(sid)!;
    let i = 0;
    for (const [id, o] of this.state.players) {
      if (id === sid) return i;
      if (o.group === p.group) i++;
    }
    return i;
  }

  private spawn(sid: string, p: PlayerState, index: number) {
    const sp = SPAWNS[p.team];
    this.played.set(sid, (this.played.get(sid) ?? 0) + 1);
    Object.assign(p, createMoveState(sp.x + (index - (this.teamSize - 1) / 2) * 2.5, 0, sp.z));
    p.yaw = p.team === 'attack' ? 0 : Math.PI;
    p.pitch = 0;
    p.hp = PLAYER.maxHp;
    p.alive = true;
    p.act = 0;
    p.actKind = 0;
  }

  private startRound(num: number) {
    const r = this.round;
    r.num = num;
    r.winner = '';
    r.reason = '';
    this.fillBots();
    const half = isHalfStart(num);
    if (half) this.lossStreak = [0, 0];
    this.clearRoundObjects();
    const idx: [number, number] = [0, 0];
    for (const [sid, p] of this.state.players) {
      const g = p.group as Group;
      p.team = sideOf(g, num);
      if (half) p.money = ECONOMY.startMoney;
      // 生き残った人は武器とアーマーを持ち越す(弾は満タン)。倒された人と後半の最初は初期装備
      if (!p.alive || half || num === 1) {
        initWeapons(p, null, 'classic');
        p.armor = 0;
        p.nSmoke = 0;
        p.nFlash = 0;
      } else {
        const w1 = weaponAt(p.w1);
        const w2 = weaponAt(p.w2);
        initWeapons(p, w1, w2 ?? 'classic');
        if (!w2) {
          p.w2 = -1;
          p.ammo2 = 0;
          if (w1) p.cur = 1;
        }
      }
      p.hasDevice = false;
      p.blind = 0;
      this.spawn(sid, p, idx[g]++);
      this.useHeld.set(sid, false);
    }
    // 装置は攻撃側の誰か1人に
    const attackers = [...this.state.players.entries()].filter(([, p]) => p.team === 'attack');
    const d = this.device;
    d.status = 'none';
    d.carrier = '';
    d.site = '';
    d.timeLeft = 0;
    if (attackers.length) {
      const [sid, p] = attackers[Math.floor(this.rng() * attackers.length)]!;
      p.hasDevice = true;
      d.status = 'carried';
      d.carrier = sid;
    }
    r.phase = 'buy';
    r.timeLeft = ROUND_TIME.buy;
    this.botSite = this.rng() < 0.5 ? 'A' : 'B';
    this.botTeam.onRoundStart();
    for (const b of this.bots.values()) b.onRoundStart();
    // 段階と人数が、同じ更新で届くようにする
    this.syncScores();
  }

  private endRound(winner: Side, reason: RoundEndReason) {
    const r = this.round;
    r.phase = 'end';
    r.timeLeft = ROUND_TIME.roundEnd;
    r.winner = winner;
    r.reason = reason;
    const wg: Group = sideOf(0, r.num) === winner ? 0 : 1;
    if (wg === 0) r.score0++;
    else r.score1++;
    this.lossStreak[wg] = 0;
    this.lossStreak[(1 - wg) as Group]++;
    for (const p of this.state.players.values()) {
      const won = p.group === wg;
      p.money = addMoney(p.money, roundReward(won, this.lossStreak[p.group as Group]));
      p.act = 0;
      p.actKind = 0;
    }
    const mw = matchWinner([r.score0, r.score1]);
    if (mw !== null) {
      r.matchWinner = mw;
      r.phase = 'matchEnd';
      r.timeLeft = ROUND_TIME.matchEnd;
      for (const row of this.state.scores.values()) row.again = false;
      for (const [sid, p] of this.state.players) {
        const rounds = this.played.get(sid) ?? 0;
        if (p.isBot || !rounds) continue;
        const list = this.records.get(sid) ?? [];
        this.records.set(sid, [...list, { kills: p.kills, deaths: p.deaths, rounds }].slice(-RATING_MATCHES));
      }
    }
  }

  /** 今の段階で、そのプレイヤーの刻みの計算に渡す条件(クライアントも同じものを作る) */
  stepOptions(p: PlayerState) {
    return stepOptionsFor(this.round.phase, p.team);
  }

  /* ---------------- 毎刻み ---------------- */

  /** 人の入力を1つ使う */
  applyInput(sid: string, cmd: PlayerCommand, dt: number, seen: SeenFn = livePos) {
    const p = this.state.players.get(sid);
    if (!p || !p.alive) return;
    const ev = stepPlayer(p, cmd, dt, p.seed, this.stepOptions(p));
    p.yaw = cmd.yaw;
    p.pitch = cmd.pitch;
    this.useHeld.set(sid, cmd.use);
    if (cmd.drop) this.dropHeld(sid, p);
    if (cmd.pickup) this.pickupNearest(sid, p, true);
    if (ev.shot) this.resolveShot(sid, p, ev.shot, seen);
    if (ev.swing) this.resolveSwing(sid, p, ev.swing, seen);
    if (ev.thrown) this.throwGrenade(ev.thrown);
  }

  tick(dt: number) {
    this.time += dt;
    const r = this.round;
    this.syncScores();
    if (r.phase === 'waiting' || r.phase === 'lobby') return;
    this.botTeam.update();
    // Bot も人と同じ入力で動かす
    for (const [sid, brain] of this.bots) {
      const p = this.state.players.get(sid);
      if (!p || !p.alive) continue;
      this.applyInput(sid, brain.think(dt), dt);
    }
    r.timeLeft = Math.max(0, r.timeLeft - dt);
    switch (r.phase) {
      case 'buy':
        if (r.timeLeft <= 0) {
          r.phase = 'combat';
          r.timeLeft = ROUND_TIME.combat;
        }
        break;
      case 'combat':
        this.tickCombat(dt);
        break;
      case 'end':
        if (r.timeLeft <= 0) this.startRound(r.num + 1);
        break;
      case 'matchEnd':
        if (r.timeLeft <= 0 || this.allAgain()) this.startMatch();
        break;
    }
    this.autoPickups();
    this.tickGrenades(dt);
    this.tickFootsteps(dt);
    for (const p of this.state.players.values()) if (p.blind > 0) p.blind = Math.max(0, p.blind - dt);
  }

  /** 残っている人の全員が「もう1回」を選んだか */
  private allAgain(): boolean {
    const rows = [...this.state.scores.values()].filter((s) => !s.isBot && s.connected);
    return rows.length > 0 && rows.every((s) => s.again);
  }

  /** 戦闘が始まってからの秒数(設置で残り時間が変わっても続く) */
  private combatT = 0;
  /** 解除の保存された秒数(装置に残り、守りのだれでも続けられる) */
  private kept = 0;
  /** その人が最後に解除を始めた音を鳴らした時刻(連打で鳴らし続けられないように) */
  private lastDefuseSound = new Map<string, number>();

  private tickCombat(dt: number) {
    const d = this.device;
    this.combatT += dt;
    if (this.round.terminal === 'closed' && this.combatT >= TERMINAL.opens) this.round.terminal = 'ready';
    let exploded = false;
    let defused = false;
    if (d.status === 'planted') {
      d.timeLeft = Math.max(0, d.timeLeft - dt);
      if (d.timeLeft <= 0) {
        d.status = 'exploded';
        exploded = true;
      }
    }
    // 設置と解除(F を押し続ける)
    for (const [sid, p] of this.state.players) {
      const holding = p.alive && !!this.useHeld.get(sid);
      if (holding && p.hasDevice && p.team === 'attack' && p.ground && siteAt(p.x, p.z)) {
        p.actKind = 1;
        p.act += dt;
        if (p.act >= ROUND_TIME.plant) this.plant(sid, p);
      } else if (
        holding &&
        p.team === 'defense' &&
        d.status === 'planted' &&
        Math.hypot(p.x - d.x, p.z - d.z) <= DEVICE.defuseRange
      ) {
        if (p.actKind !== 2) this.startDefuse(sid);
        p.actKind = 2;
        p.act = Math.max(p.act, this.kept) + dt;
        this.kept = Math.max(this.kept, defuseKept(p.act));
        if (p.act >= ROUND_TIME.defuse) {
          d.status = 'defused';
          defused = true;
          p.act = 0;
          p.actKind = 0;
        }
      } else if (
        holding &&
        this.round.terminal === 'ready' &&
        Math.hypot(p.x - TERMINAL_POS.x, p.z - TERMINAL_POS.z) <= TERMINAL.range
      ) {
        // act には解除の保存された分が入っていることがあるので、始めるときに0へ戻す
        p.act = (p.actKind === 3 ? p.act : 0) + dt;
        p.actKind = 3;
        if (p.act >= TERMINAL.hold) this.useTerminal(p);
      } else {
        // 守りの人には、保存された分を知らせておく(画面の案内に使う)
        p.act = p.alive && p.team === 'defense' && d.status === 'planted' ? this.kept : 0;
        p.actKind = 0;
      }
    }
    let attackersAlive = 0;
    let defendersAlive = 0;
    for (const p of this.state.players.values())
      if (p.alive) {
        if (p.team === 'attack') attackersAlive++;
        else defendersAlive++;
      }
    const planted = d.status === 'planted';
    const res = roundWinner({
      attackersAlive,
      defendersAlive,
      planted,
      exploded,
      defused,
      timeUp: this.round.timeLeft <= 0,
    });
    if (res) this.endRound(res.winner, res.reason);
  }

  /** 端末の起動:今この瞬間の敵の位置を、起動したチームにだけ知らせる(倒されて観戦している味方にも) */
  private useTerminal(p: PlayerState) {
    this.round.terminal = 'used';
    p.act = 0;
    p.actKind = 0;
    const at = [...this.state.players.values()]
      .filter((o) => o.alive && o.team !== p.team)
      .map((o): [number, number] => [r3(o.x), r3(o.z)]);
    const team = (ally: boolean) =>
      [...this.state.players.entries()]
        .filter(([, o]) => !o.isBot && (o.team === p.team) === ally)
        .map(([id]) => id);
    this.hooks.terminal?.(team(true), { ally: true, at });
    this.hooks.terminal?.(team(false), { ally: false, at: [] });
    this.botTeam.onTerminal(p.team);
  }

  private startDefuse(sid: string) {
    if (this.time - (this.lastDefuseSound.get(sid) ?? -99) < DEVICE.defuseSoundGap) return;
    this.lastDefuseSound.set(sid, this.time);
    const d = this.device;
    this.hooks.defuse?.(d.x, d.z);
    this.botTeam.onDefuse();
  }

  private plant(sid: string, p: PlayerState) {
    this.kept = 0;
    const d = this.device;
    d.status = 'planted';
    d.carrier = '';
    d.x = p.x;
    d.y = p.y;
    d.z = p.z;
    d.site = siteAt(p.x, p.z);
    d.timeLeft = ROUND_TIME.detonate;
    p.hasDevice = false;
    p.act = 0;
    p.actKind = 0;
    for (const o of this.state.players.values())
      if (o.team === 'attack') o.money = addMoney(o.money, ECONOMY.plantReward);
    // 設置されたら、残り時間は爆発までの時間になる
    this.round.timeLeft = Math.max(this.round.timeLeft, ROUND_TIME.detonate);
    void sid;
  }

  /* ---------------- 足音 ---------------- */

  private stepDist = new Map<string, number>();
  /** 走っている人(4.5m/s 超、地面の上)は 2.3m ごとに足音を出す(クライアントの自分の足音と同じ決まり) */
  private tickFootsteps(dt: number) {
    for (const [sid, p] of this.state.players) {
      const hs = Math.hypot(p.vx, p.vz);
      if (!p.alive || !p.ground || hs <= 4.5) {
        this.stepDist.set(sid, 1.6);
        continue;
      }
      const d = (this.stepDist.get(sid) ?? 1.6) + hs * dt;
      if (d > 2.3) {
        this.stepDist.set(sid, 0);
        this.hooks.step?.(sid, p.x, p.z);
        this.botTeam.onStep(p);
      } else this.stepDist.set(sid, d);
    }
  }

  /* ---------------- 見えている相手(壁の向こうの敵は送らない) ---------------- */

  /** 最後に見えていた時刻:viewer → target → time */
  private lastSeen = new Map<string, Map<string, number>>();

  /**
   * viewer に送ってよいプレイヤーの一覧。自分・味方・倒された人はいつも見える。
   * 生きている敵は、目から体のどこかが見えるときだけ(壁とスモークで遮る)。
   * 少し先の位置でも調べ、見えなくなってからも 0.4 秒は送り続ける(飛び出しやちらつきを防ぐ)。
   * 倒されて観戦している人は、生きている味方のだれかから見える敵を見る。
   * 待合室・ラウンドの終わりなどは全員見える。
   */
  visibleTo(viewer: string): Set<string> {
    const out = new Set<string>();
    const me = this.state.players.get(viewer);
    const phase = this.round.phase;
    const all = !me || phase === 'lobby' || phase === 'waiting' || phase === 'end' || phase === 'matchEnd';
    const seenMap = this.lastSeen.get(viewer) ?? new Map<string, number>();
    this.lastSeen.set(viewer, seenMap);
    const eyes: Vec3[] = [];
    if (me && !all) {
      const watchers = me.alive
        ? [me]
        : [...this.state.players.values()].filter((o) => o.alive && o.team === me.team);
      for (const w of watchers) {
        const e = this.eyeOf(w);
        eyes.push(e, { x: e.x + w.vx * LOOKAHEAD, y: e.y, z: e.z + w.vz * LOOKAHEAD });
      }
    }
    const smokes = this.smokes();
    for (const [id, p] of this.state.players) {
      if (all || id === viewer || !p.alive || p.team === me!.team) {
        out.add(id);
        continue;
      }
      if (canSeeBody(eyes, p, smokes)) seenMap.set(id, this.time);
      if (this.time - (seenMap.get(id) ?? -99) <= VISIBLE_GRACE) out.add(id);
    }
    return out;
  }

  /* ---------------- 投げ物 ---------------- */

  private throwGrenade(t: Throw) {
    const id = `g${++this.grenadeSeq}`;
    const sim = createGrenade(t.kind, t.origin, t.vel);
    this.grenades.set(id, sim);
    const g = new GrenadeState();
    g.kind = t.kind;
    Object.assign(g, { x: sim.x, y: sim.y, z: sim.z });
    this.state.grenades.set(id, g);
    this.hooks.nade?.({ e: 'throw', x: r3(t.origin.x), y: r3(t.origin.y), z: r3(t.origin.z) });
  }

  private tickGrenades(dt: number) {
    for (const [id, g] of this.state.grenades) {
      if (g.state === 'smoke') {
        g.left = Math.max(0, g.left - dt);
        g.clear = Math.max(0, g.clear - dt);
        if (g.left <= 0) this.state.grenades.delete(id);
        continue;
      }
      const sim = this.grenades.get(id)!;
      if (stepGrenade(sim, dt)) this.hooks.nade?.({ e: 'bounce', x: r3(sim.x), y: r3(sim.y), z: r3(sim.z) });
      g.x = sim.x;
      g.y = sim.y;
      g.z = sim.z;
      if (!shouldDetonate(sim)) continue;
      this.grenades.delete(id);
      const at = { x: sim.x, y: sim.y, z: sim.z };
      if (sim.kind === 'smoke') {
        g.state = 'smoke';
        g.left = UTILITY.smoke.duration;
        this.hooks.nade?.({ e: 'smoke', x: r3(at.x), y: r3(at.y), z: r3(at.z) });
      } else {
        this.state.grenades.delete(id);
        // 中か近くの煙は、少しの間だけ晴れる
        for (const s of this.state.grenades.values())
          if (s.state === 'smoke' && flashClearsSmoke(at, s)) s.clear = UTILITY.flash.smokeClear;
        // 向いていた人を盲目にする(味方と投げた本人にも効く)
        for (const p of this.state.players.values()) {
          if (!p.alive) continue;
          const b = flashBlindness(this.eyeOf(p), shotDirection(p.yaw, p.pitch), at);
          if (b > p.blind) p.blind = b;
        }
        this.hooks.nade?.({ e: 'flash', x: r3(at.x), y: r3(at.y), z: r3(at.z) });
      }
    }
  }

  /** 視線を遮っているスモークの中心(フラッシュで晴れているものは入らない) */
  smokes(): Vec3[] {
    const out: Vec3[] = [];
    for (const g of this.state.grenades.values()) if (smokeBlocks(g)) out.push({ x: g.x, y: g.y, z: g.z });
    return out;
  }

  /* ---------------- ナイフ ---------------- */

  private resolveSwing(sid: string, p: PlayerState, sw: Swing, seen: SeenFn) {
    const targets: ShotTarget[] = [];
    for (const [id, o] of this.state.players) {
      if (id === sid || !o.alive || o.team === p.team) continue;
      const v = seen(sid, o);
      targets.push({ id, feet: { x: v.x, y: v.y, z: v.z }, cr: v.cr });
    }
    const r = tracePellet(sw.origin, sw.dir, targets, KNIFE.range);
    this.hooks.swing?.({ id: sid, hit: !!(r.target || r.normal) });
    if (!r.target || this.round.phase !== 'combat') return;
    const at: [number, number, number] = [
      r3(sw.origin.x + sw.dir.x * r.t),
      r3(sw.origin.y + sw.dir.y * r.t),
      r3(sw.origin.z + sw.dir.z * r.t),
    ];
    this.damage(
      sid,
      p,
      r.target.id,
      r.target.part === 'head' ? KNIFE.head : KNIFE.body,
      r.target.part === 'head',
      at,
      KNIFE_INDEX,
    );
  }

  /** ダメージを与える(アーマーが半分を引き受ける)。倒したら撃破の処理 */
  private damage(
    sid: string,
    shooter: PlayerState,
    vid: string,
    dmg: number,
    head: boolean,
    at: [number, number, number],
    w: number,
  ) {
    const v = this.state.players.get(vid);
    if (!v || !v.alive) return;
    const after = applyDamage(v.hp, v.armor, dmg);
    v.hp = after.hp;
    v.armor = after.armor;
    const kill = v.hp <= 0;
    this.hooks.hit?.(sid, { id: vid, dmg, head, kill, at });
    this.hooks.hurt?.(vid, { dir: r3(yawTo(v, shooter)) });
    this.bots.get(vid)?.onHurt(sid);
    if (kill) {
      shooter.kills++;
      shooter.money = addMoney(shooter.money, ECONOMY.killReward);
      this.onDeath(vid, v);
      this.hooks.death?.(vid, {
        name: shooter.name,
        w,
        head,
        dist: r3(Math.hypot(shooter.x - v.x, shooter.y - v.y, shooter.z - v.z)),
        hp: shooter.hp,
        x: r3(shooter.x),
        z: r3(shooter.z),
      });
      this.hooks.kill?.({ killer: sid, victim: vid, w, head, kn: shooter.name, vn: v.name });
    }
  }

  /* ---------------- 合図 ---------------- */

  /** 最後に合図を出した時刻 */
  private lastMark = new Map<string, number>();

  /**
   * 見ている場所に印を付けて、味方にだけ知らせる。向きはサーバーが持っている本人の視点を使う。
   * 本人に見えている敵を指していれば「敵」。壁・煙の向こうや、盲目の間は、敵がいてもいなくても同じ「ここ」になる
   */
  mark(sid: string, seen: SeenFn = livePos): boolean {
    const p = this.state.players.get(sid);
    const phase = this.round.phase;
    if (!p?.alive || this.away.has(sid) || (phase !== 'buy' && phase !== 'combat')) return false;
    if (this.time - (this.lastMark.get(sid) ?? -99) < MARK.cooldown) return false;
    const eye = this.eyeOf(p);
    const dir = shotDirection(p.yaw + p.recY, p.pitch + p.recP);
    // まず敵を考えずに、壁か床のどこを見ているかを決める
    const spot = tracePellet(eye, dir, []);
    let msg: MarkMsg | null = spot.normal && {
      id: sid,
      kind: 'here',
      x: r3(eye.x + dir.x * spot.t),
      y: r3(eye.y + dir.y * spot.t),
      z: r3(eye.z + dir.z * spot.t),
    };
    if (p.blind <= 0) {
      const enemies: ShotTarget[] = [];
      for (const [id, o] of this.state.players) {
        if (!o.alive || o.team === p.team) continue;
        const v = seen(sid, o);
        enemies.push({ id, feet: { x: v.x, y: v.y, z: v.z }, cr: v.cr });
      }
      const hit = tracePellet(eye, dir, enemies);
      const at = { x: eye.x + dir.x * hit.t, y: eye.y + dir.y * hit.t, z: eye.z + dir.z * hit.t };
      if (hit.target && lineOfSight(eye, at, this.smokes())) {
        const feet = enemies.find((e) => e.id === hit.target!.id)!.feet;
        msg = { id: sid, kind: 'enemy', x: r3(feet.x), y: r3(feet.y + 1), z: r3(feet.z) };
      }
    }
    // 空を指していた
    if (!msg) return false;
    this.lastMark.set(sid, this.time);
    const to = [...this.state.players.entries()].filter(([, o]) => !o.isBot && o.team === p.team);
    this.hooks.mark?.(
      to.map(([id]) => id),
      msg,
    );
    return true;
  }

  /* ---------------- 射撃 ---------------- */

  private resolveShot(sid: string, shooter: PlayerState, shot: Shot, seen: SeenFn) {
    const targets: ShotTarget[] = [];
    for (const [id, o] of this.state.players) {
      // 味方には当たらない(弾は通り抜ける)
      if (id === sid || !o.alive || o.team === shooter.team) continue;
      const v = seen(sid, o);
      targets.push({ id, feet: { x: v.x, y: v.y, z: v.z }, cr: v.cr });
    }
    const w = WEAPONS[shot.weapon];
    const results = shot.dirs.map((d) => tracePellet(shot.origin, d, targets));
    const at = (i: number): [number, number, number] => {
      const r = results[i]!;
      const d = shot.dirs[i]!;
      return [r3(shot.origin.x + d.x * r.t), r3(shot.origin.y + d.y * r.t), r3(shot.origin.z + d.z * r.t)];
    };
    this.hooks.shot?.({
      id: sid,
      w: weaponIndex(shot.weapon),
      o: [r3(shot.origin.x), r3(shot.origin.y), r3(shot.origin.z)],
      e: results.slice(0, 4).map((_, i) => at(i)),
    });
    // ラウンドが終わったあとの撃ち合いではダメージなし
    if (this.round.phase !== 'combat') return;
    for (const [vid, hit] of sumDamage(results, (part, dist) => damageFor(w, part, dist))) {
      const first = results.findIndex((r) => r.target?.id === vid);
      this.damage(sid, shooter, vid, hit.dmg, hit.head, at(first), weaponIndex(shot.weapon));
    }
  }

  /** テスト用:その人を倒す */
  killForTest(sid: string) {
    const p = this.state.players.get(sid);
    if (p?.alive) this.onDeath(sid, p);
  }

  /** 倒された:いちばん良い武器と装置を落とす */
  private onDeath(sid: string, p: PlayerState) {
    p.alive = false;
    p.hp = 0;
    p.deaths++;
    this.botTeam.onDown(p);
    p.act = 0;
    p.actKind = 0;
    const slot = p.w1 >= 0 ? 1 : p.w2 >= 0 ? 2 : 0;
    if (slot) this.spawnDrop(slot === 1 ? p.w1 : p.w2, slot === 1 ? p.ammo1 : p.ammo2, p);
    if (p.hasDevice) {
      p.hasDevice = false;
      const d = this.device;
      d.status = 'dropped';
      d.carrier = '';
      d.x = p.x;
      d.y = p.y;
      d.z = p.z;
    }
    void sid;
  }

  /* ---------------- 武器を捨てる・拾う ---------------- */

  private spawnDrop(
    w: number,
    ammo: number,
    at: { x: number; y: number; z: number },
    owner?: string,
    yaw = 0,
  ) {
    const d = new DropState();
    d.w = w;
    d.ammo = ammo;
    // 捨てたときは少し前に置く
    d.x = at.x - (owner ? Math.sin(yaw) * 0.9 : 0);
    d.y = at.y;
    d.z = at.z - (owner ? Math.cos(yaw) * 0.9 : 0);
    const id = `d${++this.dropSeq}`;
    this.state.drops.set(id, d);
    if (owner) this.dropOwner.set(id, { sid: owner, until: this.time + 1.5 });
    return id;
  }

  dropHeld(sid: string, p: PlayerState) {
    const slot = p.cur;
    const w = slot === 1 ? p.w1 : p.w2;
    if (w < 0) return;
    this.spawnDrop(w, slot === 1 ? p.ammo1 : p.ammo2, p, sid, p.yaw);
    if (slot === 1) {
      p.w1 = -1;
      p.ammo1 = 0;
    } else {
      p.w2 = -1;
      p.ammo2 = 0;
    }
    const other = slot === 1 ? 2 : 1;
    if ((other === 1 ? p.w1 : p.w2) >= 0) {
      p.last = slot;
      p.cur = other;
      p.swapT = heldWeapon(p)!.swap;
    }
    p.reloading = 0;
    p.scoped = false;
  }

  private pickUp(dropId: string, p: PlayerState, sid: string) {
    const d = this.state.drops.get(dropId)!;
    const id = weaponAt(d.w)!;
    const w = WEAPONS[id];
    const slot = w.slot;
    // 同じ枠の武器を持っていたら、その場に置いて持ち替える
    if ((slot === 1 ? p.w1 : p.w2) >= 0)
      this.spawnDrop(slot === 1 ? p.w1 : p.w2, slot === 1 ? p.ammo1 : p.ammo2, p, sid, p.yaw);
    this.state.drops.delete(dropId);
    this.dropOwner.delete(dropId);
    equipWeapon(p, id);
    if (slot === 1) p.ammo1 = d.ammo;
    else p.ammo2 = d.ammo;
  }

  /** E:いちばん近い武器を拾う(持っている枠でも持ち替える) */
  pickupNearest(sid: string, p: PlayerState, swap: boolean) {
    let best: string | null = null;
    let bd = WEAPON_PICKUP_RANGE;
    for (const [id, d] of this.state.drops) {
      const dist = Math.hypot(d.x - p.x, d.z - p.z);
      const w = WEAPONS[weaponAt(d.w)!];
      if (!swap && (w.slot === 1 ? p.w1 : p.w2) >= 0) continue;
      const own = this.dropOwner.get(id);
      if (!swap && own && own.sid === sid && own.until > this.time) continue;
      if (dist < bd) {
        bd = dist;
        best = id;
      }
    }
    if (best) this.pickUp(best, p, sid);
  }

  /** 空いている枠の武器と、攻撃側の装置は近づくだけで拾う */
  private autoPickups() {
    const d = this.device;
    for (const [sid, p] of this.state.players) {
      if (!p.alive) continue;
      if (
        d.status === 'dropped' &&
        p.team === 'attack' &&
        Math.hypot(d.x - p.x, d.z - p.z) <= DEVICE.pickupRange
      ) {
        d.status = 'carried';
        d.carrier = sid;
        p.hasDevice = true;
      }
      if (this.state.drops.size) this.pickupNearest(sid, p, false);
    }
  }

  /* ---------------- 購入 ---------------- */

  /** 買えたら true。購入フェーズ中に、出現位置のまわりでだけ買える */
  buy(sid: string, item: ShopItem): boolean {
    const p = this.state.players.get(sid);
    if (!p || !p.alive || this.round.phase !== 'buy') return false;
    if (!inBox(p.x, p.z, BUY_ZONES[p.team])) return false;
    const price = priceOf(item);
    if (price > p.money) return false;
    if (item === 'smoke' || item === 'flash') {
      // 持てる数まで(スモーク1、フラッシュ2)
      if (item === 'smoke' ? p.nSmoke >= SHOP.smoke.max : p.nFlash >= SHOP.flash.max) return false;
      if (item === 'smoke') p.nSmoke++;
      else p.nFlash++;
    } else if (item === 'lightArmor' || item === 'fullArmor') {
      const a = armorAfterBuy(item, p.armor);
      if (a === null) return false;
      p.armor = a;
    } else {
      if (!WEAPON_IDS.includes(item)) return false;
      const w = WEAPONS[item];
      // 同じ枠の武器を持っていたら足元に置く(味方に渡せる)
      const cur = w.slot === 1 ? p.w1 : p.w2;
      if (cur >= 0) this.spawnDrop(cur, w.slot === 1 ? p.ammo1 : p.ammo2, p, sid, p.yaw + Math.PI);
      equipWeapon(p, item as WeaponId);
    }
    p.money -= price;
    return true;
  }

  /* ---------------- Bot 用の読み取り ---------------- */

  player(sid: string) {
    return this.state.players.get(sid);
  }
  entries() {
    return this.state.players.entries();
  }
  /** Bot が動かしている人(切断した人の代わりを含む) */
  botEntries(): [string, PlayerState][] {
    return [...this.state.players.entries()].filter(([id]) => this.bots.has(id));
  }
  /** 目の位置。cr を渡すと、そのしゃがみ具合のときの位置 */
  eyeOf(p: PlayerState, cr = p.cr): Vec3 {
    return { x: p.x, y: p.y + 1.62 - 0.5 * cr, z: p.z };
  }
}
