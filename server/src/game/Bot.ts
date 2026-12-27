/**
 * Bot:足りない人数を埋める簡単な相手。人と同じ PlayerCommand を毎刻み作り、サーバーの判定をそのまま使う。
 * - 攻撃側:決めた設置場所へ通路を通って向かい、装置を持った Bot が設置する。設置後は守りの来る方向を分担して見張る
 * - 防衛側:ラウンドごとに選んだ守り方で持ち場につき、設置されたらそろって取り返す
 * - だれがどこへ行くかは BotTeam.ts が決める
 * - 見えた敵には、反応の遅れと照準のずれをつけて撃つ。強さの数値は shared/config/bots.ts(3段階)
 */
import {
  BOT_LEVELS,
  BULLET_BOXES,
  DEVICE,
  HITBOX,
  NAV_NODES,
  ROUND_TIME,
  ammoOf,
  emptyCommand,
  findPath,
  heldWeapon,
  nearestNode,
  raycastBoxes,
  segmentThroughSmoke,
  siteAt,
  weaponAt,
  type NavId,
  type NavNode,
  type PlayerCommand,
  type ShopItem,
  type Vec3,
} from '@nova/shared';
import type { PlayerState } from '../rooms/MatchState.ts';
import type { Post } from './BotTeam.ts';
import type { Match } from './Match.ts';

const RAD = Math.PI / 180;
/** 横に動いてから止まるまでの時間。撃つ少し前に止まる */
const STOP_TIME = 0.15;

/** 狙う所:足元からの高さと、しゃがんだときに下がる量、照準が合ったとみなす幅(m) */
interface AimPart {
  y: number;
  drop: number;
  tol: number;
}
const CHEST: AimPart = { y: 1.0, drop: 0.25, tol: 0.3 };
const HEAD: AimPart = { y: HITBOX.head.y, drop: 0.5, tol: HITBOX.head.radius };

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
  private sideT = 0;
  private buyAt = 0;
  private bought = false;
  private avoid: NavId[] = [];
  private scanPh = 0;
  /** 見張りで順に見る方向と、次へ移るまでの秒数 */
  private lookAt = 0;
  private lookT = 0;
  /** 分担した方向を見ずに、北を見ている */
  private careless = false;
  /** 見張る方向(null なら、敵の来る側) */
  private looks: readonly NavNode[] | null = null;
  private hurtBy: string | null = null;

  /** standIn:切断した人の代わり。本人の所持金は使わない(買い物をしない) */
  constructor(
    readonly sid: string,
    private match: Match,
    private standIn = false,
  ) {
    this.scanPh = this.rnd() * 6;
    if (!standIn) return;
    // 本人が向いていた方向から引き継ぐ
    this.yaw = this.me.yaw;
    this.pitch = this.me.pitch;
    this.bought = true;
  }

  private get me(): PlayerState {
    return this.match.player(this.sid)!;
  }
  /** 今の部屋の強さの数値 */
  private get lv() {
    return BOT_LEVELS[this.match.state.botLevel];
  }
  private rnd() {
    return this.match.rng();
  }

  onRoundStart() {
    this.path = [];
    this.pathGoal = '';
    this.target = null;
    this.bought = this.standIn;
    this.buyAt = 0.5 + this.rnd() * 2;
    this.yaw = this.me.yaw;
    this.pitch = 0;
    this.hurtBy = null;
    this.looks = null;
    this.lookAt = 0;
    this.lookT = 0;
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
    const step = this.lv.turnSpeed * RAD * dt;
    this.yaw += Math.max(-step, Math.min(step, dy));
    this.pitch += Math.max(-step, Math.min(step, pitch - this.pitch));
  }

  /* ---------------- 購入 ---------------- */

  private buy() {
    const p = this.me;
    const lv = this.lv;
    const tryBuy = (item: ShopItem) => this.match.buy(this.sid, item);
    if (p.w1 < 0) {
      if (p.money >= 4700 + 1000 && this.rnd() < lv.sniperChance) tryBuy('sniper');
      else if (p.money >= lv.rifleMoney) tryBuy('rifle');
      else if (p.money >= lv.smgMoney) tryBuy('smg');
      else if (p.money >= 1100 && this.rnd() < lv.shotgunChance) tryBuy('shotgun');
    }
    if (p.armor < 50 && p.money >= lv.fullArmorMoney) tryBuy('fullArmor');
    else if (p.armor < 25 && p.money >= 400) tryBuy('lightArmor');
    if (p.w1 < 0 && weaponAt(p.w2) === 'classic' && p.money >= lv.sheriffMoney) tryBuy('sheriff');
  }

  /* ---------------- 敵を見つけて撃つ ---------------- */

  private canSee(t: PlayerState): boolean {
    return this.seenPart(t) !== null;
  }

  /** 見えている所(胸を優先し、隠れていれば頭)。どちらも見えなければ null。cr は自分のしゃがみ具合 */
  private seenPart(t: PlayerState, cr = this.me.cr): AimPart | null {
    // フラッシュで見えない間は誰も見えない
    if (this.me.blind > 0.3) return null;
    const e = this.match.eyeOf(this.me, cr);
    return [CHEST, HEAD].find((part) => this.lineClear(e, t, part)) ?? null;
  }

  private lineClear(e: Vec3, t: PlayerState, part: AimPart): boolean {
    const at = { x: t.x, y: t.y + part.y - part.drop * t.cr, z: t.z };
    const tx = at.x - e.x;
    const ty = at.y - e.y;
    const tz = at.z - e.z;
    const dist = Math.hypot(tx, ty, tz);
    if (dist > this.lv.sight) return false;
    const d = { x: tx / dist, y: ty / dist, z: tz / dist };
    const hit = raycastBoxes(e, d, BULLET_BOXES, dist);
    if (hit && hit.t < dist - 0.2) return false;
    // スモークの向こうは見えない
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
      // 少しの間は覚えておき、また見えたらすぐ撃てる。その間も、ほかの敵は探す
      if (!t || !t.alive || this.lostT > 1) this.target = null;
    }
    let best: [string, PlayerState] | null = null;
    let bd = Infinity;
    for (const [id, o] of this.match.entries()) {
      if (!o.alive || o.team === me.team) continue;
      const dist = Math.hypot(o.x - me.x, o.z - me.z);
      const look = Math.abs(wrap(Math.atan2(-(o.x - me.x), -(o.z - me.z)) - this.yaw));
      // 視野の外の敵は、撃たれたときだけ気づく
      if (look > (this.lv.fov * RAD) / 2 && this.hurtBy !== id) continue;
      if (dist < bd && this.canSee(o)) {
        bd = dist;
        best = [id, o];
      }
    }
    if (!best) return null;
    this.target = best[0];
    this.match.botTeam.onSeen(me, best[1]);
    this.hurtBy = null;
    this.lostT = 0;
    this.reactT = this.lv.reactMin + this.rnd() * this.lv.reactRange;
    this.errYaw = (this.rnd() - 0.5) * 2 * this.lv.errYaw * RAD;
    this.errPitch = (this.rnd() - 0.5) * 2 * this.lv.errPitch * RAD;
    this.burstT = 0;
    return best[1];
  }

  private engage(t: PlayerState, c: PlayerCommand, dt: number) {
    const lv = this.lv;
    const e = this.match.eyeOf(this.me);
    const tx = t.x - e.x;
    const part = this.seenPart(t) ?? CHEST;
    const ty = t.y + part.y - part.drop * t.cr - e.y;
    const tz = t.z - e.z;
    const dist = Math.hypot(tx, tz);
    // 照準のずれは時間とともに小さくなる
    const k = Math.exp(-dt * lv.errDecay);
    this.errYaw *= k;
    this.errPitch *= k;
    // 反動で上がったぶんを戻す(強い段階だけ)
    const back = lv.recoilControl;
    const yaw =
      Math.atan2(-tx, -tz) + this.errYaw + (this.rnd() - 0.5) * 2 * lv.jitter * RAD - back * this.me.recY;
    const pitch = Math.atan2(ty, dist) + this.errPitch - back * this.me.recP;
    this.turnTo(yaw, pitch, dt);
    this.reactT -= dt;
    const w = heldWeapon(this.me);
    if (!w) return;
    if (ammoOf(this.me) === 0) {
      c.reload = true;
      return;
    }
    const tol = Math.atan2(part.tol, Math.max(1, dist)) * (w.scope ? 0.6 : 1);
    const onTarget = Math.abs(wrap(yaw - this.yaw)) < tol && Math.abs(pitch - this.pitch) < tol;
    let fire = false;
    if (this.reactT <= 0 && onTarget) {
      if (w.auto) {
        // 指切り:少し撃って少し止める
        this.burstT = (this.burstT + dt) % Math.max(0.01, lv.burstOn + lv.burstOff);
        fire = this.burstT < lv.burstOn;
      } else fire = !this.lastFire;
    }
    // 引き金を離さないと次が撃てない武器のため、交互に押す
    this.lastFire = fire;
    c.fire = fire;
    // 遠い相手にスナイパー以外はしゃがんで撃つ(しゃがむと物陰で見えなくなるなら、立ったまま)
    c.crouch = dist > 18 && !w.scope && this.seenPart(t, 1) !== null;
    this.sidestep(c, dt, w.auto);
  }

  /** 撃ち合いの横の動き:撃ちながら歩く(やさしい)/ 撃っていない間だけ動く(つよい)/ 動かない(ふつう) */
  private sidestep(c: PlayerCommand, dt: number, auto: boolean) {
    const lv = this.lv;
    if (!lv.moveWhileFiring && !lv.dodge) return;
    this.sideT -= dt;
    if (this.sideT <= 0) {
      this.sideT = 0.4 + this.rnd() * 0.5;
      this.strafeDir = this.rnd() < 0.5 ? -1 : 1;
    }
    // 次に撃つまでの時間:反応待ち・指切りの休み・単発武器の待ち時間のうち長いもの
    const rest = auto && this.burstT >= lv.burstOn ? lv.burstOn + lv.burstOff - this.burstT : 0;
    const wait = Math.max(this.reactT, rest, this.me.fireCd);
    if (lv.moveWhileFiring || wait > STOP_TIME) {
      c.strafe = this.strafeDir;
      c.crouch = false;
      c.walk = !!lv.moveWhileFiring;
    }
  }

  /* ---------------- 移動 ---------------- */

  /** どこへ向かうか(座標)。null ならその場で見張る */
  private goal(c: PlayerCommand): { x: number; z: number; node?: NavId; near?: number } | null {
    const m = this.match;
    const me = this.me;
    const team = m.botTeam;
    const d = m.device;
    const go = (p: Post, near: number) => {
      this.looks = p.looks;
      return { x: p.at.x, z: p.at.z, near };
    };
    this.looks = null;
    if (me.team === 'attack') {
      if (d.status === 'planted') {
        const w = team.watchPost(this.sid);
        return w ? go(w, 0.8) : { x: d.x, z: d.z, near: 4 };
      }
      const siteNode: NavId = m.botSite === 'A' ? 'siteA' : 'siteB';
      if (me.hasDevice) {
        const n = NAV_NODES[siteNode];
        if (Math.hypot(me.x - n.x, me.z - n.z) < 0.8 && siteAt(me.x, me.z)) {
          c.use = true;
          return null;
        }
        return { ...n, node: siteNode };
      }
      if (d.status === 'dropped' && team.isPicker(this.sid)) return { x: d.x, z: d.z };
      return { ...NAV_NODES[siteNode], node: siteNode, near: 3.5 };
    }
    if (d.status === 'planted') {
      const wait = team.waitPost(this.sid, me);
      if (wait) return go(wait, 1);
      if (team.isDefuser(this.sid)) {
        if (Math.hypot(me.x - d.x, me.z - d.z) <= DEVICE.defuseRange * 0.8) {
          c.use = true;
          return null;
        }
        return { x: d.x, z: d.z };
      }
      this.looks = team.threats();
      return { x: d.x, z: d.z, near: 5 };
    }
    return go(team.holdPost(this.sid), 1);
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
    const avoid = me.team === 'attack' ? this.avoid : this.match.botTeam.avoidFor(this.sid);
    const key = `${goalNode} ${g.x.toFixed(1)} ${g.z.toFixed(1)} ${avoid.join()}`;
    // 通過点を回り終えたら、目的の座標へまっすぐ歩く(ここで引き直すと、最後の通過点との間を往復する)
    if (this.pathGoal !== key) {
      this.pathGoal = key;
      this.path = findPath(nearestNode(me.x, me.z), goalNode, avoid) ?? [];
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
    const heading = Math.atan2(-(tx - me.x), -(tz - me.z));
    this.turnTo(heading, 0, dt);
    // 向きが大きくずれている間は進まない(進みながら曲がると、通過点のまわりを回り続けることがある)
    c.forward = Math.abs(wrap(heading - this.yaw)) < 0.6 ? 1 : 0;
    // 引っかかったら横に動いて跳ぶ
    this.stuckT += dt;
    if (this.stuckT > 1) {
      if (Math.hypot(me.x - this.stuckFrom.x, me.z - this.stuckFrom.z) < 0.4) {
        this.unstuckT = 0.6;
        this.strafeDir = this.rnd() < 0.5 ? -1 : 1;
        this.pathGoal = '';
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

  /** その場で見張る:決められた方向を順に向き、少し見回す */
  private scan(dt: number) {
    const me = this.me;
    this.scanPh += dt * 0.6;
    this.lookT -= dt;
    if (this.lookT <= 0) {
      this.lookT = 1.4 + this.rnd() * 1.2;
      this.lookAt++;
      this.careless = me.team === 'attack' && this.rnd() >= this.lv.watch;
    }
    // 攻撃側は北(-z、yaw=0)、防衛側は南(+z、yaw=π)から敵が来る
    let toward = me.team === 'attack' ? 0 : Math.PI;
    let swing = 0.7;
    // 味方が敵を見つけた所、足音のしたほう、決められた方向の順に優先する
    const team = this.match.botTeam;
    const looks = this.looks ?? [];
    const at = this.careless
      ? null
      : (team.alertFor(me.team) ?? team.noisyLook(me, looks) ?? looks[this.lookAt % looks.length] ?? null);
    if (at && Math.hypot(at.x - me.x, at.z - me.z) > 0.5) {
      toward = Math.atan2(-(at.x - me.x), -(at.z - me.z));
      swing = 0.4;
    }
    this.turnTo(toward + Math.sin(this.scanPh) * swing, 0, dt);
  }
}

const ROUND_ELAPSED = (m: Match) => ROUND_TIME.buy - m.round.timeLeft;
