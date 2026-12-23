import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@nova/shared';
import { Match } from '../src/game/Match.ts';
import { MatchState } from '../src/rooms/MatchState.ts';

function lobby(n: number) {
  const sizes: number[] = [];
  const m = new Match(new MatchState(), { rng: mulberry32(1), lobby: true }, { size: (s) => sizes.push(s) });
  for (let i = 0; i < n; i++) m.addHuman(`p${i}`, `P${i}`);
  return { m, sizes };
}

describe('待合室', () => {
  it('名前を変えられる。空・長すぎ・文字でない値は受け付けない', () => {
    const { m } = lobby(1);
    expect(m.rename('p0', '  すずき  ')).toBe(true);
    expect(m.player('p0')!.name).toBe('すずき');
    expect(m.rename('p0', '   ')).toBe(false);
    expect(m.rename('p0', { a: 1 })).toBe(false);
    m.rename('p0', 'あ'.repeat(30));
    expect(m.player('p0')!.name).toHaveLength(16);
    m.startFromLobby('p0');
    expect(m.rename('p0', 'x')).toBe(false);
  });
  it('2対2と3対3を、部屋を作った人だけが切り替えられる', () => {
    const { m, sizes } = lobby(2);
    expect(m.chooseSize('p1', 2)).toBe(false);
    expect(m.chooseSize('p0', 4)).toBe(false);
    expect(m.chooseSize('p0', 2)).toBe(true);
    expect(m.round.teamSize).toBe(2);
    expect(sizes).toEqual([2]);
    m.startFromLobby('p0');
    expect(m.state.players.size).toBe(4);
    expect(m.chooseSize('p0', 3)).toBe(false);
  });
  it('人が入りきらないときは2対2にできず、片方に3人いるときは1人移る', () => {
    expect(lobby(5).m.chooseSize('p0', 2)).toBe(false);
    const { m } = lobby(3);
    for (const p of ['p0', 'p1', 'p2']) m.chooseTeam(p, 0);
    expect(m.chooseSize('p0', 2)).toBe(true);
    expect(['p0', 'p1', 'p2'].map((p) => m.player(p)!.group)).toEqual([0, 0, 1]);
  });
});
