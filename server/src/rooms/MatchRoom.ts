import { Room, type Client, type Rewind } from '@colyseus/core';
import {
  MAX_INPUT_CREDIT,
  MAX_REWIND_MS,
  PATCH_RATE,
  PLAYER,
  ROOM_ID_PATTERN,
  SEAT_HOLD,
  SHOP_ITEMS,
  SIM_RATE,
  type BuyMsg,
  type HelloMsg,
  type DefuseMsg,
  type StepMsg,
  STEP_HEAR_RANGE,
  type PlayerCommand,
  type ShopItem,
  toBotLevel,
} from '@nova/shared';
import { networkInterfaces } from 'node:os';
import { Match, type SeenFn } from '../game/Match.ts';
import { currentTuning, onTuningChange, refreshTuning } from '../tuning.ts';
import { StateView } from '@colyseus/schema';
import { MatchState, PlayerInput, PlayerState } from './MatchState.ts';

export interface JoinOptions {
  name?: string;
}
export interface CreateOptions {
  /** 1チームの人数(2 か 3) */
  size?: number;
  /** Bot の強さ('easy' | 'normal' | 'hard'。なければ「ふつう」) */
  botLevel?: string;
  /** 友達と遊ぶ部屋:マッチメイキングに出さず(URL を知っている人だけ入れる)、待合室で集まってから始める */
  private?: boolean;
  /** 部屋の番号。招待 URL の部屋が消えていたとき(サーバーが眠ったなど)、同じ URL で作り直すために使う */
  roomId?: string;
}

/**
 * 試合1つぶんのルーム。入力の受け取り・巻き戻し・通信をして、試合の進行は Match に任せる。
 * 足りない人数は Bot で埋める。
 */
export class MatchRoom extends Room<{ state: MatchState; input: PlayerInput }> {
  override maxClients = 6;
  override state = new MatchState();
  override inputs = this.defineInput(PlayerInput, {
    bufferMaxSize: 64,
    sanitize: (f: PlayerInput) => {
      f.forward = Math.max(-1, Math.min(1, Math.trunc(f.forward) || 0));
      f.strafe = Math.max(-1, Math.min(1, Math.trunc(f.strafe) || 0));
      f.slot = f.slot <= 5 || f.slot === 9 ? f.slot : 0;
      if (!Number.isFinite(f.yaw)) f.yaw = 0;
      f.yaw = Math.atan2(Math.sin(f.yaw), Math.cos(f.yaw));
      f.pitch = Number.isFinite(f.pitch) ? Math.max(-1.5, Math.min(1.5, f.pitch)) : 0;
    },
  });
  private rewind!: Rewind;
  match!: Match;
  /** 1刻みに1つ増え、入力を1つ使うと1つ減る(速く送っても速くは動けない) */
  private credit = new Map<string, number>();
  private seen: SeenFn = (sid, t) => {
    const v = this.rewind.lastSeenBy(sid);
    return { x: v.value(t, 'x'), y: v.value(t, 'y'), z: v.value(t, 'z'), cr: v.value(t, 'cr') };
  };

  /** 今ある、番号を指定して作った部屋 */
  private static reused = new Set<string>();

  override onCreate(options: CreateOptions = {}) {
    if (options.roomId !== undefined) {
      const id = String(options.roomId);
      // 友達の部屋だけ。同時に2人が作ろうとしたら、2人目は断る(クライアントは入り直す)
      if (!options.private || !ROOM_ID_PATTERN.test(id) || MatchRoom.reused.has(id))
        throw new Error('この番号の部屋は作れません');
      MatchRoom.reused.add(id);
      this.roomId = id;
    }
    const teamSize = options.size === 2 ? 2 : 3;
    this.maxClients = teamSize * 2;
    this.patchRate = 1000 / PATCH_RATE;
    this.rewind = this.allowRewindState({ maxRewindMs: MAX_REWIND_MS });
    this.rewind.attachAll(this.state.players, { fields: ['x', 'y', 'z', 'cr'], mode: 'snapshot' });
    const lobby = !!options.private;
    if (lobby) void this.setPrivate(true);
    this.match = new Match(
      this.state,
      { teamSize, lobby, botLevel: toBotLevel(options.botLevel) },
      {
        shot: (m) => this.broadcast('shot', m, { except: this.clients.getById(m.id) }),
        hit: (sid, m) => this.clients.getById(sid)?.send('hit', m),
        hurt: (sid, m) => this.clients.getById(sid)?.send('hurt', m),
        death: (sid, m) => this.clients.getById(sid)?.send('death', m),
        kill: (m) => this.broadcast('kill', m),
        nade: (m) => this.broadcast('nade', m),
        mark: (to, m) => {
          for (const sid of to) this.clients.getById(sid)?.send('mark', m);
        },
        swing: (m) => this.broadcast('swing', m, { except: this.clients.getById(m.id) }),
        // 試合の始めに tuning.json を読み直す(変わっていれば全部屋のクライアントに配られる)
        matchStart: () => refreshTuning(),
        size: (n) => (this.maxClients = n * 2),
        terminal: (to, m) => {
          for (const sid of to) this.clients.getById(sid)?.send('terminal', m);
        },
        // 解除を始めた音は、敵にも味方にも近くなら聞こえる(始めた本人にも)
        defuse: (x, z) => {
          for (const c of this.clients) {
            const me = this.state.players.get(c.sessionId);
            if (me && Math.hypot(me.x - x, me.z - z) <= STEP_HEAR_RANGE)
              c.send('defuse', {
                x: Math.round(x * 10) / 10,
                z: Math.round(z * 10) / 10,
              } satisfies DefuseMsg);
          }
        },
        // 足音は近くの人にだけ(見えていない相手の足音も聞こえる)
        step: (sid, x, z) => {
          for (const c of this.clients) {
            if (c.sessionId === sid) continue;
            const me = this.state.players.get(c.sessionId);
            if (me && Math.hypot(me.x - x, me.z - z) <= STEP_HEAR_RANGE)
              c.send('step', { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 } satisfies StepMsg);
          }
        },
      },
    );
    this.offTuning = onTuningChange((t) => this.broadcast('tuning', { t }));
    this.onMessage('team', (client: Client, msg: { group: number }) => {
      if (msg?.group === 0 || msg?.group === 1) this.match.chooseTeam(client.sessionId, msg.group);
    });
    this.onMessage('name', (client: Client, msg: { name: string }) =>
      this.match.rename(client.sessionId, msg?.name),
    );
    this.onMessage('size', (client: Client, msg: { size: number }) =>
      this.match.chooseSize(client.sessionId, msg?.size),
    );
    this.onMessage('botLevel', (client: Client, msg: { level: string }) =>
      this.match.chooseBotLevel(client.sessionId, msg?.level),
    );
    this.onMessage('balance', (client: Client) => this.match.autoTeams(client.sessionId));
    this.onMessage('again', (client: Client) => this.match.voteAgain(client.sessionId));
    this.onMessage('teams', (client: Client) => this.match.voteTeams(client.sessionId));
    this.onMessage('mark', (client: Client) => this.match.mark(client.sessionId, this.seen));
    this.onMessage('start', (client: Client) => this.match.startFromLobby(client.sessionId));
    this.setFixedTimestep((ctx) => this.tick(ctx.dt), SIM_RATE);
    this.onMessage('buy', (client: Client, msg: BuyMsg) => {
      if (SHOP_ITEMS.includes(msg?.weapon as ShopItem))
        this.match.buy(client.sessionId, msg.weapon as ShopItem);
    });
    if (process.env.NOVA_DEBUG) {
      this.onMessage('debug:teleport', (client: Client, m: { x: number; z: number }) => {
        const p = this.state.players.get(client.sessionId);
        if (p) Object.assign(p, { x: m.x, y: 0, z: m.z, vx: 0, vy: 0, vz: 0 });
      });
      this.onMessage('debug:heal', (client: Client) => {
        const p = this.state.players.get(client.sessionId);
        if (p?.alive) p.hp = PLAYER.maxHp;
      });
      /** 試合の段階を進める(テスト用):残り時間を0にする */
      this.onMessage('debug:skip', () => {
        this.state.round.timeLeft = 0;
      });
      /** Bot を外す(テスト用) */
      this.onMessage('debug:nobots', () => {
        for (const [sid, p] of this.state.players) if (p.isBot) this.match.removePlayer(sid);
        this.match.botsDisabled = true;
      });
      /** 自分を倒す(テスト用:観戦の確認) */
      this.onMessage('debug:kill', (client: Client) => this.match.killForTest(client.sessionId));
      /** 試合を最初からやり直す(テスト用) */
      this.onMessage('debug:restart', () => this.match.startMatch());
      this.onMessage('debug:money', (client: Client, m: { money: number }) => {
        const p = this.state.players.get(client.sessionId);
        if (p) p.money = m.money;
      });
    }
  }

  override onJoin(client: Client, options?: JoinOptions) {
    const name = (options?.name ?? '').slice(0, 16) || `Player ${this.clients.length}`;
    this.match.addHuman(client.sessionId, name);
    this.credit.set(client.sessionId, 0);
    // 見えている人だけを送る(players は @view())
    client.view = new StateView();
    this.shown.set(client.sessionId, new Set());
    this.updateView(client);
    this.greet(client);
  }

  /** 席を残しておく秒数(テストで短くする) */
  static seatHold: number = SEAT_HOLD;

  /** 通信が切れた・ページを閉じた(自分で「部屋を出る」を選んだときは、ここを通らず onLeave になる) */
  override onDrop(client: Client) {
    this.match.disconnect(client.sessionId);
    this.credit.set(client.sessionId, 0);
    // 時間内に戻らなければ onLeave が呼ばれる
    this.allowReconnection(client, MatchRoom.seatHold).catch(() => {});
  }

  override onReconnect(client: Client) {
    this.match.reconnect(client.sessionId);
    // いない間に見えなくなった相手を送らないよう、先に見える範囲を合わせ直す
    this.updateView(client);
    this.greet(client);
  }

  /** 入った人・戻った人(ページを開き直した場合もある)に、最初に要る情報を送る */
  private greet(client: Client) {
    client.send('hello', {
      lan: lanAddresses(),
      url: process.env.NOVA_PUBLIC_URL ?? '',
    } satisfies HelloMsg);
    client.send('tuning', { t: currentTuning() });
  }

  /** 部屋を出た(自分で出た、または60秒戻らなかった) */
  override onLeave(client: Client) {
    this.match.removePlayer(client.sessionId);
    this.credit.delete(client.sessionId);
    this.shown.delete(client.sessionId);
  }

  private offTuning: (() => void) | null = null;
  /** 各クライアントの StateView に入れているプレイヤー */
  private shown = new Map<string, Set<PlayerState>>();
  private viewTick = 0;

  /** そのクライアントに見えているプレイヤーだけを StateView に入れる */
  private updateView(client: Client) {
    const view = client.view;
    const shown = this.shown.get(client.sessionId);
    if (!view || !shown) return;
    const vis = this.match.visibleTo(client.sessionId);
    for (const p of shown) if (!this.state.players.has(this.idOf(p) ?? '')) shown.delete(p);
    for (const [id, p] of this.state.players) {
      const want = vis.has(id);
      if (want && !shown.has(p)) {
        view.add(p);
        shown.add(p);
      } else if (!want && shown.has(p)) {
        view.remove(p);
        shown.delete(p);
      }
    }
  }

  private idOf(p: PlayerState): string | undefined {
    for (const [id, o] of this.state.players) if (o === p) return id;
    return undefined;
  }

  override onDispose() {
    MatchRoom.reused.delete(this.roomId);
    this.offTuning?.();
  }

  private tick(dt: number) {
    for (const client of this.clients) {
      const sid = client.sessionId;
      let credit = Math.min(MAX_INPUT_CREDIT, (this.credit.get(sid) ?? 0) + 1);
      for (const cmd of this.inputs.get(sid)) {
        if (credit < 1) break;
        credit--;
        this.match.applyInput(sid, cmd as unknown as PlayerCommand, dt, this.seen);
      }
      this.credit.set(sid, credit);
    }
    this.match.tick(dt);
    // 見えている相手の更新は毎秒20回
    if (++this.viewTick % 3 === 0) for (const c of this.clients) this.updateView(c);
  }
}

/** このPCの LAN の IPv4(招待 URL 用) */
function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces()))
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}
