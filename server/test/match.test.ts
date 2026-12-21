import { describe, expect, it } from 'vitest';
import { MOVE_DT, mulberry32, type KillMsg } from '@nova/shared';
import { Match } from '../src/game/Match.ts';
import { MatchState } from '../src/rooms/MatchState.ts';

/** Bot だけで1試合を回す。終わったラウンドの記録を返す */
function playMatch(seed: number, teamSize = 3) {
  const state = new MatchState();
  const kills: KillMsg[] = [];
  const m = new Match(state, { teamSize, rng: mulberry32(seed) }, { kill: (k) => kills.push(k) });
  m.startMatch();
  const rounds: { num: number; winner: string; reason: string; site: string }[] = [];
  let lastPhase = '';
  const money: number[][] = [];
  for (let t = 0; t < (30 * 60) / MOVE_DT; t++) {
    m.tick(MOVE_DT);
    const r = state.round;
    if (r.phase !== lastPhase) {
      if (r.phase === 'end' || r.phase === 'matchEnd')
        rounds.push({ num: r.num, winner: r.winner, reason: r.reason, site: state.device.site });
      if (r.phase === 'buy') money.push([...state.players.values()].map((p) => p.money));
      lastPhase = r.phase;
    }
    if (r.phase === 'matchEnd') break;
  }
  return { state, rounds, kills, money, m };
}

describe('Bot だけの試合', () => {
  const { state, rounds, kills } = playMatch(7);
  it('最後まで進み、どちらかが5ラウンド取る', () => {
    const r = state.round;
    expect(r.phase).toBe('matchEnd');
    expect(Math.max(r.score0, r.score1)).toBe(5);
    expect(rounds.length).toBeGreaterThanOrEqual(5);
    expect(rounds.length).toBeLessThanOrEqual(9);
  });
  it('Bot は撃ち合って倒し合う', () => {
    expect(kills.length).toBeGreaterThan(rounds.length * 2);
  });
  it('時間切れ以外でも決着がつく(全滅・爆発・解除)', () => {
    console.log(
      rounds.map((r) => `R${r.num} ${r.winner} ${r.reason}${r.site ? ' ' + r.site : ''}`).join(' / '),
    );
    expect(rounds.filter((r) => r.reason !== 'timeout').length).toBeGreaterThan(rounds.length / 2);
  });
  it('5ラウンド目から攻守が入れ替わる', () => {
    const p = [...state.players.values()].find((x) => x.group === 0)!;
    expect(p.team).toBe(state.round.num >= 5 ? 'defense' : 'attack');
  });
});

describe('いろいろな種で試合が終わる(固まらない)', () => {
  it.each([1, 2, 3])('種 %i', (seed) => {
    const { state, rounds } = playMatch(seed);
    expect(state.round.phase).toBe('matchEnd');
    const planted = rounds.filter((r) => r.reason === 'detonated' || r.reason === 'defused').length;
    console.log(`seed ${seed}: ${rounds.map((r) => r.reason[0]).join('')} (設置後に決着 ${planted})`);
  });
  it('2対2でも終わる', () => {
    const { state } = playMatch(4, 2);
    expect(state.players.size).toBe(4);
    expect(state.round.phase).toBe('matchEnd');
  });
});
