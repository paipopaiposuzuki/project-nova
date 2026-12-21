import { describe, expect, it } from 'vitest';
import {
  MOVE_DT,
  WEAPONS,
  ammoOf,
  createMoveState,
  emptyCommand,
  heldWeapon,
  initWeapons,
  stepPlayer,
  sumDamage,
  tracePellet,
  type PlayerCommand,
  type PlayerSimState,
  type WeaponId,
} from '../src/index.ts';

function newPlayer(primary: WeaponId | null = 'rifle', secondary: WeaponId = 'classic'): PlayerSimState {
  const s = { ...createMoveState(0, 0, 26) } as PlayerSimState;
  initWeapons(s, primary, secondary);
  s.shots = 0;
  return s;
}
const run = (s: PlayerSimState, c: Partial<PlayerCommand>, steps: number, seed = 1) => {
  const shots = [];
  for (let i = 0; i < steps; i++) {
    const ev = stepPlayer(s, { ...emptyCommand(), ...c }, MOVE_DT, seed);
    if (ev.shot) shots.push(ev.shot);
  }
  return shots;
};

describe('stepPlayer: 射撃', () => {
  it('連射速度は刻みに丸めても武器の値どおり(ライフル 9.75発/秒、SMG 13発/秒)', () => {
    const s = newPlayer();
    const shots = run(s, { fire: true }, 60);
    expect(shots.length).toBe(10);
    expect(ammoOf(s)).toBe(25 - 10);
    const smg = newPlayer('smg');
    expect(run(smg, { fire: true }, 120).length).toBe(25);
    const r2 = newPlayer();
    r2.ammo1 = 999;
    expect(run(r2, { fire: true }, 600).length).toBe(98);
  });
  it('ピストルは単発:押し続けても1発、離して押し直すと次が出る', () => {
    const s = newPlayer(null);
    expect(heldWeapon(s)?.id).toBe('classic');
    expect(run(s, { fire: true }, 60).length).toBe(1);
    run(s, { fire: false }, 1);
    expect(run(s, { fire: true }, 1).length).toBe(1);
  });
  it('弾が切れて引き金を引くとリロードが始まり、終わると満タン', () => {
    const s = newPlayer();
    s.ammo1 = 0;
    run(s, { fire: true }, 1);
    expect(s.reloading).toBeGreaterThan(0);
    run(s, {}, Math.ceil(WEAPONS.rifle.reload / MOVE_DT) + 1);
    expect(s.ammo1).toBe(25);
    expect(s.reloading).toBe(0);
  });
  it('持ち替え中は撃てない', () => {
    const s = newPlayer();
    run(s, { slot: 2 }, 1);
    expect(s.cur).toBe(2);
    expect(run(s, { fire: true }, 20).length).toBe(0);
    run(s, { fire: false }, 1);
    expect(run(s, { fire: true }, 20).length).toBe(1);
  });
  it('Q(slot=3)で直前の武器に戻る', () => {
    const s = newPlayer();
    run(s, { slot: 2 }, 1);
    run(s, { slot: 3 }, 1);
    expect(s.cur).toBe(1);
  });
  it('スコープはスナイパーだけ', () => {
    const r = newPlayer();
    run(r, { scope: true }, 1);
    expect(r.scoped).toBe(false);
    const sn = newPlayer('sniper');
    run(sn, { scope: true }, 1);
    expect(sn.scoped).toBe(true);
  });
  it('同じ種なら同じ弾道、違う種なら違う弾道(サーバーとクライアントで一致させる)', () => {
    const dirs = (seed: number) => {
      const s = newPlayer('shotgun');
      s.vx = 6;
      return run(s, { fire: true }, 1, seed)[0]!.dirs;
    };
    expect(dirs(42)).toEqual(dirs(42));
    expect(dirs(42)).not.toEqual(dirs(43));
    expect(dirs(42)).toHaveLength(8);
  });
  it('連射すると照準が上にずれ、2発目は1発目より上へ飛ぶ', () => {
    const s = newPlayer();
    const shots = run(s, { fire: true }, 10);
    expect(shots[1]!.dirs[0]!.y).toBeGreaterThan(shots[0]!.dirs[0]!.y - 0.01);
    expect(s.recP).toBeGreaterThan(0);
  });
});

describe('tracePellet / sumDamage', () => {
  it('手前の体に当たり、奥の体には当たらない', () => {
    const r = tracePellet({ x: 0, y: 1, z: 25 }, { x: 0, y: 0, z: -1 }, [
      { id: 'far', feet: { x: 0, y: 0, z: 20 } },
      { id: 'near', feet: { x: 0, y: 0, z: 23 } },
    ]);
    expect(r.target).toEqual({ id: 'near', part: 'body' });
  });
  it('壁の向こうの体には当たらない', () => {
    // 中央通路の梁(z=19.6〜20, 高さ3.35〜3.95)の高さを狙う
    const r = tracePellet({ x: 0, y: 3.6, z: 25 }, { x: 0, y: 0, z: -1 }, [
      { id: 'a', feet: { x: 0, y: 2, z: 15 } },
    ]);
    expect(r.target).toBeNull();
    expect(r.normal).toEqual({ x: 0, y: 0, z: 1 });
  });
  it('粒ごとのダメージを合計する', () => {
    const m = sumDamage(
      [
        { t: 5, target: { id: 'a', part: 'body' }, normal: null },
        { t: 5, target: { id: 'a', part: 'head' }, normal: null },
        { t: 5, target: null, normal: null },
      ],
      (part) => (part === 'head' ? 33 : 22),
    );
    expect(m.get('a')).toEqual({ dmg: 55, head: true });
  });
});

describe('stepPlayer: ラウンドの条件', () => {
  it('購入フェーズの範囲の外へは出られない', () => {
    const s = newPlayer();
    const bounds = { minX: -10, maxX: 10, minZ: 21, maxZ: 29.6 };
    for (let i = 0; i < 120; i++) stepPlayer(s, { ...emptyCommand(), forward: 1 }, MOVE_DT, 1, { bounds });
    expect(s.z).toBe(21);
  });
  it('撃てない条件では引き金を引いても撃たない', () => {
    const s = newPlayer();
    for (let i = 0; i < 30; i++)
      expect(
        stepPlayer(s, { ...emptyCommand(), fire: true }, MOVE_DT, 1, { canFire: false }).shot,
      ).toBeNull();
  });
  it('F を押している間は歩けず、撃てない', () => {
    const s = newPlayer();
    const z0 = s.z;
    const shots = run(s, { forward: 1, use: true, fire: true }, 30);
    expect(s.z).toBe(z0);
    expect(shots).toHaveLength(0);
  });
});
