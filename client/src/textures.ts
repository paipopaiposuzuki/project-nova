/** テクスチャ(すべてその場で描く)。試作と同じ。 */
import * as THREE from 'three';
import { rnd } from './util.ts';

type Ctx = CanvasRenderingContext2D;

export function mkCanvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
/** 画面と看板の文字(index.html で読み込む) */
export const FONT = '"IBM Plex Sans JP", sans-serif';
/** 文字のある絵を描く。フォントを読み終えたら、そのフォントで描き直す(起動は待たせない) */
export function drawWithFont(text: string, draw: () => void) {
  draw();
  document.fonts
    .load(`600 40px ${FONT}`, text)
    .then((f) => f.length && draw())
    .catch(() => {
      /* 読めないときは代わりのフォントのまま */
    });
}
export const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d')!;
export function toTex(c: HTMLCanvasElement, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function grain(g: Ctx, w: number, h: number, amp: number) {
  const d = g.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) {
    const n = (Math.random() - 0.5) * amp;
    d.data[i] += n;
    d.data[i + 1] += n;
    d.data[i + 2] += n;
  }
  g.putImageData(d, 0, 0);
}
function pair(
  s: number,
  text: string,
  draw: (g: Ctx, e: Ctx, s: number) => void,
): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const a = mkCanvas(s);
  const b = mkCanvas(s);
  const ga = ctx2d(a);
  const gb = ctx2d(b);
  const out: [THREE.CanvasTexture, THREE.CanvasTexture] = [toTex(a), toTex(b)];
  drawWithFont(text, () => {
    gb.fillStyle = '#000';
    gb.fillRect(0, 0, s, s);
    draw(ga, gb, s);
    for (const t of out) t.needsUpdate = true;
  });
  return out;
}

export const [wallMap, wallEm] = pair(512, 'NV-07 SECTOR 4', (g, e, s) => {
  g.fillStyle = '#151d36';
  g.fillRect(0, 0, s, s);
  grain(g, s, s, 12);
  const p = s / 2;
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) {
      const x = i * p;
      const y = j * p;
      g.fillStyle = 'rgba(255,255,255,.035)';
      g.fillRect(x + 8, y + 8, p - 16, p - 16);
      g.strokeStyle = 'rgba(0,0,0,.6)';
      g.lineWidth = 5;
      g.strokeRect(x + 2.5, y + 2.5, p - 5, p - 5);
      g.strokeStyle = 'rgba(150,190,255,.1)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x + 8, y + p - 8);
      g.lineTo(x + 8, y + 8);
      g.lineTo(x + p - 8, y + 8);
      g.stroke();
      g.fillStyle = 'rgba(0,0,0,.55)';
      for (const [cx, cy] of [
        [x + 16, y + 16],
        [x + p - 16, y + 16],
        [x + 16, y + p - 16],
        [x + p - 16, y + p - 16],
      ] as const) {
        g.beginPath();
        g.arc(cx, cy, 3.5, 0, 7);
        g.fill();
      }
    }
  g.fillStyle = 'rgba(0,0,0,.6)';
  for (let k = 0; k < 7; k++) g.fillRect(p + 40, p + 46 + k * 22, p - 80, 9);
  g.fillStyle = 'rgba(130,160,220,.28)';
  g.font = `600 28px ${FONT}`;
  g.fillText('NV-07', 30, p - 28);
  g.fillText('SECTOR 4', p + 30, 60);
  for (const c of [e, g]) {
    c.fillStyle = '#36e9ff';
    c.fillRect(0, s * 0.1, s, 4);
  }
  e.fillStyle = '#ff3aa8';
  e.fillRect(28, p + 24, 18, 6);
  e.fillRect(p + 28, p + 24, 18, 6);
  e.fillStyle = 'rgba(54,233,255,.55)';
  e.fillRect(p + 40, p + 46 + 3 * 22, p - 80, 3);
});

export const [floorMap, floorEm] = pair(512, '', (g, e, s) => {
  g.fillStyle = '#0c1224';
  g.fillRect(0, 0, s, s);
  grain(g, s, s, 10);
  const p = s / 2;
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) {
      const x = i * p;
      const y = j * p;
      g.fillStyle = (i + j) % 2 ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.08)';
      g.fillRect(x + 4, y + 4, p - 8, p - 8);
      if ((i + j) % 2) {
        g.strokeStyle = 'rgba(255,255,255,.04)';
        g.lineWidth = 2;
        for (let k = 16; k < p; k += 22) {
          g.beginPath();
          g.moveTo(x + k, y + 10);
          g.lineTo(x + k + 8, y + p - 10);
          g.stroke();
        }
      }
      g.strokeStyle = 'rgba(0,0,0,.7)';
      g.lineWidth = 4;
      g.strokeRect(x + 2, y + 2, p - 4, p - 4);
    }
  e.strokeStyle = 'rgba(46,230,255,.45)';
  e.lineWidth = 3;
  e.strokeRect(0, 0, s, s);
  e.fillStyle = '#5ff0ff';
  for (const [x, y] of [
    [0, 0],
    [s, 0],
    [0, s],
    [s, s],
  ] as const)
    e.fillRect(x - 7, y - 7, 14, 14);
  e.fillStyle = 'rgba(46,230,255,.18)';
  e.fillRect(p - 1, 0, 2, s);
  e.fillRect(0, p - 1, s, 2);
});

const contNo = 'NV-' + (100 + Math.floor(Math.random() * 800));
export const [contMap, contEm] = pair(512, contNo, (g, e, s) => {
  g.fillStyle = '#2b1f55';
  g.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x += 24) {
    g.fillStyle = (x / 24) % 2 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.2)';
    g.fillRect(x, 0, 12, s);
  }
  g.save();
  g.beginPath();
  g.rect(0, s - 76, s, 30);
  g.clip();
  for (let x = -40; x < s + 40; x += 32) {
    g.fillStyle = '#f2c230';
    g.beginPath();
    g.moveTo(x, s - 76);
    g.lineTo(x + 16, s - 76);
    g.lineTo(x - 14, s - 46);
    g.lineTo(x - 30, s - 46);
    g.fill();
  }
  g.restore();
  g.strokeStyle = '#140d2c';
  g.lineWidth = 24;
  g.strokeRect(12, 12, s - 24, s - 24);
  g.fillStyle = 'rgba(255,255,255,.6)';
  g.font = `600 34px ${FONT}`;
  g.fillText(contNo, 44, 82);
  grain(g, s, s, 14);
  e.strokeStyle = '#ff3aa8';
  e.lineWidth = 4;
  e.strokeRect(28, 28, s - 56, s - 56);
  e.fillStyle = '#36e9ff';
  e.fillRect(s - 80, 50, 28, 9);
  g.strokeStyle = '#ff3aa8';
  g.lineWidth = 4;
  g.strokeRect(28, 28, s - 56, s - 56);
});

function glowTex(stops: [number, string][]) {
  const c = mkCanvas(128);
  const g = ctx2d(c);
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, col] of stops) r.addColorStop(o, col);
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return toTex(c, false);
}
export const glow = glowTex([
  [0, 'rgba(255,255,255,1)'],
  [0.3, 'rgba(255,255,255,.5)'],
  [1, 'rgba(255,255,255,0)'],
]);
export const scorch = glowTex([
  [0, 'rgba(0,0,0,.95)'],
  [0.45, 'rgba(10,8,8,.7)'],
  [1, 'rgba(0,0,0,0)'],
]);
export const starTex = (() => {
  const c = mkCanvas(128);
  const g = ctx2d(c);
  g.translate(64, 64);
  const r = g.createRadialGradient(0, 0, 0, 0, 0, 40);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.beginPath();
  g.arc(0, 0, 40, 0, 7);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,.9)';
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3);
    g.beginPath();
    g.moveTo(-5, 0);
    g.lineTo(0, -62 + (i % 2) * 18);
    g.lineTo(5, 0);
    g.fill();
  }
  return toTex(c, false);
})();

export function textTex(
  text: string,
  w: number,
  h: number,
  opt: { bg?: string; size?: number; blur?: number } = {},
) {
  const c = mkCanvas(w, h);
  const g = ctx2d(c);
  const tex = toTex(c, false);
  drawWithFont(text, () => {
    g.clearRect(0, 0, w, h);
    g.shadowBlur = 0;
    if (opt.bg) {
      g.fillStyle = opt.bg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff';
      g.lineWidth = 6;
      g.strokeRect(8, 8, w - 16, h - 16);
    }
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#fff';
    g.shadowBlur = opt.blur || 0;
    g.font = `600 ${opt.size || 80}px ${FONT}`;
    g.fillText(text, w / 2, h / 2 + 4);
    tex.needsUpdate = true;
  });
  return tex;
}

export function hexTex(letter: string, sub?: string) {
  const s = 512;
  const c = mkCanvas(s);
  const g = ctx2d(c);
  const tex = toTex(c, false);
  drawWithFont(letter + (sub ?? ''), () => {
    g.clearRect(0, 0, s, s);
    g.shadowBlur = 0;
    g.strokeStyle = 'rgba(255,255,255,.28)';
    g.lineWidth = 2;
    const r = 22;
    const hh = Math.sqrt(3) * r;
    for (let y = 0; y < s + hh; y += hh)
      for (let x = 0, k = 0; x < s + r * 2; x += r * 1.5, k++) {
        const cy = y + (k % 2 ? hh / 2 : 0);
        g.beginPath();
        for (let i = 0; i < 7; i++) {
          const a = (Math.PI / 3) * i;
          g.lineTo(x + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
        }
        g.stroke();
      }
    g.fillStyle = 'rgba(255,255,255,.08)';
    g.fillRect(0, 0, s, s);
    g.strokeStyle = '#fff';
    g.lineWidth = 10;
    g.setLineDash([30, 18]);
    g.strokeRect(10, 10, s - 20, s - 20);
    g.setLineDash([]);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#fff';
    g.shadowBlur = 20;
    g.font = `600 ${sub ? 150 : 230}px ${FONT}`;
    g.fillText(letter, s / 2, s / 2 - (sub ? 20 : 0));
    if (sub) {
      g.font = `600 46px ${FONT}`;
      g.fillText(sub, s / 2, s / 2 + 90);
    }
    tex.needsUpdate = true;
  });
  return tex;
}

export const beamTex = (() => {
  const c = mkCanvas(4, 256);
  const g = ctx2d(c);
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.8, 'rgba(255,255,255,.35)');
  gr.addColorStop(1, 'rgba(255,255,255,.8)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 256);
  return toTex(c, false);
})();

/** 遠景のビルの窓 */
export const windowTex = (() => {
  const wc = mkCanvas(256);
  const g = ctx2d(wc);
  g.fillStyle = '#000';
  g.fillRect(0, 0, 256, 256);
  const cols = ['#5ff0ff', '#ffcf7a', '#ff5ab8', '#a9b8ff'];
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 8; x++)
      if (Math.random() < 0.32) {
        g.fillStyle = cols[Math.floor(Math.random() * cols.length)]!;
        g.globalAlpha = rnd(0.4, 1);
        g.fillRect(x * 32 + 8, y * 16 + 4, 16, 7);
      }
  g.globalAlpha = 1;
  return toTex(wc);
})();
