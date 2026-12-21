import { Room, type Client, type Rewind } from '@colyseus/core';
import {
  MAX_INPUT_CREDIT,
  MAX_REWIND_MS,
  PATCH_RATE,
  PLAYER,
  SHOP_ITEMS,
  SIM_RATE,
  type BuyMsg,
  type PlayerCommand,
  type ShopItem,
} from '@nova/shared';
import { Match, type SeenFn } from '../game/Match.ts';
import { MatchState, PlayerInput } from './MatchState.ts';

export interface JoinOptions {
  name?: string;
}
export interface CreateOptions {
  /** 1チームの人数(2 か 3) */
  size?: number;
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
      f.slot = f.slot <= 3 ? f.slot : 0;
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

  override onCreate(options: CreateOptions = {}) {
    const teamSize = options.size === 2 ? 2 : 3;
    this.maxClients = teamSize * 2;
    this.patchRate = 1000 / PATCH_RATE;
    this.rewind = this.allowRewindState({ maxRewindMs: MAX_REWIND_MS });
    this.rewind.attachAll(this.state.players, { fields: ['x', 'y', 'z', 'cr'], mode: 'snapshot' });
    this.match = new Match(
      this.state,
      { teamSize },
      {
        shot: (m) => this.broadcast('shot', m, { except: this.clients.getById(m.id) }),
        hit: (sid, m) => this.clients.getById(sid)?.send('hit', m),
        kill: (m) => this.broadcast('kill', m),
      },
    );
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
  }

  override onLeave(client: Client) {
    this.match.removePlayer(client.sessionId);
    this.credit.delete(client.sessionId);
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
  }
}
