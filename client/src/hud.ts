/** 画面表示:照準・命中表示・撃破表示・コンパス・ミニマップ・弾数。試作と同じ。 */
import * as THREE from 'three';
import { CRATES, SITES, WALLS, WEAPONS, spreadFor, type WeaponDef } from '@nova/shared';
import { S } from './audio.ts';
import { drones } from './drones.ts';
import { cam } from './render.ts';
import { G, curWeapon, player, stats, wid } from './state.ts';
import { ctx2d, mkCanvas } from './textures.ts';
import { $, rnd } from './util.ts';

const ids = [
  'hm',
  'mag',
  'res',
  'rl',
  'rlfill',
  'ticks',
  'fps',
  'sShots',
  'sAcc',
  'sHs',
  'sKills',
  'ch',
  'scope',
  'feed',
  'nums',
  'banner',
  'banT',
  'banS',
  'cstrip',
  'clock',
  'sl1',
  'sl2',
] as const;
type Id = (typeof ids)[number];
const E = Object.fromEntries(ids.map((id) => [id, $(id)])) as Record<Id, HTMLElement & { _v?: string }>;
const mmc = $<HTMLCanvasElement>('mmc');

export function set(id: Id, v: string | number) {
  const e = E[id];
  const s = String(v);
  if (e._v !== s) {
    e._v = s;
    e.textContent = s;
  }
}

{
  let h = '';
  for (let d = -180; d <= 540; d += 15) {
    const n = ((d % 360) + 360) % 360;
    const lab = ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[n];
    h += lab
      ? `<span class="c" style="left:${(d + 180) * 4}px">${lab}</span>`
      : `<span style="left:${(d + 180) * 4}px">${n}</span>`;
    h += `<i style="left:${(d + 180) * 4 + 30}px"></i>`;
  }
  E.cstrip.innerHTML = h;
}

const nums: { el: HTMLDivElement; p: THREE.Vector3; t: number; vx: number }[] = [];
function worldNum(p: THREE.Vector3, text: string, color: string, big: boolean) {
  const el = document.createElement('div');
  el.textContent = text;
  el.style.color = color;
  if (big) el.style.fontSize = '26px';
  E.nums.appendChild(el);
  nums.push({ el, p: p.clone(), t: 0, vx: rnd(-0.4, 0.4) });
}
export function hitFx(d: number, head: boolean, kill: boolean, p: THREE.Vector3 | null) {
  E.hm.style.setProperty('--c', kill ? '#ff4d5e' : head ? '#ffd23f' : '#ffffff');
  E.hm.classList.remove('on');
  void E.hm.offsetWidth;
  E.hm.classList.add('on');
  G.hmT = 0.16;
  if (p) worldNum(p, String(d), head ? '#ffd23f' : '#ffffff', head);
  S.hit(head);
}
export function onKill(w: WeaponDef, head: boolean, victim = '訓練ドローン') {
  S.kill();
  G.streak = G.playT - G.lastKill < 3 ? G.streak + 1 : 1;
  G.lastKill = G.playT;
  E.banT.textContent = G.streak > 1 ? `${G.streak}連続撃破` : '撃破';
  E.banS.textContent = head ? 'ヘッドショット' : '';
  E.banner.classList.remove('on');
  void E.banner.offsetWidth;
  E.banner.classList.add('on');
  const d = document.createElement('div');
  d.innerHTML = `<em></em><span></span>${head ? '<svg viewBox="0 0 16 16"><circle cx="8" cy="7" r="5"/><rect x="5" y="11" width="6" height="3"/></svg>' : ''}`;
  d.firstChild!.textContent = w.name;
  d.children[1]!.textContent = `▸ ${victim}`;
  E.feed.prepend(d);
  while (E.feed.children.length > 5) E.feed.lastChild!.remove();
  setTimeout(() => d.remove(), 4000);
}

// ミニマップ(動かない部分は一度だけ描く)
const MS = 6;
const mx = (x: number) => (x + 30) * MS;
const mz = (z: number) => (z + 30) * MS;
const mmStatic = mkCanvas(360);
{
  const g = ctx2d(mmStatic);
  g.fillStyle = 'rgba(8,14,30,.9)';
  g.fillRect(0, 0, 360, 360);
  for (const [s, c] of [
    [SITES.A, 'rgba(46,230,255,.22)'],
    [SITES.B, 'rgba(255,58,168,.22)'],
  ] as const) {
    g.fillStyle = c;
    g.fillRect(mx(s.cx - 5), mz(-20), 60, 72);
  }
  g.fillStyle = '#1d2a4d';
  g.strokeStyle = 'rgba(46,230,255,.7)';
  g.lineWidth = 2;
  for (const [x1, z1, x2, z2] of WALLS) {
    g.fillRect(mx(x1), mz(z1), (x2 - x1) * MS, (z2 - z1) * MS);
    g.strokeRect(mx(x1), mz(z1), (x2 - x1) * MS, (z2 - z1) * MS);
  }
  g.fillStyle = 'rgba(255,58,168,.55)';
  for (const [x, z, sx, sz, , y0] of CRATES)
    if (!y0) g.fillRect(mx(x - sx / 2), mz(z - sz / 2), sx * MS, sz * MS);
  g.font = '700 30px "Chakra Petch", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#5ff0ff';
  g.fillText('A', mx(SITES.A.cx), mz(SITES.A.cz));
  g.fillStyle = '#ff6ac0';
  g.fillText('B', mx(SITES.B.cx), mz(SITES.B.cz));
}
export function drawMinimap() {
  const g = ctx2d(mmc);
  g.drawImage(mmStatic, 0, 0);
  g.fillStyle = '#ff8a2a';
  g.shadowColor = '#ff8a2a';
  g.shadowBlur = 8;
  for (const t of drones)
    if (!t.dead) {
      g.beginPath();
      g.arc(mx(t.root.position.x), mz(t.root.position.z), 6, 0, 7);
      g.fill();
    }
  g.shadowBlur = 0;
  const px = mx(cam.position.x);
  const pz = mz(cam.position.z);
  g.save();
  g.translate(px, pz);
  g.rotate(-player.yaw);
  const fv = (cam.fov * cam.aspect * Math.PI) / 360;
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 90);
  gr.addColorStop(0, 'rgba(46,230,255,.35)');
  gr.addColorStop(1, 'rgba(46,230,255,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(0, 0);
  g.arc(0, 0, 90, -Math.PI / 2 - fv, -Math.PI / 2 + fv);
  g.closePath();
  g.fill();
  g.fillStyle = '#fff';
  g.shadowColor = '#2ee6ff';
  g.shadowBlur = 10;
  g.beginPath();
  g.moveTo(0, -13);
  g.lineTo(9, 10);
  g.lineTo(0, 5);
  g.lineTo(-9, 10);
  g.closePath();
  g.fill();
  g.restore();
  g.shadowBlur = 0;
}

/** 今のぶれ(照準の広がりと射撃で共通) */
export function currentSpread(w: WeaponDef) {
  const m = player.move;
  return spreadFor(w, {
    speed: Math.hypot(m.vx, m.vz),
    ground: m.ground,
    crouch: m.cr,
    scoped: G.scoped,
    spray: G.recoil.spray,
  });
}

let tickKey = '';
export function hud() {
  const id = wid();
  const w = curWeapon();
  const n = G.ammo[id];
  set('mag', n);
  set('res', '/ ' + w.mag);
  E.mag.classList.toggle('low', n / w.mag < 0.3);
  const tk = n + '/' + w.mag;
  if (tk !== tickKey) {
    tickKey = tk;
    E.ticks.innerHTML = Array.from({ length: w.mag }, (_, i) => `<i${i < n ? '' : ' class="e"'}></i>`).join(
      '',
    );
  }
  set('rl', G.reloading > 0 ? 'リロード中' : n === 0 ? 'R でリロード' : '');
  E.rlfill.style.width = G.reloading > 0 ? ((1 - G.reloading / w.reload) * 100).toFixed(1) + '%' : '0';
  set('sl1', '1 ' + WEAPONS[G.loadout[1]].name);
  set('sl2', '2 ' + WEAPONS[G.loadout[2]].name);
  E.sl1.classList.toggle('on', G.cur === 1);
  E.sl2.classList.toggle('on', G.cur === 2);
  set('sShots', stats.shots);
  set('sAcc', stats.shots ? Math.round((stats.hits / stats.shots) * 100) + '%' : '-');
  set('sHs', stats.hits ? Math.round((stats.heads / stats.hits) * 100) + '%' : '-');
  set('sKills', stats.kills);
  const px = (Math.tan(currentSpread(w)) * (innerHeight / 2)) / Math.tan((cam.fov * Math.PI) / 360);
  E.ch.style.setProperty('--g', (3 + Math.min(px, 140)).toFixed(1) + 'px');
  E.ch.style.display = G.scoped ? 'none' : '';
  E.scope.style.display = G.scoped ? 'block' : 'none';
  const hd = ((((-player.yaw * 180) / Math.PI) % 360) + 360) % 360;
  E.cstrip.style.transform = `translateX(${(E.cstrip.parentElement!.clientWidth / 2 - (hd + 180) * 4).toFixed(1)}px)`;
  const sec = Math.floor(G.playT);
  set('clock', String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0'));
}

/** 浮かぶダメージ数字と命中表示 */
export function updateHudFx(dt: number) {
  const W2 = innerWidth;
  const H2 = innerHeight;
  for (let i = nums.length - 1; i >= 0; i--) {
    const n = nums[i]!;
    n.t += dt;
    n.p.y += 0.9 * dt;
    n.p.x += n.vx * dt;
    const v = n.p.clone().project(cam);
    if (n.t > 0.9 || v.z > 1) {
      n.el.remove();
      nums.splice(i, 1);
      continue;
    }
    const s = n.t < 0.08 ? 1.5 - n.t * 6 : 1;
    n.el.style.transform = `translate(${(((v.x + 1) / 2) * W2).toFixed(1)}px,${(((1 - v.y) / 2) * H2).toFixed(1)}px) translate(-50%,-50%) scale(${s})`;
    n.el.style.opacity = String(Math.min(1, (0.9 - n.t) * 3));
  }
  G.hmT -= dt;
  if (G.hmT <= 0) E.hm.classList.remove('on');
}

let fc = 0;
let ft = 0;
export let lastFps = 0;
/** 実際の経過時間で数える(試作は打ち切った dt で数えていたため、遅いときに高めに出ていた) */
export function countFps(dt: number) {
  fc++;
  ft += dt;
  if (ft >= 0.5) {
    lastFps = Math.round(fc / ft);
    set('fps', lastFps);
    fc = 0;
    ft = 0;
  }
}
