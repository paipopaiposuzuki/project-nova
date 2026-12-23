import { describe, expect, it } from 'vitest';
import { BULLET_BOXES, MOVE_DT, ROUND_TIME, SPAWNS, raycastBoxes } from '@nova/shared';
import {
  GUIDE,
  Guide,
  TARGET_RESPAWN,
  createDevice,
  createTargets,
  hitTarget,
  tickDevice,
  tickTargets,
} from '../src/practiceSim.ts';

describe('練習場の的', () => {
  it('止まる的が3つ、動く的が2つ', () => {
    const t = createTargets();
    const x0 = t.map((o) => o.x);
    tickTargets(t, 1, 1);
    expect(t.filter((o, i) => o.x === x0[i])).toHaveLength(3);
    expect(t.filter((o, i) => o.x !== x0[i])).toHaveLength(2);
  });
  it('倒すと2秒で戻る', () => {
    const [t] = createTargets();
    expect(hitTarget(t!, 60)).toBe(false);
    expect(hitTarget(t!, 60)).toBe(true);
    expect(hitTarget(t!, 60)).toBe(false);
    tickTargets([t!], TARGET_RESPAWN - 0.05, 0);
    expect(t!.alive).toBe(false);
    tickTargets([t!], 0.1, 0);
    expect(t).toMatchObject({ alive: true, hp: 100 });
    expect(TARGET_RESPAWN).toBe(2);
  });
  it('どの的も、開いたときの位置からいつも胸と頭が見え、的どうしが重ならない', () => {
    const t = createTargets();
    const eye = { x: SPAWNS.attack.x, y: 1.62, z: SPAWNS.attack.z };
    for (let time = 0; time < 40; time += 0.1) {
      tickTargets(t, 0, time);
      for (const a of t) {
        for (const y of [1.1, 1.64]) {
          const d = { x: a.x - eye.x, y: y - eye.y, z: a.z - eye.z };
          const len = Math.hypot(d.x, d.y, d.z);
          const hit = raycastBoxes(eye, { x: d.x / len, y: d.y / len, z: d.z / len }, BULLET_BOXES, len);
          expect(hit, `${a.id} t=${time.toFixed(1)}`).toBeNull();
        }
        for (const b of t)
          if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.id} ${b.id}`).toBeGreaterThan(0.8);
      }
    }
  });
});

describe('練習場の装置', () => {
  const hold = (d: ReturnType<typeof createDevice>, sec: number, x = -21) => {
    let planted = false;
    for (let i = 0; i < Math.round(sec / MOVE_DT); i++)
      planted = tickDevice(d, { x, y: 0, z: -14, ground: true }, true, MOVE_DT) || planted;
    return planted;
  };
  it('設置場所で押し続けると置け、離すと最初から', () => {
    const d = createDevice();
    expect(hold(d, ROUND_TIME.plant - 0.5)).toBe(false);
    tickDevice(d, { x: -21, y: 0, z: -14, ground: true }, false, MOVE_DT);
    expect(d.act).toBe(0);
    expect(hold(d, ROUND_TIME.plant + 0.1)).toBe(true);
    expect(d.planted).toMatchObject({ site: 'A', status: 'planted' });
  });
  it('設置場所の外では置けない', () => {
    expect(hold(createDevice(), 10, 0)).toBe(false);
  });
  it('爆発したあと、また置ける', () => {
    const d = createDevice();
    hold(d, ROUND_TIME.plant + 0.1);
    hold(d, ROUND_TIME.detonate);
    expect(d.planted?.status).toBe('exploded');
    hold(d, 3.1);
    expect(d.planted).toBeNull();
    expect(hold(d, ROUND_TIME.plant + 0.1)).toBe(true);
  });
});

describe('案内', () => {
  it('移動 → 射撃 → 購入 → 設置 の順に1文ずつ出て、終わると消える', () => {
    const g = new Guide(false);
    for (const s of GUIDE) {
      expect(g.text).toBe(s.text);
      g.done(s.id);
    }
    expect(g.text).toBeNull();
    expect(g.finished).toBe(true);
  });
  it('いつでも飛ばせ、終えた人には出ない', () => {
    const g = new Guide(false);
    g.done('move');
    g.skip();
    expect(g.text).toBeNull();
    expect(new Guide(true).text).toBeNull();
  });
});
