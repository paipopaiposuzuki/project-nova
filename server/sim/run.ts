/**
 * Bot どうしの試合を何百回も回して測る。使い方は docs/simulation.md
 *   npm run sim -- --games 200 --level easy,normal,hard
 */
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  BOT_LEVEL_IDS,
  BOT_LEVEL_NAMES,
  MATCH,
  applyTuning,
  type BotLevel,
  type RoundEndReason,
} from '@nova/shared';
import { playGame, type GameOptions, type GameRecord, type RoundRecord } from './game.ts';
import { gameRate, independent, mean, median, pistolEffect, roundRate, type Rate } from './stats.ts';

interface Job {
  tuning: unknown;
  games: GameOptions[];
}

async function playAll(jobs: Job[]): Promise<GameRecord[]> {
  const out: GameRecord[] = [];
  await Promise.all(
    jobs.map(
      (job) =>
        new Promise<void>((ok, ng) => {
          const child = fork(fileURLToPath(import.meta.url));
          let n = 0;
          child.on('message', (g: GameRecord) => {
            out.push(g);
            n++;
          });
          child.on('error', ng);
          child.on('exit', (code) =>
            code === 0 && n === job.games.length ? ok() : ng(new Error(`子プロセスが止まった(${code})`)),
          );
          child.send(job);
        }),
    ),
  );
  return out.sort((a, b) => a.seed - b.seed);
}

const pct = (r: Rate) => (r.n ? `${(r.value * 100).toFixed(1)}% ±${(r.err * 100).toFixed(1)}` : '—');
const pt = (r: Rate) =>
  `${r.value >= 0 ? '+' : ''}${(r.value * 100).toFixed(1)}ポイント ±${(r.err * 100).toFixed(1)}`;
const p1 = (v: number) => `${(v * 100).toFixed(1)}%`;

const REASONS: Record<RoundEndReason, string> = {
  eliminated: '全滅',
  detonated: '爆発',
  defused: '解除',
  timeout: '時間切れ',
};

const PLANS: [string, (r: RoundRecord) => boolean][] = [
  ['1人ずつ', (r) => r.plan === 'split'],
  ['2人+1人、攻撃が来た側', (r) => r.plan === 'stack' && r.stackSite === r.site],
  ['2人+1人、逆側', (r) => r.plan === 'stack' && r.stackSite !== r.site],
  ['固まって取り返す', (r) => r.plan === 'retake'],
];

function report(level: BotLevel, games: GameRecord[]) {
  const rounds = games.flatMap((g) => g.rounds);
  const attack = roundRate(games, (r) => r.winner === 'attack');
  const planted = roundRate(games, (r) => !!r.plant);
  const ind = independent(attack.value);
  const say = (k: string, v: string) => console.log(`  ${k}:${v}`);
  console.log(`\n■ ${BOT_LEVEL_NAMES[level]}(${games.length}試合、${rounds.length}ラウンド)`);
  say('攻撃側の勝率', pct(attack));
  say('  A へ / B へ', (['A', 'B'] as const).map((s) => pct(roundRate(games, (r) => r.winner === 'attack', (r) => r.site === s))).join(' / ')); // prettier-ignore
  say('終わり方', (['attack', 'defense'] as const).flatMap((s) => (Object.keys(REASONS) as RoundEndReason[]).map((k) => [s, k, roundRate(games, (r) => r.winner === s && r.reason === k)] as const)).filter(([, , v]) => v.value > 0).map(([s, k, v]) => `${s === 'attack' ? '攻' : '守'}・${REASONS[k]} ${p1(v.value)}`).join('、')); // prettier-ignore
  for (const [name, is] of PLANS) say(`  守り方「${name}」`, pct(roundRate(games, (r) => r.winner === 'attack', is))); // prettier-ignore
  const plants = rounds.flatMap((r) => (r.plant ? [r.plant] : []));
  say('設置したラウンド', pct(planted));
  if (plants.length) {
    say('  設置の時刻(中央値)', `${median(plants.map((p) => p.t)).toFixed(1)}秒`);
    say('  設置のときの平均人数', `攻 ${mean(plants.map((p) => p.attack)).toFixed(2)} 対 守 ${mean(plants.map((p) => p.defense)).toFixed(2)}`); // prettier-ignore
    say('  設置後の攻撃側の勝率', pct(roundRate(games, (r) => r.winner === 'attack', (r) => !!r.plant))); // prettier-ignore
  }
  const first = rounds.flatMap((r) => (r.kills[0] ? [r.kills[0].t] : []));
  say('最初に倒れる時刻 / ラウンドの長さ(中央値)', `${median(first).toFixed(1)}秒 / ${median(rounds.map((r) => r.length)).toFixed(1)}秒`); // prettier-ignore
  say(
    'ピストル戦の勝者が攻撃側だったときの、攻撃側の勝率の差',
    [1, 2, 3].map((lag) => `${lag}ラウンド後 ${pt(pistolEffect(games, lag))}`).join('、'),
  );
  const next = [2, MATCH.halfLength + 2];
  const gear = (won: boolean) =>
    mean(
      games.flatMap((g) =>
        g.rounds
          .filter((r) => next.includes(r.num))
          .map((r) => {
            const w = g.rounds[r.num - 2]!.winner;
            return r.gear[won ? w : w === 'attack' ? 'defense' : 'attack'];
          }),
      ),
    );
  say('ピストル戦の次の装備の合計', `勝った側 ${gear(true).toFixed(0)} / 負けた側 ${gear(false).toFixed(0)}`);
  say('5-0 で終わる試合', `${pct(gameRate(games, (g) => Math.min(...g.score) === 0))}(無関係なら ${p1(ind.shutout)})`); // prettier-ignore
  say('1ラウンド目の勝者が試合に勝つ率', `${pct(gameRate(games, (g) => g.rounds[0]!.group === g.winner))}(無関係なら ${p1(ind.firstWinner)})`); // prettier-ignore
  const bt = games.reduce((a, g) => a + g.trouble.botTime, 0);
  const tr = (k: 'stuck' | 'circling') => games.reduce((a, g) => a + g.trouble[k], 0);
  say('動きの異常', `進めない ${tr('stuck')}秒、回り続ける ${tr('circling')}秒(Bot の合計 ${bt.toFixed(0)}秒のうち)`); // prettier-ignore
}

async function main() {
  const { values: a } = parseArgs({
    options: {
      games: { type: 'string', default: '100' },
      level: { type: 'string', default: BOT_LEVEL_IDS.join(',') },
      seed: { type: 'string', default: '1' },
      jobs: { type: 'string', default: String(availableParallelism()) },
      size: { type: 'string', default: '3' },
      equal: { type: 'boolean', default: false },
      tuning: { type: 'string' },
      out: { type: 'string' },
    },
  });
  // npm run から呼ばれたときも、打った場所からのパスとして読む
  const at = (f: string) => resolve(process.env.INIT_CWD ?? process.cwd(), f);
  const count = Number(a.games);
  const seed = Number(a.seed);
  const jobs = Number(a.jobs);
  const size = Number(a.size);
  if (size !== 2 && size !== 3) throw new Error('--size は 2 か 3');
  const levels = a.level.split(',') as BotLevel[];
  if (!(count > 0) || !Number.isInteger(seed) || !(jobs > 0))
    throw new Error('--games / --seed / --jobs は数');
  for (const l of levels) if (!BOT_LEVEL_IDS.includes(l)) throw new Error(`知らない強さ:${l}`);
  const tuning: unknown = a.tuning ? JSON.parse(readFileSync(at(a.tuning), 'utf8')) : null;
  const tuned = applyTuning(tuning);
  if (tuned.ignored.length) throw new Error(`tuning の知らない項目:${tuned.ignored.join(', ')}`);
  const started = Date.now();
  const all: GameRecord[] = [];
  for (const level of levels) {
    const list = Array.from({ length: count }, (_, i): GameOptions => ({
      seed: seed + i,
      level,
      equal: a.equal,
      size,
    }));
    const parts = Array.from({ length: Math.min(jobs, count) }, (_, j): Job => ({
      tuning,
      games: list.filter((_g, i) => i % jobs === j),
    }));
    const games = await playAll(parts);
    report(level, games);
    all.push(...games);
  }
  if (a.out) writeFileSync(at(a.out), JSON.stringify(all));
  const notes = [
    size === 2 && '2対2',
    a.equal && '毎ラウンド装備をそろえた',
    tuned.applied.length && tuned.applied.join(' '),
  ];
  console.log(
    `\n種 ${seed}〜${seed + count - 1}、${((Date.now() - started) / 1000).toFixed(0)}秒。± は95%の誤差`,
  );
  for (const n of notes) if (n) console.log(`条件:${n}`);
}

const send = process.send?.bind(process);
if (send) {
  // 子プロセス:渡された試合を順に回して、1つずつ返す
  process.on('message', (job: Job) => {
    applyTuning(job.tuning);
    for (const o of job.games) send(playGame(o));
    process.disconnect!();
  });
} else await main();
