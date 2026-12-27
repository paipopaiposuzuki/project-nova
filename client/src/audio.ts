/** 音(ブラウザで合成)。試作と同じ。 */
import type { WeaponDef } from '@nova/shared';
import { rnd, settings } from './util.ts';

let ac: AudioContext | null = null;
let master: GainNode;
let sfx: GainNode;
let rev: ConvolverNode;
let nbuf: AudioBuffer;

export function audio() {
  if (!ac) {
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const c = new AC();
      master = c.createGain();
      master.gain.value = settings.vol;
      master.connect(c.destination);
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      comp.connect(master);
      sfx = c.createGain();
      sfx.connect(comp);
      rev = c.createConvolver();
      const len = Math.floor(c.sampleRate * 1.8);
      const ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      rev.buffer = ir;
      const rg = c.createGain();
      rg.gain.value = 0.3;
      rev.connect(rg).connect(comp);
      nbuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = nbuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      ac = c;
      ambience(c);
    } catch {
      ac = null;
    }
  }
  if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}

export function setVolume(v: number) {
  if (ac) master.gain.value = v;
}

/** 位置つきで鳴らしている間の出口(左右の振り分けと距離での音量) */
let route: AudioNode | null = null;

function out(c: AudioContext, node: AudioNode, wet = 0) {
  node.connect(route ?? sfx);
  if (wet) {
    const w = c.createGain();
    w.gain.value = wet;
    node.connect(w).connect(rev);
  }
}

interface NoiseOpt {
  type?: BiquadFilterType;
  f?: number;
  f2?: number;
  q?: number;
  dur?: number;
  vol?: number;
  wet?: number;
  delay?: number;
}
function nz({ type = 'bandpass', f = 1000, f2, q = 1, dur = 0.1, vol = 0.3, wet = 0, delay = 0 }: NoiseOpt) {
  const c = audio();
  if (!c) return;
  const t = c.currentTime + delay;
  const s = c.createBufferSource();
  s.buffer = nbuf;
  s.playbackRate.value = rnd(0.9, 1.1);
  const b = c.createBiquadFilter();
  b.type = type;
  b.Q.value = q;
  b.frequency.setValueAtTime(f, t);
  if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(b).connect(g);
  out(c, g, wet);
  s.start(t);
  s.stop(t + dur + 0.05);
}

interface ToneOpt {
  type?: OscillatorType;
  f?: number;
  f2?: number;
  dur?: number;
  vol?: number;
  wet?: number;
  delay?: number;
}
function tn({ type = 'sine', f = 440, f2, dur = 0.1, vol = 0.2, wet = 0, delay = 0 }: ToneOpt) {
  const c = audio();
  if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g);
  out(c, g, wet);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** 聞いている人の位置と向き(毎フレーム main が入れる) */
export const listener = { x: 0, z: 0, yaw: 0 };

/**
 * pos の位置で鳴らす。左右に振り分け、遠いほど小さくする(range m で約半分)。
 * fn の中で鳴らした音すべてに効く。
 */
export function at(pos: { x: number; y?: number; z: number }, range: number, fn: () => void) {
  const c = audio();
  if (!c) return;
  const dx = pos.x - listener.x;
  const dz = pos.z - listener.z;
  const dist = Math.hypot(dx, dz);
  const gain = Math.min(1, range / Math.max(range, dist + range * 0.25)) ** 1.2;
  if (gain < 0.03) return;
  // 右向きのベクトル (cos yaw, -sin yaw) との内積で左右を決める
  const pan =
    dist > 0.5
      ? Math.max(-0.85, Math.min(0.85, (dx * Math.cos(listener.yaw) - dz * Math.sin(listener.yaw)) / dist))
      : 0;
  const g = c.createGain();
  g.gain.value = gain;
  const p = c.createStereoPanner();
  p.pan.value = pan;
  g.connect(p).connect(sfx);
  route = g;
  try {
    fn();
  } finally {
    route = null;
  }
}

export const S = {
  /** k は音量の倍率(他の人の射撃は距離で小さくする) */
  shot(w: WeaponDef, k = 1) {
    nz({ type: 'highpass', f: 4000, dur: 0.015, vol: 0.5 * k });
    nz({ f: w.snd * 1.6, f2: w.snd * 0.45, q: 0.7, dur: w.sl, vol: 0.8 * k, wet: 0.45 });
    tn({ f: w.slot === 2 ? 190 : 150, f2: 38, dur: 0.16 + w.sl * 0.3, vol: 0.7 * k });
    tn({ type: 'square', f: 2400, f2: 1200, dur: 0.02, vol: 0.04 * k });
    if (w.id === 'sniper' || w.id === 'shotgun')
      nz({ type: 'lowpass', f: 400, dur: 0.5, vol: 0.25 * k, wet: 0.6, delay: 0.02 });
  },
  step() {
    nz({ type: 'lowpass', f: 420, dur: 0.07, vol: 0.2, wet: 0.08 });
    tn({ f: 95, f2: 55, dur: 0.05, vol: 0.09 });
  },
  land() {
    nz({ type: 'lowpass', f: 300, dur: 0.12, vol: 0.35, wet: 0.1 });
  },
  click(f = 2600, d = 0) {
    nz({ f, q: 5, dur: 0.035, vol: 0.35, delay: d });
    tn({ type: 'square', f: f / 4, dur: 0.02, vol: 0.03, delay: d });
  },
  hit(head: boolean) {
    if (head) {
      tn({ type: 'triangle', f: 2300, dur: 0.14, vol: 0.22 });
      tn({ f: 3450, dur: 0.1, vol: 0.1 });
    } else {
      tn({ f: 1250, dur: 0.09, vol: 0.16 });
      tn({ f: 1870, dur: 0.07, vol: 0.07 });
    }
  },
  /** 合図:敵は2音、場所は1音 */
  mark(enemy: boolean) {
    tn({ type: 'triangle', f: enemy ? 1100 : 760, dur: 0.12, vol: 0.18 });
    if (enemy) tn({ type: 'triangle', f: 1480, dur: 0.14, vol: 0.18, delay: 0.1 });
  },
  /** 撃たれた:低く短い音(当てたときの高い音と区別できるように) */
  hurt() {
    nz({ type: 'lowpass', f: 700, dur: 0.09, vol: 0.5 });
    tn({ f: 210, f2: 90, dur: 0.1, vol: 0.3 });
  },
  kill() {
    tn({ type: 'sawtooth', f: 620, f2: 240, dur: 0.28, vol: 0.07, wet: 0.3 });
    tn({ f: 110, f2: 38, dur: 0.35, vol: 0.45 });
    nz({ type: 'lowpass', f: 1600, f2: 200, dur: 0.4, vol: 0.3, wet: 0.4 });
  },
  swap() {
    nz({ f: 1800, q: 3, dur: 0.05, vol: 0.15 });
    nz({ f: 900, q: 3, dur: 0.06, vol: 0.12, delay: 0.12 });
  },
  /** 設置された装置の電子音 */
  beep(k = 1) {
    tn({ type: 'square', f: 1850, dur: 0.07, vol: 0.06 * k });
    tn({ f: 3700, dur: 0.05, vol: 0.03 * k });
  },
  /** 装置の爆発 */
  boom(k = 1) {
    nz({ type: 'lowpass', f: 900, f2: 60, dur: 1.6, vol: 0.9 * k, wet: 0.7 });
    tn({ f: 70, f2: 25, dur: 1.2, vol: 0.8 * k });
    nz({ type: 'highpass', f: 2500, dur: 0.08, vol: 0.4 * k });
  },
  /** 解除を始めた(敵にも聞こえる) */
  defuse() {
    tn({ type: 'square', f: 620, dur: 0.05, vol: 0.1, wet: 0.2 });
    tn({ type: 'square', f: 930, dur: 0.09, vol: 0.1, wet: 0.2, delay: 0.09 });
    nz({ f: 2600, q: 5, dur: 0.05, vol: 0.2, delay: 0.02 });
  },
  /** 中央の端末が使えるようになった */
  terminalReady() {
    tn({ type: 'sine', f: 740, dur: 0.18, vol: 0.12, wet: 0.4 });
    tn({ type: 'sine', f: 1110, dur: 0.3, vol: 0.1, wet: 0.5, delay: 0.14 });
  },
  /** 中央の端末の起動(全員に聞こえる)。敵が起動したときは下がる音 */
  terminal(ally: boolean) {
    tn({ type: 'triangle', f: ally ? 520 : 1040, f2: ally ? 1560 : 390, dur: 0.6, vol: 0.2, wet: 0.5 });
    tn({ type: 'sine', f: ally ? 2080 : 260, dur: 0.5, vol: 0.08, wet: 0.5, delay: 0.35 });
  },
  /** 解除が半分まで進んだ(本人だけ) */
  kept() {
    tn({ type: 'triangle', f: 1320, dur: 0.12, vol: 0.09 });
  },
  /** フラッシュで煙が晴れた */
  whoosh() {
    nz({ type: 'bandpass', f: 500, f2: 1800, q: 0.8, dur: 0.35, vol: 0.35, wet: 0.2 });
  },
  /** 解除 */
  defused() {
    tn({ type: 'triangle', f: 880, f2: 1760, dur: 0.25, vol: 0.12, wet: 0.3 });
    tn({ type: 'triangle', f: 1320, dur: 0.3, vol: 0.08, delay: 0.12 });
  },
  /** ナイフを振る */
  swing(hit = false) {
    nz({ type: 'bandpass', f: 2400, f2: 700, q: 1.4, dur: 0.16, vol: 0.28 });
    if (hit) nz({ type: 'lowpass', f: 900, dur: 0.08, vol: 0.4, delay: 0.05 });
  },
  /** 投げる */
  toss() {
    nz({ type: 'bandpass', f: 900, f2: 2600, q: 1, dur: 0.18, vol: 0.18 });
    tn({ type: 'square', f: 3200, dur: 0.015, vol: 0.05 });
  },
  /** 投げ物が跳ねる */
  clink() {
    tn({ type: 'triangle', f: 1900, f2: 1500, dur: 0.07, vol: 0.12 });
    nz({ f: 4000, q: 4, dur: 0.03, vol: 0.12 });
  },
  /** スモークが広がる */
  hiss() {
    nz({ type: 'highpass', f: 1800, dur: 2.4, vol: 0.28, wet: 0.3 });
    nz({ type: 'lowpass', f: 400, dur: 0.5, vol: 0.3 });
  },
  /** フラッシュの炸裂 */
  bang() {
    nz({ type: 'highpass', f: 1200, dur: 0.25, vol: 0.9, wet: 0.5 });
    tn({ f: 160, f2: 40, dur: 0.3, vol: 0.6 });
  },
  /** 盲目になった耳鳴り */
  ring(sec: number) {
    tn({ f: 3600, dur: Math.max(0.3, sec), vol: 0.05 });
  },
  /** 購入 */
  buy() {
    tn({ type: 'triangle', f: 1400, f2: 2100, dur: 0.08, vol: 0.08 });
  },
  scope() {
    tn({ type: 'triangle', f: 900, f2: 1400, dur: 0.08, vol: 0.06 });
  },
};

function ambience(c: AudioContext) {
  const g = c.createGain();
  g.gain.value = 0.035;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 240;
  for (const f of [55, 55.35, 82.4]) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.connect(lp);
    o.start();
  }
  lp.connect(g).connect(master);
  const s = c.createBufferSource();
  s.buffer = nbuf;
  s.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 500;
  bp.Q.value = 0.6;
  const wg = c.createGain();
  wg.gain.value = 0.018;
  s.connect(bp).connect(wg).connect(master);
  s.start();
}
