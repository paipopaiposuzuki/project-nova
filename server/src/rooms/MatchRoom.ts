import { Room, type Client, type Rewind } from '@colyseus/core';
import {
  MATCH,
  MAX_INPUT_CREDIT,
  MAX_REWIND_MS,
  PATCH_RATE,
  PLAYER,
  RESPAWN_SEC,
  SIM_RATE,
  SPAWNS,
  WEAPONS,
  WEAPON_IDS,
  damageFor,
  equipWeapon,
  initWeapons,
  stepPlayer,
  sumDamage,
  tracePellet,
  weaponIndex,
  createMoveState,
  type BuyMsg,
  type HitMsg,
  type KillMsg,
  type PlayerCommand,
  type ShotMsg,
  type Shot,
  type ShotTarget,
  type WeaponId,
} from '@nova/shared';
import { MatchState, PlayerInput, PlayerState, type Team } from './MatchState.ts';

export interface JoinOptions {
  name?: string;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** 試合1つぶんのルーム。フェーズ2:撃ち合い(移動・射撃はサーバーが計算し、巻き戻して当てる) */
export class MatchRoom extends Room<{ state: MatchState; input: PlayerInput }> {
  override maxClients = MATCH.maxPlayersPerTeam * 2;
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
  /** 1刻みに1つ増え、入力を1つ使うと1つ減る(速く送っても速くは動けない) */
  private credit = new Map<string, number>();
  private respawnAt = new Map<string, number>();
  private simTime = 0;

  override onCreate() {
    this.patchRate = 1000 / PATCH_RATE;
    this.rewind = this.allowRewindState({ maxRewindMs: MAX_REWIND_MS });
    this.rewind.attachAll(this.state.players, { fields: ['x', 'y', 'z', 'cr'], mode: 'snapshot' });
    this.setFixedTimestep((ctx) => this.tick(ctx.dt), SIM_RATE);
    this.onMessage('buy', (client: Client, msg: BuyMsg) => this.buy(client, msg));
    if (process.env.NOVA_DEBUG)
      this.onMessage('debug:teleport', (client: Client, m: { x: number; z: number }) => {
        const p = this.state.players.get(client.sessionId);
        if (p) Object.assign(p, { x: m.x, y: 0, z: m.z, vx: 0, vy: 0, vz: 0 });
      });
    if (process.env.NOVA_DEBUG)
      this.onMessage('debug:heal', (client: Client) => {
        const p = this.state.players.get(client.sessionId);
        if (p?.alive) p.hp = PLAYER.maxHp;
      });
  }

  override onJoin(client: Client, options?: JoinOptions) {
    const p = new PlayerState();
    p.name = (options?.name ?? '').slice(0, 16) || `Player ${this.clients.length}`;
    p.team = this.pickTeam();
    p.seed = (Math.random() * 0xffffffff) >>> 0;
    this.spawn(p);
    this.state.players.set(client.sessionId, p);
    this.credit.set(client.sessionId, 0);
  }

  override onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.credit.delete(client.sessionId);
    this.respawnAt.delete(client.sessionId);
  }

  /** 人数の少ないほうへ入れる。同数なら攻撃側。 */
  private pickTeam(): Team {
    let attack = 0;
    let defense = 0;
    this.state.players.forEach((p) => (p.team === 'attack' ? attack++ : defense++));
    return defense < attack ? 'defense' : 'attack';
  }

  private spawn(p: PlayerState) {
    const sp = SPAWNS[p.team];
    let n = 0;
    this.state.players.forEach((o) => o !== p && o.team === p.team && n++);
    Object.assign(p, createMoveState(sp.x + (n - 1) * 1.5, 0, sp.z));
    p.yaw = p.team === 'attack' ? 0 : Math.PI;
    p.pitch = 0;
    p.hp = PLAYER.maxHp;
    p.alive = true;
    initWeapons(p, 'rifle', 'classic');
  }

  private tick(dt: number) {
    this.simTime += dt;
    for (const [sid, p] of this.state.players) {
      let credit = Math.min(MAX_INPUT_CREDIT, (this.credit.get(sid) ?? 0) + 1);
      for (const cmd of this.inputs.get(sid)) {
        if (credit < 1) break;
        credit--;
        if (!p.alive) continue;
        const c = cmd as unknown as PlayerCommand;
        const ev = stepPlayer(p, c, dt, p.seed);
        p.yaw = c.yaw;
        p.pitch = c.pitch;
        if (ev.shot) this.resolveShot(sid, p, ev.shot);
      }
      this.credit.set(sid, credit);
    }
    for (const [sid, t] of this.respawnAt) {
      if (this.simTime < t) continue;
      this.respawnAt.delete(sid);
      const p = this.state.players.get(sid);
      if (p) this.spawn(p);
    }
  }

  /** 撃った人が見ていた時刻まで巻き戻して当たりを決める */
  private resolveShot(sid: string, shooter: PlayerState, shot: Shot) {
    const seen = this.rewind.lastSeenBy(sid);
    if (process.env.NOVA_DEBUG_REWIND)
      console.log(`[rewind] ${sid} ${Math.round(this.clock.elapsedTime - seen.time)}ms`);
    const targets: ShotTarget[] = [];
    for (const [id, o] of this.state.players) {
      if (id === sid || !o.alive) continue;
      targets.push({
        id,
        feet: { x: seen.value(o, 'x'), y: seen.value(o, 'y'), z: seen.value(o, 'z') },
        cr: seen.value(o, 'cr'),
      });
    }
    const w = WEAPONS[shot.weapon];
    const results = shot.dirs.map((d) => tracePellet(shot.origin, d, targets));
    const at = (i: number): [number, number, number] => {
      const r = results[i]!;
      const d = shot.dirs[i]!;
      return [r3(shot.origin.x + d.x * r.t), r3(shot.origin.y + d.y * r.t), r3(shot.origin.z + d.z * r.t)];
    };
    const msg: ShotMsg = {
      id: sid,
      w: weaponIndex(shot.weapon),
      o: [r3(shot.origin.x), r3(shot.origin.y), r3(shot.origin.z)],
      e: results.slice(0, 4).map((_, i) => at(i)),
    };
    const shooterClient = this.clients.getById(sid);
    this.broadcast('shot', msg, { except: shooterClient });

    for (const [vid, hit] of sumDamage(results, (part, dist) => damageFor(w, part, dist))) {
      const v = this.state.players.get(vid);
      if (!v || !v.alive) continue;
      v.hp = Math.max(0, v.hp - hit.dmg);
      const kill = v.hp <= 0;
      const first = results.findIndex((r) => r.target?.id === vid);
      if (shooterClient)
        shooterClient.send('hit', {
          id: vid,
          dmg: hit.dmg,
          head: hit.head,
          kill,
          at: at(first),
        } satisfies HitMsg);
      if (kill) {
        v.alive = false;
        v.deaths++;
        shooter.kills++;
        this.respawnAt.set(vid, this.simTime + RESPAWN_SEC);
        this.broadcast('kill', {
          killer: sid,
          victim: vid,
          w: weaponIndex(shot.weapon),
          head: hit.head,
        } satisfies KillMsg);
      }
    }
  }

  /** フェーズ2はお金なしで、選んだ武器をすぐ持たせる(フェーズ3で購入フェーズと経済を入れる) */
  private buy(client: Client, msg: BuyMsg) {
    const p = this.state.players.get(client.sessionId);
    const id = msg?.weapon as WeaponId;
    if (!p || !p.alive || !WEAPON_IDS.includes(id)) return;
    equipWeapon(p, id);
  }
}
