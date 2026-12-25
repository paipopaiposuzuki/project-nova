/**
 * Bot どうしの試合を1つ、画面も通信もなしで最後まで回し、ラウンドごとの記録を返す。
 * 同じ種なら、いつも同じ結果になる。
 */
import {
  MOVE_DT,
  PLAYER,
  ROUND_TIME,
  WEAPONS,
  SHOP,
  equipWeapon,
  mulberry32,
  weaponAt,
  type BotLevel,
  type PlayerCommand,
  type RoundEndReason,
  type Side,
} from '@nova/shared';
import type { DefensePlan } from '../src/game/BotTeam.ts';
import { Match } from '../src/game/Match.ts';
import { MatchState, type PlayerState } from '../src/rooms/MatchState.ts';

export interface GameOptions {
  seed: number;
  level: BotLevel;
  /** 1チームの人数(2 か 3) */
  size?: number;
  /** 毎ラウンド、全員をライフルとフルアーマーにそろえる(経済の影響をなくして比べる) */
  equal?: boolean;
}

export interface RoundRecord {
  num: number;
  winner: Side;
  reason: RoundEndReason;
  /** 勝ったのがグループ0か1か */
  group: 0 | 1;
  /** 攻撃側の Bot が向かった設置場所 */
  site: 'A' | 'B';
  /** 守りの Bot の守り方と、2人で守った側 */
  plan: DefensePlan;
  stackSite: 'A' | 'B';
  /** 設置したとき:戦闘が始まってからの秒数と、生きていた人数 */
  plant?: { t: number; attack: number; defense: number };
  /** 戦闘が始まったときの装備の合計額 */
  gear: Record<Side, number>;
  /** 倒した時刻(戦闘が始まってから)と、倒された側 */
  kills: { t: number; victim: Side }[];
  /** 戦闘の長さ */
  length: number;
}

export interface GameRecord {
  seed: number;
  level: BotLevel;
  winner: 0 | 1;
  score: [number, number];
  rounds: RoundRecord[];
  /** Bot の動きの異常(合計の秒数):進もうとしているのに動けない / 狭い所を回り続ける */
  trouble: { stuck: number; circling: number; botTime: number };
}

const gearOf = (p: PlayerState) => {
  const price = (w: number) => {
    const id = weaponAt(w);
    return id ? WEAPONS[id].price : 0;
  };
  const armor =
    p.armor > SHOP.lightArmor.armor ? SHOP.fullArmor.price : p.armor > 0 ? SHOP.lightArmor.price : 0;
  return price(p.w1) + price(p.w2) + armor;
};

/** 同じ人の動きを1秒おきに見て、固まりと回り続けを数える */
class TroubleMeter {
  private last = new Map<string, { x: number; z: number; tries: number; ticks: number; run: number }>();
  private trail = new Map<string, { x: number; z: number; run: number }[]>();
  stuck = 0;
  circling = 0;
  botTime = 0;

  reset() {
    this.last.clear();
    this.trail.clear();
  }

  see(sid: string, p: PlayerState, cmd: PlayerCommand) {
    this.botTime += MOVE_DT;
    const s = this.last.get(sid) ?? { x: p.x, z: p.z, tries: 0, ticks: 0, run: 0 };
    this.last.set(sid, s);
    s.ticks++;
    if (cmd.forward) s.tries++;
    s.run += Math.hypot(p.vx, p.vz) * MOVE_DT;
    if (s.ticks < 60) return;
    if (s.tries > 50 && Math.hypot(p.x - s.x, p.z - s.z) < 0.4) this.stuck++;
    // 直近8秒で20m以上走ったのに、3m四方から出ていない
    const tr = [...(this.trail.get(sid) ?? []), { x: p.x, z: p.z, run: s.run }].slice(-8);
    this.trail.set(sid, tr);
    if (tr.length === 8 && tr.reduce((a, b) => a + b.run, 0) > 20) {
      const xs = tr.map((q) => q.x);
      const zs = tr.map((q) => q.z);
      if (Math.max(...xs) - Math.min(...xs) < 3 && Math.max(...zs) - Math.min(...zs) < 3) this.circling++;
    }
    this.last.set(sid, { x: p.x, z: p.z, tries: 0, ticks: 0, run: 0 });
  }
}

/** Bot はこの秒数までに買い終わるので、購入フェーズの残りは飛ばす */
const BUY_DONE = 3;

export function playGame(o: GameOptions): GameRecord {
  // Match の外の乱数も種で決める
  const original = Math.random;
  Math.random = mulberry32(o.seed ^ 0x5bd1e995);
  try {
    return run(o);
  } finally {
    Math.random = original;
  }
}

function run(o: GameOptions): GameRecord {
  const state = new MatchState();
  const rounds: RoundRecord[] = [];
  const trouble = new TroubleMeter();
  let kills: RoundRecord['kills'] = [];
  let gear: Record<Side, number> = { attack: 0, defense: 0 };
  let plant: RoundRecord['plant'];
  let t = 0;
  const m = new Match(
    state,
    { teamSize: o.size, rng: mulberry32(o.seed), botLevel: o.level },
    { kill: (k) => kills.push({ t, victim: state.players.get(k.victim)!.team }) },
  );
  // 得点表は通信のためのもの。省くと速い
  m['syncScores'] = () => {};
  const apply = m.applyInput.bind(m);
  m.applyInput = (sid, cmd, dt, seen) => {
    apply(sid, cmd, dt, seen);
    if (state.round.phase === 'combat') trouble.see(sid, state.players.get(sid)!, cmd);
  };
  m.startMatch();
  const r = state.round;
  const players = [...state.players.values()];
  for (let i = 0; r.phase !== 'matchEnd'; i++) {
    if (i > (60 * 60) / MOVE_DT) throw new Error(`種 ${o.seed} の試合が終わらない`);
    const phase = r.phase;
    if (phase === 'buy' && ROUND_TIME.buy - r.timeLeft > BUY_DONE) {
      if (o.equal)
        for (const p of players) {
          equipWeapon(p, 'rifle');
          p.armor = PLAYER.maxArmor;
        }
      r.timeLeft = 0;
      t = 0;
      kills = [];
      plant = undefined;
      trouble.reset();
      gear = { attack: 0, defense: 0 };
      for (const p of players) gear[p.team] += gearOf(p);
    }
    const wasPlanted = state.device.status === 'planted';
    m.tick(MOVE_DT);
    if (phase !== 'combat') continue;
    t += MOVE_DT;
    if (!wasPlanted && (state.device.status as string) === 'planted') {
      const alive = (s: Side) => players.filter((p) => p.alive && p.team === s).length;
      plant = { t, attack: alive('attack'), defense: alive('defense') };
    }
    const now = r.phase as string;
    if (now !== 'end' && now !== 'matchEnd') continue;
    const won = rounds.filter((x) => x.group === 0).length;
    rounds.push({
      num: r.num,
      winner: r.winner as Side,
      reason: r.reason as RoundEndReason,
      group: r.score0 > won ? 0 : 1,
      site: m.botSite,
      plan: m.botTeam.plan,
      stackSite: m.botTeam.stackSite,
      plant,
      gear,
      kills,
      length: t,
    });
  }
  return {
    seed: o.seed,
    level: o.level,
    winner: r.matchWinner as 0 | 1,
    score: [r.score0, r.score1],
    rounds,
    trouble: { stuck: trouble.stuck, circling: trouble.circling, botTime: trouble.botTime },
  };
}
