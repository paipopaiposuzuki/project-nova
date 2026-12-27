/**
 * Bot のチームとしての動き:守り方の選択、見聞きした敵の共有と寄り、設置後の役割。
 * 1人ずつの移動と射撃は Bot.ts。人は数えず、Bot だけで役割を分ける。
 *
 * 守りの Bot が使ってよい情報は、Bot 自身が見た敵・聞いた足音・味方が倒された場所と、設置された場所だけ。
 * 攻撃側の行き先(Match.botSite)は、守りの側では読まない。
 */
import {
  BOT_LEVELS,
  MATCH,
  NAV_NODES,
  STEP_HEAR_RANGE,
  TERMINAL_POS,
  nearestNode,
  pathLength,
  type NavId,
  type NavNode,
} from '@nova/shared';
import type { PlayerState } from '../rooms/MatchState.ts';
import type { Match } from './Match.ts';

export type SiteId = 'A' | 'B';
const other = (s: SiteId): SiteId => (s === 'A' ? 'B' : 'A');

/** 守り方:1人ずつ / 片方に2人+中央 / 後ろに固まり、設置されてから取り返す */
export type DefensePlan = 'split' | 'stack' | 'retake';
export const DEFENSE_PLANS: readonly DefensePlan[] = ['split', 'stack', 'retake'];

/** 立つ場所と、そこから見張る方向(2つ以上なら順に見る) */
export interface Post {
  at: NavNode;
  looks: readonly NavNode[];
}
const post = (at: NavId, ...looks: NavId[]): Post => ({
  at: NAV_NODES[at],
  looks: looks.map((l) => NAV_NODES[l]),
});

/** 設置場所を守る位置:1人目 / 2人目 */
const HOLD: Record<SiteId, readonly [Post, Post]> = {
  A: [post('siteA', 'a5', 'ma'), post('aBack', 'a5', 'ma')],
  B: [post('siteB', 'b2', 'mb'), post('bNorth', 'b2', 'mb')],
};
/** 中央の奥で控え、わかった側へ寄る */
const MID = post('dMid', 'dc3', 'dc1');
/** 取り返す守り方で、設置されるまで待つ位置(出現位置の前) */
const BACK: readonly Post[] = [
  { at: { x: 0, z: -26 }, looks: [NAV_NODES.dc1] },
  { at: { x: -2.5, z: -27.5 }, looks: [NAV_NODES.da] },
  { at: { x: 2.5, z: -27.5 }, looks: [NAV_NODES.db] },
];
/** 設置後に攻撃側が分担する見張り:守りが来やすい順(北の出口・中央・攻めてきた通路)。助け合えるよう近くに立つ */
const WATCH: Record<SiteId, readonly [Post, Post, Post]> = {
  A: [post('aBack', 'da'), post('aHold', 'ma'), post('siteA', 'a5')],
  B: [post('bNorth', 'db'), post('siteB', 'mb'), post('bEast', 'b2')],
};
/** 取り返すときの入り方:北の出口から / 中央から。2方向から同時に入ると、見張りが追いつきにくい */
type Route = 'north' | 'mid';
interface RouteDef {
  /** 入る前に集まる所(設置場所からは見えない) */
  rally: NavNode;
  look: NavNode;
  /** この入り方では通らない通過点 */
  avoid: readonly NavId[];
}
const ROUTES: Record<SiteId, Record<Route, RouteDef>> = {
  A: {
    north: { rally: NAV_NODES.defA, look: NAV_NODES.da, avoid: ['ma', 'mb'] },
    mid: { rally: NAV_NODES.dc4, look: NAV_NODES.mn, avoid: ['da', 'db'] },
  },
  B: {
    north: { rally: NAV_NODES.defB, look: NAV_NODES.db, avoid: ['ma', 'mb'] },
    mid: { rally: NAV_NODES.dc4, look: NAV_NODES.mn, avoid: ['da', 'db'] },
  },
};

/** 見聞きした敵を覚えておく秒数 / 足音だけで寄る歩数 / 見たときは何歩ぶんに数えるか */
const MEMORY = 4;
const STEPS_TO_CALL = 4;
const SEEN_WEIGHT = 4;
/** 一度寄ったら、この秒数は逆へ寄り直さない / 何もなければ持ち場に戻る */
const CALL_HOLD = 4;
const CALL_FORGET = 10;
/** 設置場所の近くにいる Bot は、集まらずにその場で待つ */
const NEAR_DEVICE = 12;
/** 味方が敵を見つけた場所を気にする秒数(伝わるまでに callDelay かかる) / 足音のしたほうを気にする秒数 */
const ALERT = 2.5;
const NOISE = 1.5;
/** 爆発までこの秒数を切ったら、そろっていなくても入る(解除の7秒と、入って撃ち合う時間) */
const GO_BY = 20;

/** その位置が、どちらの設置場所への道か(中央など、どちらともいえなければ null) */
export function sideOfMap(x: number, z: number): SiteId | null {
  if (Math.abs(x) > 13 || (Math.abs(x) > 7 && z < -7)) return x < 0 ? 'A' : 'B';
  return null;
}

/** 割合どおりに守り方を選ぶ。同じものが2回続いたら、次は別のものにする */
export function pickPlan(
  weights: Record<DefensePlan, number>,
  history: readonly DefensePlan[],
  rng: () => number,
): DefensePlan {
  const [a, b] = history.slice(-2);
  const repeated = b !== undefined && a === b ? b : null;
  let list = DEFENSE_PLANS.filter((p) => p !== repeated && weights[p] > 0);
  if (!list.length) list = DEFENSE_PLANS.filter((p) => weights[p] > 0);
  if (!list.length) return 'split';
  let r = rng() * list.reduce((s, p) => s + weights[p], 0);
  for (const p of list) if ((r -= weights[p]) < 0) return p;
  return list[list.length - 1]!;
}

/** 生き残りの人数に合わせた見張りの分担。人数が減ったら1人が複数の方向を見る。ときどき装置も見る */
export function watchPosts(site: SiteId, count: number, device: NavNode): Post[] {
  const [north, mid, south] = WATCH[site];
  if (count >= 3)
    return Array.from({ length: count }, (_, i) => {
      const w = [north, mid, south][i % 3]!;
      return { at: w.at, looks: [w.looks[0]!, w.looks[0]!, device] };
    });
  if (count === 2)
    return [
      { at: north.at, looks: [north.looks[0]!, north.looks[0]!, device] },
      { at: mid.at, looks: [mid.looks[0]!, south.looks[0]!, device] },
    ];
  return [{ at: south.at, looks: [north.looks[0]!, device, mid.looks[0]!, device, south.looks[0]!] }];
}

interface Clue {
  site: SiteId;
  t: number;
  weight: number;
}

export class BotTeam {
  plan: DefensePlan = 'split';
  /** 「2人+1人」で、2人で守る側 */
  stackSite: SiteId = 'A';
  /** 寄っている設置場所 */
  called: SiteId | null = null;
  /** 取り返しに入ってよい */
  go = false;

  private history: DefensePlan[] = [];
  /** 守りの持ち場(ラウンドの始めに決める) */
  private posts = new Map<string, { site: SiteId | null; post: Post }>();
  /** 寄った先での位置 */
  private helpers = new Map<string, Post>();
  /** 1人だけで寄っている Bot */
  private lone: string | null = null;
  private clues: Clue[] = [];
  private calledAt = 0;
  private lastClue = 0;
  /** 寄ると決めてから動き出すまで */
  private pending: { site: SiteId; at: number } | null = null;
  private picker: string | null = null;
  private defuser: string | null = null;
  private routes = new Map<string, Route>();
  private watch = new Map<string, Post>();
  private watchKey = '';
  /** チームごとの、最後に敵を見つけた場所 */
  private alerts: Partial<Record<'attack' | 'defense', { at: NavNode; from: number; until: number }>> = {};
  /** 守りが最後に聞いた足音の場所 */
  private noise: { at: NavNode; until: number } | null = null;

  constructor(private match: Match) {}

  private get lv() {
    return BOT_LEVELS[this.match.state.botLevel];
  }

  /** 生きている Bot(切断した人の代わりを含む) */
  private alive(team: 'attack' | 'defense'): [string, PlayerState][] {
    return this.match.botEntries().filter(([, p]) => p.alive && p.team === team);
  }

  onRoundStart() {
    const m = this.match;
    const half = m.round.num === 1 || m.round.num === MATCH.halfLength + 1;
    if (half) this.history = [];
    this.called = null;
    this.pending = null;
    this.lone = null;
    this.clues = [];
    this.helpers.clear();
    this.posts.clear();
    this.go = false;
    this.picker = null;
    this.defuser = null;
    this.routes.clear();
    this.watchKey = '';
    this.alerts = {};
    this.noise = null;
    const lv = this.lv;
    this.plan = pickPlan(
      { split: lv.holdSplit, stack: lv.holdStack, retake: lv.holdRetake },
      this.history,
      m.rng,
    );
    this.history.push(this.plan);
    this.stackSite = m.rng() < 0.5 ? 'A' : 'B';
    // だれがどこを守るかも毎回変える
    const bots = this.alive('defense').map(([id]) => id);
    for (let i = bots.length - 1; i > 0; i--) {
      const j = Math.floor(m.rng() * (i + 1));
      [bots[i], bots[j]] = [bots[j]!, bots[i]!];
    }
    const first: SiteId = m.rng() < 0.5 ? 'A' : 'B';
    const hold = (site: SiteId, i: 0 | 1) => ({ site, post: HOLD[site][i] });
    const slots =
      this.plan === 'split'
        ? [hold(first, 0), hold(other(first), 0), { site: null, post: MID }]
        : this.plan === 'stack'
          ? // 2対2では、1人が中央に残る
            m.teamSize === 2
            ? [hold(this.stackSite, 0), { site: null, post: MID }]
            : [hold(this.stackSite, 0), hold(this.stackSite, 1), { site: null, post: MID }]
          : BACK.map((p) => ({ site: null, post: p }));
    bots.forEach((id, i) => this.posts.set(id, slots[i % slots.length]!));
  }

  /* ---------------- 見聞きした敵 ---------------- */

  private clue(x: number, z: number, weight: number) {
    const site = sideOfMap(x, z);
    if (site) this.clues.push({ site, t: this.match.time, weight });
  }

  /** Bot が敵を見つけた。味方の Bot に場所を伝える */
  onSeen(spotter: PlayerState, enemy: PlayerState) {
    const from = this.match.time + this.lv.callDelay;
    const old = this.alerts[spotter.team];
    // もう伝わっている間に見つけたら、すぐ新しい場所に変わる
    const known = old && this.match.time >= old.from && this.match.time < old.until;
    this.alerts[spotter.team] = {
      at: { x: enemy.x, z: enemy.z },
      from: known ? this.match.time : Math.min(from, old && this.match.time < old.from ? old.from : from),
      until: (known ? this.match.time : from) + ALERT,
    };
    if (spotter.team === 'defense') this.clue(enemy.x, enemy.z, SEEN_WEIGHT);
  }

  /** 解除を始めた音。近くの攻撃側の Bot は、遅れて装置のほうを向く(ふりかどうかはわからない) */
  onDefuse() {
    const d = this.match.device;
    const near = this.alive('attack').some(([, p]) => Math.hypot(p.x - d.x, p.z - d.z) <= STEP_HEAR_RANGE);
    if (!this.lv.hear || !near) return;
    const from = this.match.time + this.lv.callDelay;
    this.alerts.attack = { at: { x: d.x, z: d.z }, from, until: from + ALERT };
  }

  /** 中央の端末の起動音(どこにいても聞こえる)。起動された側の Bot は、遅れて中央のほうを警戒する。Bot は端末を使わない */
  onTerminal(user: 'attack' | 'defense') {
    if (!this.lv.hear) return;
    const from = this.match.time + this.lv.callDelay;
    this.alerts[user === 'attack' ? 'defense' : 'attack'] = { at: TERMINAL_POS, from, until: from + ALERT };
  }

  /** 守りの味方が倒された場所(撃破ログと地図で、人にもわかる) */
  onDown(p: PlayerState) {
    if (p.team === 'defense') this.clue(p.x, p.z, SEEN_WEIGHT);
  }

  /** 攻撃側の足音。人と同じ距離まで聞こえる */
  onStep(p: PlayerState) {
    if (!this.lv.hear || p.team !== 'attack' || this.match.round.phase !== 'combat') return;
    const heard = this.alive('defense').some(([, o]) => Math.hypot(o.x - p.x, o.z - p.z) <= STEP_HEAR_RANGE);
    if (!heard) return;
    this.clue(p.x, p.z, 1);
    this.noise = { at: { x: p.x, z: p.z }, until: this.match.time + NOISE };
  }

  /* ---------------- 毎刻み ---------------- */

  update() {
    const m = this.match;
    if (m.round.phase !== 'combat') return;
    const d = m.device;
    if (d.status === 'dropped') {
      if (!this.isAlive(this.picker)) this.picker = this.nearest('attack', d);
    } else this.picker = null;
    if (d.status === 'planted') {
      this.updateRetake();
      this.updateWatch();
    } else if (this.plan !== 'retake') this.updateCall();
  }

  private isAlive(id: string | null) {
    return id !== null && !!this.match.player(id)?.alive;
  }

  /** その場所まで歩いて、いちばん近い Bot */
  private nearest(team: 'attack' | 'defense', to: NavNode): string | null {
    return this.byDistance(team, to)[0]?.[0] ?? null;
  }
  private byDistance(team: 'attack' | 'defense', to: NavNode) {
    const goal = nearestNode(to.x, to.z);
    return this.alive(team)
      .map(
        ([id, p]) =>
          [id, pathLength(nearestNode(p.x, p.z), goal) + 0.1 * Math.hypot(p.x - to.x, p.z - to.z)] as const,
      ) // prettier-ignore
      .sort((a, b) => a[1] - b[1]);
  }

  /** 寄るかどうか。1人は残るので、音で誘って逆を突ける */
  private updateCall() {
    const now = this.match.time;
    this.clues = this.clues.filter((c) => now - c.t < MEMORY);
    const score = (s: SiteId) => this.clues.reduce((a, c) => a + (c.site === s ? c.weight : 0), 0);
    const [a, b] = [score('A'), score('B')];
    const best: SiteId = a >= b ? 'A' : 'B';
    if (Math.max(a, b) >= STEPS_TO_CALL) {
      this.lastClue = now;
      const free = this.called === null || now - this.calledAt > CALL_HOLD;
      if (best !== this.called && free && !this.pending)
        this.pending = { site: best, at: now + this.lv.callDelay };
    } else if (this.called && now - this.lastClue > CALL_FORGET) this.call(null);
    if (this.pending && now >= this.pending.at) {
      this.call(this.pending.site);
      this.pending = null;
    }
  }

  private call(site: SiteId | null) {
    this.called = site;
    this.calledAt = this.match.time;
    this.helpers.clear();
    this.lone = null;
    if (!site) return;
    const order = this.byDistance('defense', HOLD[site][0].at).map(([id]) => id);
    // もともとそこを守っている Bot は動かさない
    const own = order.filter((id) => this.posts.get(id)?.site === site);
    const come = [...own, ...order.filter((id) => !own.includes(id))].slice(0, Math.max(1, order.length - 1));
    const free = HOLD[site].filter((p) => !own.some((id) => this.posts.get(id)!.post === p));
    const joining = come.filter((id) => !own.includes(id));
    this.lone = joining.length === 1 ? joining[0]! : null;
    for (const id of come) if (!own.includes(id)) this.helpers.set(id, free.shift() ?? HOLD[site][1]);
  }

  /** 設置されたら、そろってから一緒に入る */
  private updateRetake() {
    const m = this.match;
    const d = m.device;
    const bots = this.alive('defense');
    if (!this.routes.size) this.pickRoutes(bots);
    if (!this.go) {
      const ready = bots.every(([id, p]) => {
        const r = this.route(id).rally;
        return Math.hypot(p.x - r.x, p.z - r.z) < 3.5 || this.isNearDevice(p);
      });
      const enemies = [...m.entries()].some(([, p]) => p.alive && p.team === 'attack');
      this.go = !this.lv.regroup || ready || !enemies || d.timeLeft < GO_BY;
    }
    // 人が解除しているなら任せる。役は、倒されるまで代わらない
    const human = [...m.entries()].some(([, p]) => p.alive && !p.isBot && p.actKind === 2);
    if (human) this.defuser = null;
    else if (!this.isAlive(this.defuser)) this.defuser = this.nearest('defense', d);
  }

  private get plantSite(): SiteId {
    return this.match.device.site === 'B' ? 'B' : 'A';
  }
  private route(id: string): RouteDef {
    return ROUTES[this.plantSite][this.routes.get(id) ?? 'north'];
  }
  /** 中央に近い人から、毎回違う人数を中央へ回す。設置場所に近い人はそのまま待つ */
  private pickRoutes(bots: [string, PlayerState][]) {
    const c = ROUTES[this.plantSite].mid.rally;
    const far = (p: PlayerState) => Math.hypot(p.x - c.x, p.z - c.z);
    const order = [...bots].sort((a, b) => far(a[1]) - far(b[1]));
    const mids = order.length >= 3 ? 1 + Math.floor(this.match.rng() * 2) : this.match.rng() < 0.6 ? 1 : 0;
    order.forEach(([id], i) => this.routes.set(id, i < mids ? 'mid' : 'north'));
  }

  private isNearDevice(p: PlayerState) {
    const d = this.match.device;
    return Math.hypot(p.x - d.x, p.z - d.z) < NEAR_DEVICE;
  }

  /** 設置後の見張り。生き残りが変わったときだけ分担し直す */
  private updateWatch() {
    const d = this.match.device;
    const bots = this.alive('attack');
    const key = bots.map(([id]) => id).join();
    if (key === this.watchKey) return;
    this.watchKey = key;
    this.watch.clear();
    const left = new Map(bots);
    for (const w of watchPosts(this.plantSite, bots.length, { x: d.x, z: d.z })) {
      let best: string | null = null;
      let bd = Infinity;
      for (const [id, p] of left) {
        const dist = Math.hypot(p.x - w.at.x, p.z - w.at.z);
        if (dist < bd) {
          bd = dist;
          best = id;
        }
      }
      if (!best) break;
      this.watch.set(best, w);
      left.delete(best);
    }
  }

  /* ---------------- Bot が読む ---------------- */

  isPicker(sid: string) {
    return this.picker === sid;
  }
  isDefuser(sid: string) {
    return this.defuser === sid;
  }
  /** 攻撃側:設置後の見張りの位置 */
  watchPost(sid: string): Post | null {
    return this.watch.get(sid) ?? null;
  }
  /**
   * 守り:設置されるまでの持ち場(寄っているときは、その位置)。
   * 1人で寄るときは、そこの味方がまだ戦っていれば加勢し、もう倒されていたら外で設置を待つ(1人ずつ倒されないように)
   */
  holdPost(sid: string): Post {
    if (sid === this.lone && this.called) {
      const fighting = [...this.posts].some(([id, h]) => h.site === this.called && this.isAlive(id));
      if (!fighting) {
        const r = ROUTES[this.called].north;
        return { at: r.rally, looks: [r.look] };
      }
    }
    return this.helpers.get(sid) ?? this.posts.get(sid)?.post ?? MID;
  }
  /** 守り:取り返す前に待つ場所。もう入ってよければ null */
  waitPost(sid: string, me: PlayerState): Post | null {
    if (this.go) return null;
    const d = this.match.device;
    if (this.isNearDevice(me)) return { at: { x: me.x, z: me.z }, looks: [d, ...this.threats()] };
    const r = this.route(sid);
    const i = this.alive('defense').findIndex(([id]) => id === sid);
    return { at: { x: r.rally.x, z: r.rally.z + [0, 1.2, -1.2][i % 3]! }, looks: [r.look] };
  }
  /** 守りが通らない通過点。1人で寄るときは、中央の通路に出ずに後ろを回る */
  avoidFor(sid: string): readonly NavId[] {
    return this.match.device.status === 'planted'
      ? this.route(sid).avoid
      : this.lone === sid
        ? ['ma', 'mb']
        : [];
  }
  /** 味方が敵を見つけた場所(少しの間だけ) */
  alertFor(team: 'attack' | 'defense'): NavNode | null {
    const a = this.alerts[team];
    return a && a.from <= this.match.time && a.until > this.match.time ? a.at : null;
  }
  /** 守り:見張る方向のうち、足音のしたほう(聞こえていなければ null) */
  noisyLook(me: PlayerState, looks: readonly NavNode[]): NavNode | null {
    const n = this.noise;
    if (!n || n.until <= this.match.time || me.team !== 'defense') return null;
    if (Math.hypot(me.x - n.at.x, me.z - n.at.z) > STEP_HEAR_RANGE) return null;
    const far = (l: NavNode) => Math.hypot(l.x - n.at.x, l.z - n.at.z);
    return looks.reduce<NavNode | null>((b, l) => (!b || far(l) < far(b) ? l : b), null);
  }
  /** 装置のまわりで警戒する方向 */
  threats(): NavNode[] {
    return WATCH[this.plantSite].map((w) => w.looks[0]!);
  }
}
