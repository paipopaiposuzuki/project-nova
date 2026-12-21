/**
 * Bot:足りない人数を埋める簡単な相手。人と同じ PlayerCommand を毎刻み作り、サーバーの判定をそのまま使う。
 * - 攻撃側:決めた設置場所へ通路を通って向かい、装置を持った Bot が設置する。設置後は装置の近くを守る
 * - 防衛側:設置場所や中央を守り、設置されたらいちばん近い Bot が解除しに行く
 * - 見えた敵には、反応の遅れ(0.35〜0.65秒)と照準のずれをつけて撃つ
 */
import {
  BULLET_BOXES,
  DEVICE,
  NAV_NODES,
  ROUND_TIME,
  ammoOf,
  emptyCommand,
  findPath,
  heldWeapon,
  nearestNode,
  raycastBoxes,
  segmentThroughSmoke,
  weaponAt,
  type NavId,
  type PlayerCommand,
  type ShopItem,
} from '@nova/shared';
import type { PlayerState } from '../rooms/MatchState.ts';
import type { Match } from './Match.ts';

const TURN_SPEED = 7; // rad/s
const SIGHT = 45; // m
const FOV = (110 * Math.PI) / 180;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class BotBrain {
  private path: NavId[] = [];
  private pathGoal: string = '';
  private target: string | null = null;
  private lostT = 0;
  private reactT = 0;
  private errYaw = 0;
  private errPitch = 0;
  private yaw = 0;
  private pitch = 0;
  private burstT = 0;
  private lastFire = false;
  private stuckT = 0;
  private stuckFrom = { x: 0, z: 0 };
  private unstuckT = 0;
  private strafeDir = 1;
  private buyAt = 0;
  private bought = false;
  private avoid: NavId[] = [];
  private scanPh = Math.random() * 6;
  private hurtBy: string | null = null;

  constructor(
    readonly sid: string,
    private match: Match,
  ) {}

  private get me(): PlayerState {
    return this.match.player(this.sid)!;
  }
  private rnd() {
    return this.match.rng();
  }

  onRoundStart() {
    this.path = [];
    this.pathGoal = '';
    this.target = null;
    this.bought = false;
    this.buyAt = 0.5 + this.rnd() * 2;
    this.yaw = this.me.yaw;
    this.pitch = 0;
    this.hurtBy = null;
    // 攻撃ルート:通路側か中央か
    this.avoid = this.rnd() < 0.5 ? ['ma', 'mb'] : ['a1', 'b1'];
  }

  onHurt(by: string) {
    this.hurtBy = by;
  }

  think(dt: number): PlayerCommand {
    const c = emptyCommand();
    const phase = this.match.round.phase;
    if (phase === 'buy') {
      if (!this.bought && ROUND_ELAPSED(this.match) >= this.buyAt) {
        this.bought = true;
        this.buy();
      }
      return this.finish(c, dt);
    }
    if (phase !== 'combat' && phase !== 'end') return this.finish(c, dt);

    const enemy = this.findTarget(dt);
    if (enemy) {
      this.engage(enemy, c, dt);
      return this.finish(c, dt, true);
    }
    this.lastFire = false;
    this.navigate(c, dt);
    return this.finish(c, dt);
  }

  /** 視点をなめらかに回して入力に入れる */
  private finish(c: PlayerCommand, _dt: number, aiming = false): PlayerCommand {
    c.yaw = wrap(this.yaw);
    c.pitch = Math.max(-1.4, Math.min(1.4, this.pitch));
    if (!aiming) c.fire = false;
    return c;
  }

  private turnTo(yaw: number, pitch: number, dt: number) {
    const dy = wrap(yaw - this.yaw);
    const step = TURN_SPEED * dt;
    this.yaw += Math.max(-step, Math.min(step, dy));
    this.pitch += Math.max(-step, Math.min(step, pitch - this.pitch));
  }

  /* ---------------- 購入 ---------------- */

  private buy() {
    const p = this.me;
    const tryBuy = (item: ShopItem) => this.match.buy(this.sid, item);
    if (p.w1 < 0) {
      if (p.money >= 4700 + 1000 && this.rnd() < 0.2) tryBuy('sniper');
      else if (p.money >= 2900) tryBuy('rifle');
      else if (p.money >= 1600) tryBuy('smg');
      else if (p.money >= 1100 && this.rnd() < 0.4) tryBuy('shotgun');
    }
    if (p.armor < 50 && p.money >= 1000) tryBuy('fullArmor');
    else if (p.armor < 25 && p.money >= 400) tryBuy('lightArmor');
    if (p.w1 < 0 && weaponAt(p.w2) === 'classic' && p.money >= 400) tryBuy('sheriff');
  }

  /* ---------------- 敵を見つけて撃つ ---------------- */

  private canSee(t: PlayerState): boolean {
    // フラッシュで見えない間は誰も見えない
    if (this.me.blind > 0.3) return false;
    const e = this.match.eyeOf(this.me);
    const tx = t.x - e.x;
    const ty = t.y + 1.0 - 0.25 * t.cr - e.y;
    const tz = t.z - e.z;
    const dist = Math.hypot(tx, ty, tz);
    if (dist > SIGHT) return false;
    const d = { x: tx / dist, y: ty / dist, z: tz / dist };
    const hit = raycastBoxes(e, d, BULLET_BOXES, dist);
    if (hit && hit.t < dist - 0.2) return false;
    // スモークの向こうは見えない
    const at = { x: t.x, y: t.y + 1.0, z: t.z };
    return !this.match.smokes().some((c) => segmentThroughSmoke(e, at, c));
  }

  private findTarget(dt: number): PlayerState | null {
    const me = this.me;
    if (this.target) {
      const t = this.match.player(this.target);
      if (t && t.alive && this.canSee(t)) {
        this.lostT = 0;
        return t;
      }
      this.lostT += dt;
      if (!t || !t.alive || this.lostT > 1) this.target = null;
      return null;
    }
    let best: [string, PlayerState] | null = null;
    let bd = Infinity;
    for (const [id, o] of this.match.entries()) {
      if (!o.alive || o.team === me.team) continue;
      const dist = Math.hypot(o.x - me.x, o.z - me.z);
      const look = Math.abs(wrap(Math.atan2(-(o.x - me.x), -(o.z - me.z)) - this.yaw));
      // 視野の外の敵は、撃たれたときだけ気づく
      if (look > FOV / 2 && this.hurtBy !== id) continue;
      if (dist < bd && this.canSee(o)) {
        bd = dist;
        best = [id, o];
      }
    }
    if (!best) return null;
    this.target = best[0];
    this.hurtBy = null;
    this.lostT = 0;
    this.reactT = 0.35 + this.rnd() * 0.3;
    this.errYaw = (this.rnd() - 0.5) * 0.24;
    this.errPitch = (this.rnd() - 0.5) * 0.12;
    this.burstT = 0;
    return best[1];
  }

  private engage(t: PlayerState, c: PlayerCommand, dt: number) {
    const e = this.match.eyeOf(this.me);
    const tx = t.x - e.x;
    const ty = t.y + 1.0 - 0.25 * t.cr - e.y;
    const tz = t.z - e.z;
    const dist = Math.hypot(tx, tz);
    // 照準のずれは時間とともに小さくなる
    const k = Math.exp(-dt * 3.5);
    this.errYaw *= k;
    this.errPitch *= k;
    const yaw = Math.atan2(-tx, -tz) + this.errYaw + (this.rnd() - 0.5) * 0.01;
    const pitch = Math.atan2(ty, dist) + this.errPitch;
    this.turnTo(yaw, pitch, dt);
    this.reactT -= dt;
    const w = heldWeapon(this.me);
    if (!w) return;
    if (ammoOf(this.me) === 0) {
      c.reload = true;
      return;
    }
    const tol = Math.atan2(0.3, Math.max(1, dist)) * (w.scope ? 0.6 : 1);
    const onTarget = Math.abs(wrap(yaw - this.yaw)) < tol && Math.abs(pitch - this.pitch) < tol;
    let fire = false;
    if (this.reactT <= 0 && onTarget) {
      if (w.auto) {
        // 指切り:0.3秒撃って0.25秒止める
        this.burstT = (this.burstT + dt) % 0.55;
        fire = this.burstT < 0.3;
      } else fire = !this.lastFire;
    }
    // 引き金を離さないと次が撃てない武器のため、交互に押す
    this.lastFire = fire;
    c.fire = fire;
    // 遠い相手にスナイパー以外はしゃがんで撃つ
    c.crouch = dist > 18 && !w.scope;
  }

  /* ---------------- 移動 ---------------- */

  /** どこへ向かうか(座標)。null ならその場で見張る */
  private goal(c: PlayerCommand): { x: number; z: number; node?: NavId; near?: number } | null {
    const m = this.match;
    const me = this.me;
    const d = m.device;
    const site = m.botSite;
    const siteNode: NavId = site === 'A' ? 'siteA' : 'siteB';
    if (me.team === 'attack') {
      if (d.status === 'planted') return { x: d.x, z: d.z, near: 4 };
      if (me.hasDevice) {
        const n = NAV_NODES[siteNode];
        if (Math.hypot(me.x - n.x, me.z - n.z) < 0.8 && m.siteAt(me.x, me.z)) {
          c.use = true;
          return null;
        }
        return { ...n, node: siteNode };
      }
      if (d.status === 'dropped' && this.closestTo(d.x, d.z, 'attack')) return { x: d.x, z: d.z };
      return { ...NAV_NODES[siteNode], node: siteNode, near: 3.5 };
    }
    if (d.status === 'planted') {
      if (this.closestTo(d.x, d.z, 'defense')) {
        if (Math.hypot(me.x - d.x, me.z - d.z) <= DEVICE.defuseRange * 0.8) {
          c.use = true;
          return null;
        }
        return { x: d.x, z: d.z };
      }
      return { x: d.x, z: d.z, near: 5 };
    }
    const holds: NavId[] = m.teamSize === 2 ? ['siteA', 'siteB'] : ['siteA', 'dMid', 'siteB'];
    const node = holds[this.indexInTeam() % holds.length]!;
    return { ...NAV_NODES[node], node, near: 2 };
  }

  private indexInTeam(): number {
    let i = 0;
    for (const [id, o] of this.match.entries()) {
      if (id === this.sid) return i;
      if (o.team === this.me.team) i++;
    }
    return i;
  }

  private closestTo(x: number, z: number, team: string): boolean {
    let best: string | null = null;
    let bd = Infinity;
    for (const [id, o] of this.match.entries()) {
      if (!o.alive || o.team !== team) continue;
      const d = Math.hypot(o.x - x, o.z - z);
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    return best === this.sid;
  }

  private navigate(c: PlayerCommand, dt: number) {
    const me = this.me;
    const g = this.goal(c);
    if (!g) {
      this.scan(dt);
      return;
    }
    const near = g.near ?? 0.5;
    if (Math.hypot(me.x - g.x, me.z - g.z) <= near) {
      this.scan(dt);
      return;
    }
    // 経路:近い通過点 → 目的の通過点 → 目的の座標
    const goalNode = g.node ?? nearestNode(g.x, g.z);
    const key = `${goalNode}`;
    if (this.pathGoal !== key || this.path.length === 0) {
      this.pathGoal = key;
      this.path = findPath(nearestNode(me.x, me.z), goalNode, me.team === 'attack' ? this.avoid : []) ?? [];
    }
    let tx = g.x;
    let tz = g.z;
    while (this.path.length) {
      const n = NAV_NODES[this.path[0]!];
      if (Math.hypot(me.x - n.x, me.z - n.z) < 0.7) this.path.shift();
      else {
        tx = n.x;
        tz = n.z;
        break;
      }
    }
    this.turnTo(Math.atan2(-(tx - me.x), -(tz - me.z)), 0, dt);
    c.forward = 1;
    // 引っかかったら横に動いて跳ぶ
    this.stuckT += dt;
    if (this.stuckT > 1) {
      if (Math.hypot(me.x - this.stuckFrom.x, me.z - this.stuckFrom.z) < 0.4) {
        this.unstuckT = 0.6;
        this.strafeDir = this.rnd() < 0.5 ? -1 : 1;
        this.path = [];
      }
      this.stuckT = 0;
      this.stuckFrom = { x: me.x, z: me.z };
    }
    if (this.unstuckT > 0) {
      this.unstuckT -= dt;
      c.strafe = this.strafeDir;
      c.jump = true;
    }
  }

  /** その場で見張る:敵の来る方へ向いて少し見回す */
  private scan(dt: number) {
    const me = this.me;
    this.scanPh += dt * 0.6;
    // 攻撃側は北(-z、yaw=0)、防衛側は南(+z、yaw=π)から敵が来る
    const toward = me.team === 'attack' ? 0 : Math.PI;
    this.turnTo(toward + Math.sin(this.scanPh) * 0.7, 0, dt);
  }
}

const ROUND_ELAPSED = (m: Match) => ROUND_TIME.buy - m.round.timeLeft;
