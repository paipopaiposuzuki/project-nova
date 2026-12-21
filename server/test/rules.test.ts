import { describe, expect, it } from 'vitest';
import {
  MOVE_DT,
  NAV_NODES,
  ROUND_TIME,
  emptyCommand,
  mulberry32,
  weaponAt,
  type PlayerCommand,
} from '@nova/shared';
import { Match } from '../src/game/Match.ts';
import { MatchState } from '../src/rooms/MatchState.ts';

/** Bot なしで、人2人(攻撃 a・防衛 b)の試合を作る */
function setup() {
  const state = new MatchState();
  const m = new Match(state, { teamSize: 3, rng: mulberry32(1) });
  m.botsDisabled = true;
  const a = m.addHuman('a', 'A');
  const b = m.addHuman('b', 'B');
  m.startMatch();
  const step = (sid: string, c: Partial<PlayerCommand> = {}, n = 1) => {
    for (let i = 0; i < n; i++) {
      m.applyInput(sid, { ...emptyCommand(), ...c }, MOVE_DT);
      m.tick(MOVE_DT);
    }
  };
  const toCombat = () => {
    state.round.timeLeft = 0;
    m.tick(MOVE_DT);
  };
  return { state, m, a, b, step, toCombat };
}

describe('購入', () => {
  it('購入フェーズに出現位置のまわりで買える。お金が減り、持ち替える', () => {
    const { m, a } = setup();
    expect(a.team).toBe('attack');
    expect(a.money).toBe(800);
    expect(m.buy('a', 'rifle')).toBe(false); // お金が足りない
    expect(m.buy('a', 'sheriff')).toBe(true);
    expect(a.money).toBe(400);
    expect(weaponAt(a.w2)).toBe('sheriff');
    expect(m.buy('a', 'lightArmor')).toBe(true);
    expect(a.armor).toBe(25);
    expect(a.money).toBe(0);
  });
  it('買い替えると前の武器は足元に落ちる(味方に渡せる)', () => {
    const { state, m, a } = setup();
    a.money = 9000;
    m.buy('a', 'rifle');
    m.buy('a', 'rifle');
    expect(state.drops.size).toBe(1);
  });
  it('戦闘中や出現位置から離れると買えない', () => {
    const { m, a, toCombat } = setup();
    a.money = 5000;
    a.z = 0;
    expect(m.buy('a', 'rifle')).toBe(false);
    a.z = 26;
    toCombat();
    expect(m.buy('a', 'rifle')).toBe(false);
  });
  it('購入フェーズ中は出現位置のまわりから出られず、撃てない', () => {
    const { a, step } = setup();
    step('a', { forward: 1, fire: true }, 120);
    expect(a.z).toBeGreaterThanOrEqual(21);
    expect(a.ammo2).toBe(12);
  });
});

describe('武器を落とす・拾う', () => {
  it('倒されると武器を落とし、近づくと拾える', () => {
    const { state, m, a, b, step, toCombat } = setup();
    a.money = 5000;
    m.buy('a', 'rifle');
    toCombat();
    // 防衛側 b を攻撃側 a の目の前に置いて撃つ
    Object.assign(a, { x: 0, z: 26 });
    Object.assign(b, { x: 0, z: 16 });
    step('a', { fire: true, yaw: 0, pitch: Math.atan2(0.725 - 1.62, 26 - 16) }, 90);
    expect(b.alive).toBe(false);
    // a はまだ生きているので b の武器(標準ピストル)が落ちている
    expect([...state.drops.values()].map((d) => weaponAt(d.w))).toContain('classic');
    void m;
  });
  it('G で捨て、E で拾い直せる', () => {
    const { state, a, step, toCombat } = setup();
    toCombat();
    step('a', { drop: true });
    expect(a.w2).toBe(-1);
    expect(state.drops.size).toBe(1);
    step('a', {}, 10); // 自分で捨てた武器はすぐには自動で拾わない
    expect(a.w2).toBe(-1);
    step('a', { pickup: true });
    expect(weaponAt(a.w2)).toBe('classic');
    expect(state.drops.size).toBe(0);
  });
});

describe('設置と解除、報酬', () => {
  it('装置を持った攻撃側が設置場所で F を4秒押すと設置され、攻撃側全員に+300', () => {
    const { state, a, step, toCombat } = setup();
    expect(a.hasDevice).toBe(true);
    toCombat();
    Object.assign(a, { x: NAV_NODES.siteA.x, z: NAV_NODES.siteA.z });
    const money = a.money;
    step('a', { use: true }, Math.ceil(ROUND_TIME.plant / MOVE_DT) - 5);
    expect(state.device.status).toBe('carried');
    step('a', { use: true }, 10);
    expect(state.device.status).toBe('planted');
    expect(state.device.site).toBe('A');
    expect(a.money).toBe(money + 300);
  });
  it('防衛側が近くで F を7秒押すと解除して勝ち。勝ちは+3000、負けは+1900', () => {
    const { state, a, b, step, toCombat } = setup();
    toCombat();
    Object.assign(a, { x: NAV_NODES.siteA.x, z: NAV_NODES.siteA.z });
    step('a', { use: true }, Math.ceil(ROUND_TIME.plant / MOVE_DT) + 2);
    Object.assign(b, { x: state.device.x + 1, z: state.device.z });
    const [ma, mb] = [a.money, b.money];
    step('b', { use: true }, Math.ceil(ROUND_TIME.defuse / MOVE_DT) + 2);
    expect(state.round.phase).toBe('end');
    expect(state.round.reason).toBe('defused');
    expect(b.money).toBe(mb + 3000);
    expect(a.money).toBe(ma + 1900);
  });
  it('設置しないまま時間切れなら防衛側の勝ち、次のラウンドへ進む', () => {
    const { state, m, toCombat } = setup();
    toCombat();
    for (let i = 0; i < (ROUND_TIME.combat + 0.1) / MOVE_DT; i++) m.tick(MOVE_DT);
    expect(state.round.reason).toBe('timeout');
    for (let i = 0; i < (ROUND_TIME.roundEnd + 0.1) / MOVE_DT; i++) m.tick(MOVE_DT);
    expect(state.round.num).toBe(2);
    expect(state.round.phase).toBe('buy');
  });
});
