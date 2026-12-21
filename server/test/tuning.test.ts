import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WEAPONS } from '@nova/shared';
import { onTuningChange, refreshTuning } from '../src/tuning.ts';

const dir = mkdtempSync(join(tmpdir(), 'nova-tuning-'));
const file = join(dir, 'tuning.json');

afterAll(() => refreshTuning(join(dir, 'none.json')));

describe('tuning.json の読み直し', () => {
  it('変わったときだけ適用し、つながっている部屋に知らせる', () => {
    const seen: unknown[] = [];
    const off = onTuningChange((t) => seen.push(t));
    writeFileSync(file, JSON.stringify({ weapons: { smg: { price: 1300 } } }));
    expect(refreshTuning(file)).toBe(true);
    expect(WEAPONS.smg.price).toBe(1300);
    expect(refreshTuning(file)).toBe(false);
    writeFileSync(file, '{ "weapons": { "smg": { "price": 1250 } } }');
    expect(refreshTuning(file)).toBe(true);
    expect(WEAPONS.smg.price).toBe(1250);
    expect(seen).toHaveLength(2);
    off();
  });
  it('壊れた JSON は前の数値のまま', () => {
    writeFileSync(file, '{ "weapons": ');
    expect(refreshTuning(file)).toBe(false);
    expect(WEAPONS.smg.price).toBe(1250);
  });
  it('ファイルがなくなると初期値に戻る', () => {
    expect(refreshTuning(join(dir, 'none.json'))).toBe(true);
    expect(WEAPONS.smg.price).toBe(1200);
  });
});
