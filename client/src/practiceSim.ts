/**
 * 練習場の計算(画面には触らない):的・装置・案内。
 * サーバーにつながっていないときだけ使う。ダメージや設置の数値は対戦と同じ shared の値。
 */
import { PLAYER, ROUND_TIME, applyDamage, siteAt } from '@nova/shared';

/** 倒された的が戻るまでの秒数 */
export const TARGET_RESPAWN = 2;

interface TargetSpot {
  x: number;
  z: number;
  /** 左右に動く的:中心からの幅(m)と、1往復の秒数 */
  move?: { width: number; period: number };
}
/** 攻撃側の出現位置(0, 26)から北を向くと、すべて見える場所。止まる的3つ、動く的2つ */
export const TARGET_SPOTS: readonly TargetSpot[] = [
  { x: -4.8, z: 18 },
  { x: 4.8, z: 18.5 },
  { x: 4.6, z: 10.5 },
  { x: -2.6, z: 15.2, move: { width: 1.7, period: 5 } },
  { x: 3, z: 13, move: { width: 1.4, period: 3.5 } },
];

/** 的。表示(others.ts の RemoteState)と、当たり判定の両方に使う */
export interface Target {
  id: string;
  name: string;
  team: string;
  alive: boolean;
  w1: number;
  w2: number;
  cur: number;
  x: number;
  y: number;
  z: number;
  cr: number;
  yaw: number;
  pitch: number;
  hp: number;
  /** 戻るまでの残り秒数 */
  downT: number;
  spot: TargetSpot;
}

export const createTargets = (): Target[] =>
  TARGET_SPOTS.map((spot, i) => ({
    id: `target${i + 1}`,
    name: '的',
    team: 'defense',
    alive: true,
    w1: -1,
    w2: -1,
    cur: 1,
    x: spot.x,
    y: 0,
    z: spot.z,
    cr: 0,
    // 出現位置(南)のほうを向く
    yaw: Math.PI,
    pitch: 0,
    hp: PLAYER.maxHp,
    downT: 0,
    spot,
  }));

export function tickTargets(targets: Target[], dt: number, time: number) {
  for (const t of targets) {
    const m = t.spot.move;
    if (m) t.x = t.spot.x + Math.sin((time / m.period) * Math.PI * 2) * m.width;
    if (t.alive) continue;
    t.downT -= dt;
    if (t.downT > 0) continue;
    t.alive = true;
    t.hp = PLAYER.maxHp;
  }
}

/** ダメージを与える。倒したら true */
export function hitTarget(t: Target, dmg: number): boolean {
  if (!t.alive) return false;
  t.hp = applyDamage(t.hp, 0, dmg).hp;
  if (t.hp > 0) return false;
  t.alive = false;
  t.downT = TARGET_RESPAWN;
  return true;
}

/** 練習場の装置:何度でも置ける。置くと対戦と同じ秒数で爆発し、少したつとまた持っている */
export interface PracticeDevice {
  /** 設置を続けている秒数 */
  act: number;
  planted: { x: number; y: number; z: number; site: string; status: string; timeLeft: number } | null;
  /** 爆発してから戻るまでの残り秒数 */
  resetT: number;
}
export const createDevice = (): PracticeDevice => ({ act: 0, planted: null, resetT: 0 });

/** 1刻み。今の刻みで設置できたら true */
export function tickDevice(
  d: PracticeDevice,
  p: { x: number; y: number; z: number; ground: boolean },
  use: boolean,
  dt: number,
): boolean {
  if (d.planted) {
    d.act = 0;
    if (d.planted.status === 'planted') {
      d.planted.timeLeft = Math.max(0, d.planted.timeLeft - dt);
      if (d.planted.timeLeft <= 0) {
        d.planted.status = 'exploded';
        d.resetT = 3;
      }
    } else if ((d.resetT -= dt) <= 0) d.planted = null;
    return false;
  }
  const site = siteAt(p.x, p.z);
  if (!use || !site || !p.ground) {
    d.act = 0;
    return false;
  }
  d.act += dt;
  if (d.act < ROUND_TIME.plant) return false;
  d.act = 0;
  d.planted = { x: p.x, y: p.y, z: p.z, site, status: 'planted', timeLeft: ROUND_TIME.detonate };
  return true;
}

/* ---------- 案内 ---------- */
export type GuideId = 'move' | 'shoot' | 'buy' | 'plant';
/** 1度に1文だけ出す。[ ] で囲んだところはキー */
export const GUIDE: readonly { id: GuideId; text: string }[] = [
  { id: 'move', text: '[W A S D] で動く' },
  { id: 'shoot', text: '[左クリック] で的を倒す' },
  { id: 'buy', text: '[B] で武器を買う' },
  { id: 'plant', text: 'A か B へ行き、[F] を長押しして装置を置く' },
];
/** 「移動」ができたとみなす距離(m) */
export const GUIDE_MOVE = 2;

export class Guide {
  private did = new Set<GuideId>();
  constructor(public finished: boolean) {}
  /** できたことを記録する。先にできていた項目は出さない */
  done(id: GuideId) {
    this.did.add(id);
    if (GUIDE.every((g) => this.did.has(g.id))) this.finished = true;
  }
  skip() {
    this.finished = true;
  }
  /** 今出す文(なければ null) */
  get text(): string | null {
    return this.finished ? null : (GUIDE.find((g) => !this.did.has(g.id))?.text ?? null);
  }
}
