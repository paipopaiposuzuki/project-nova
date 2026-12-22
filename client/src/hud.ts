/** 画面表示:照準・命中表示・撃破表示・コンパス・ミニマップ・弾数。試作と同じ。 */
import * as THREE from 'three';
import {
  CRATES,
  DEVICE,
  KNIFE,
  PLAYER,
  ROUND_TIME,
  SHOP,
  SITES,
  WALLS,
  WEAPON_PICKUP_RANGE,
  ammoOf,
  heldKind,
  horizontalSpeed,
  spreadFor,
  type WeaponDef,
} from '@nova/shared';
import { S } from './audio.ts';
import { allies } from './others.ts';
import { cam } from './render.ts';
import { G, curWeapon, loadoutName, player, self, sim, stats, world } from './state.ts';
import { ctx2d, mkCanvas } from './textures.ts';
import { $, rnd } from './util.ts';

const ids = [
  'sl3',
  'sl4',
  'sl5',
  'hpN',
  'arN',
  'hpSeg',
  'arSeg',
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
/** 頭への命中の色(敵の体の黄と見分けられるピンク。style.css の --hs と同じ) */
const HEAD_COLOR = '#ff8ae0';
export function hitFx(d: number, head: boolean, kill: boolean, p: THREE.Vector3 | null) {
  E.hm.style.setProperty('--c', kill ? '#ff4d5e' : head ? HEAD_COLOR : '#ffffff');
  E.hm.classList.remove('on');
  void E.hm.offsetWidth;
  E.hm.classList.add('on');
  G.hmT = 0.16;
  if (p) worldNum(p, String(d), head ? HEAD_COLOR : '#ffffff', head);
  S.hit(head);
}
/** 自分が倒したときの表示 */
export function killBanner(head: boolean) {
  S.kill();
  G.streak = G.playT - G.lastKill < 3 ? G.streak + 1 : 1;
  G.lastKill = G.playT;
  E.banT.textContent = G.streak > 1 ? `${G.streak}連続撃破` : '撃破';
  E.banS.textContent = head ? 'ヘッドショット' : '';
  E.banner.classList.remove('on');
  void E.banner.offsetWidth;
  E.banner.classList.add('on');
}

/** 倒されたときの表示 */
export function deathBanner() {
  E.banT.textContent = '倒されました';
  E.banS.textContent = '次のラウンドまで待機';
  E.banner.classList.remove('on');
  void E.banner.offsetWidth;
  E.banner.classList.add('on');
}

/** 右上の撃破ログ:「倒した人 [武器] ▸ 倒された人」 */
export function feedKill(killer: string, weapon: string, victim: string, head: boolean, mine: boolean) {
  const d = document.createElement('div');
  d.innerHTML = `<span></span><em></em><span></span>${head ? '<svg viewBox="0 0 16 16"><circle cx="8" cy="7" r="5"/><rect x="5" y="11" width="6" height="3"/></svg>' : ''}`;
  d.children[0]!.textContent = killer;
  d.children[1]!.textContent = weapon;
  d.children[2]!.textContent = `▸ ${victim}`;
  if (mine) d.style.borderRightColor = 'var(--cy)';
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
  // 味方だけ表示する(敵は見えている時だけにしたいので、フェーズ5まで出さない)
  g.fillStyle = '#2ee6ff';
  g.shadowColor = '#2ee6ff';
  g.shadowBlur = 8;
  for (const a of allies()) {
    g.beginPath();
    g.arc(mx(a.x), mz(a.z), 6, 0, 7);
    g.fill();
  }
  // 装置:設置されたものは全員に、落ちているものは攻撃側にだけ見える
  const d = world.device;
  if (d && (d.status === 'planted' || (d.status === 'dropped' && self.team === 'attack'))) {
    const on = d.status !== 'planted' || Math.sin(G.time * 8) > 0;
    g.fillStyle = on ? '#ff8a2a' : '#7a3a10';
    g.shadowColor = '#ff8a2a';
    g.fillRect(mx(d.x) - 7, mz(d.z) - 7, 14, 14);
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
  const s = sim();
  return spreadFor(w, {
    speed: horizontalSpeed(s),
    ground: s.ground,
    crouch: s.cr,
    scoped: s.scoped,
    spray: s.spray,
  });
}

let tickKey = '';
export function hud() {
  const s = sim();
  const kind = heldKind(s);
  const w = curWeapon();
  // ナイフと投げ物は弾数の代わりに個数を出す
  const n = kind === 'gun' ? ammoOf(s) : kind === 'smoke' ? s.nSmoke : kind === 'flash' ? s.nFlash : 0;
  const max =
    kind === 'gun' ? w.mag : kind === 'smoke' ? SHOP.smoke.max : kind === 'flash' ? SHOP.flash.max : 0;
  set('mag', kind === 'knife' ? '—' : n);
  set('res', kind === 'knife' ? '' : '/ ' + max);
  E.mag.classList.toggle('low', kind === 'gun' && n / max < 0.3);
  const tk = n + '/' + max;
  if (tk !== tickKey) {
    tickKey = tk;
    E.ticks.innerHTML = Array.from({ length: max }, (_, i) => `<i${i < n ? '' : ' class="e"'}></i>`).join('');
  }
  set('rl', kind !== 'gun' ? '' : s.reloading > 0 ? 'リロード中' : n === 0 ? 'R でリロード' : '');
  E.rlfill.style.width = s.reloading > 0 ? ((1 - s.reloading / w.reload) * 100).toFixed(1) + '%' : '0';
  set('sl1', s.w1 >= 0 ? '1 ' + loadoutName(1) : '');
  set('sl2', '2 ' + loadoutName(2));
  set('sl3', '3 ' + KNIFE.name);
  set('sl4', s.nSmoke > 0 ? '4 スモーク' : '');
  set('sl5', s.nFlash > 0 ? `5 フラッシュ ×${s.nFlash}` : '');
  E.sl1.classList.toggle('on', s.cur === 1);
  E.sl2.classList.toggle('on', s.cur === 2);
  E.sl3.classList.toggle('on', s.cur === 3);
  E.sl4.classList.toggle('on', s.cur === 4);
  E.sl5.classList.toggle('on', s.cur === 5);
  set('hpN', self.hp);
  set('arN', self.armor);
  E.hpSeg.style.width = (self.hp / PLAYER.maxHp) * 100 + '%';
  E.arSeg.style.width = (self.armor / PLAYER.maxArmor) * 100 + '%';
  set('sShots', stats.shots);
  set('sAcc', stats.shots ? Math.round((stats.hits / stats.shots) * 100) + '%' : '-');
  set('sHs', stats.hits ? Math.round((stats.heads / stats.hits) * 100) + '%' : '-');
  set('sKills', stats.kills);
  const spread = kind === 'gun' ? currentSpread(w) : 0.004;
  const px = (Math.tan(spread) * (innerHeight / 2)) / Math.tan((cam.fov * Math.PI) / 360);
  E.ch.style.setProperty('--g', (3 + Math.min(px, 140)).toFixed(1) + 'px');
  E.ch.style.display = s.scoped || !self.alive ? 'none' : '';
  E.scope.style.display = s.scoped && self.alive ? 'block' : 'none';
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

/* ---------- ラウンドの表示(フェーズ3) ---------- */
const R = Object.fromEntries(
  [
    'rnd',
    'scU',
    'scE',
    'rndN',
    'phL',
    'phT',
    'act',
    'actL',
    'actF',
    'hint',
    'rend',
    'rendT',
    'rendS',
    'moneyRow',
    'money',
  ].map((id) => [id, $(id)]),
) as Record<string, HTMLElement & { _v?: string }>;
const setR = (id: string, v: string) => {
  const e = R[id]!;
  if (e._v !== v) {
    e._v = v;
    e.textContent = v;
  }
};
const setHtml = (id: string, v: string) => {
  const e = R[id]!;
  if (e._v !== v) {
    e._v = v;
    e.innerHTML = v;
  }
};
const mmss = (t: number) => {
  const s = Math.ceil(Math.max(0, t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const PHASE: Record<string, string> = {
  waiting: '待機中',
  buy: '購入',
  combat: '戦闘',
  end: 'ラウンド終了',
  matchEnd: '試合終了',
};
const REASON: Record<string, [string, string]> = {
  // [勝ったとき, 負けたとき]
  eliminated: ['敵を全滅させた', '全滅した'],
  detonated: ['装置が爆発した', '装置が爆発した'],
  defused: ['装置を解除した', '装置を解除された'],
  timeout: ['時間切れ', '時間切れ'],
};

/** 落ちている武器のうち、拾える距離にあるもの */
function dropNearby(): boolean {
  const v = self.view;
  for (const d of world.drops.values())
    if (Math.hypot(d.x - v.x, d.z - v.z) < WEAPON_PICKUP_RANGE) return true;
  return false;
}

export function roundHud() {
  const r = world.round;
  R.rnd!.hidden = !r || r.phase === 'waiting';
  R.moneyRow!.hidden = !world.online;
  setR('money', self.money.toLocaleString());
  const d = world.device;
  const planted = d?.status === 'planted';
  if (r) {
    const mine = world.group === 0 ? r.score0 : r.score1;
    const theirs = world.group === 0 ? r.score1 : r.score0;
    setR('scU', String(mine));
    setR('scE', String(theirs));
    setR('rndN', `ラウンド ${r.num}`);
    setR('phL', planted && r.phase === 'combat' ? '装置' : (PHASE[r.phase] ?? ''));
    setR('phT', mmss(planted && r.phase === 'combat' ? d!.timeLeft : r.timeLeft));
    R.rnd!.classList.toggle('planted', planted && r.phase === 'combat');
    // ラウンドと試合の結果
    const showEnd = r.phase === 'end' || r.phase === 'matchEnd';
    R.rend!.hidden = !showEnd;
    if (showEnd) {
      if (r.phase === 'matchEnd') {
        const won = r.matchWinner === world.group;
        setR('rendT', won ? '試合に勝利' : '試合に敗北');
        setR('rendS', `${mine} - ${theirs} ・ 次の試合まで ${Math.ceil(r.timeLeft)}秒`);
        R.rend!.classList.toggle('lose', !won);
      } else {
        const won = r.winner === self.team;
        setR('rendT', won ? 'ラウンド勝利' : 'ラウンド敗北');
        setR('rendS', (REASON[r.reason] ?? ['', ''])[won ? 0 : 1]);
        R.rend!.classList.toggle('lose', !won);
      }
    }
  } else R.rend!.hidden = true;
  // 設置・解除の進み具合
  R.act!.hidden = !self.actKind;
  if (self.actKind) {
    const total = self.actKind === 1 ? ROUND_TIME.plant : ROUND_TIME.defuse;
    setR('actL', `${self.actKind === 1 ? '設置中' : '解除中'} ${Math.max(0, total - self.act).toFixed(1)}秒`);
    R.actF!.style.width = Math.min(100, (self.act / total) * 100).toFixed(1) + '%';
  }
  // 操作の案内
  let hint = '';
  const v = self.view;
  if (world.online && !self.alive) hint = '倒されました ・ 次のラウンドまで待機';
  else if (r?.phase === 'buy') hint = '<kbd>B</kbd> 購入 ・ 出現位置のまわりで買える';
  else if (self.hasDevice && r?.phase === 'combat')
    hint = siteAt(v.x, v.z) ? '<kbd>F</kbd> 長押しで装置を設置' : '装置を持っています ・ 設置場所(A / B)へ';
  else if (planted && self.team === 'defense' && Math.hypot(d!.x - v.x, d!.z - v.z) <= DEVICE.defuseRange)
    hint = '<kbd>F</kbd> 長押しで解除';
  else if (dropNearby()) hint = '<kbd>E</kbd> 拾う ・ <kbd>G</kbd> 捨てる';
  setHtml('hint', hint);
}

function siteAt(x: number, z: number) {
  const inS = (s: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
    x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ;
  return inS(SITES.A) || inS(SITES.B);
}
