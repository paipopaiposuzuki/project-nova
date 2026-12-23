import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROTOCOL } from '@nova/shared';

/** 通信の形を決めているファイル(コメントと空白は除く) */
const FILES = ['../../shared/src/net.ts', '../src/rooms/MatchState.ts'];
const shape = () => {
  const h = createHash('sha256');
  for (const f of FILES)
    h.update(
      readFileSync(new URL(f, import.meta.url), 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
        .replace(/export const PROTOCOL = \d+;/, '')
        .replace(/\s+/g, ''),
    );
  return h.digest('hex').slice(0, 12);
};

describe('通信の形の番号', () => {
  it('形を変えたら PROTOCOL を増やし、下の値も書き換える', () => {
    expect({ PROTOCOL, shape: shape() }).toEqual({ PROTOCOL: 1, shape: '77ba292f2c7d' });
  });
});
