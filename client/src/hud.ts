/** 画面表示。戦闘中いつも出るのは、得点・時間・地図・体力・アーマー・武器名・弾数・照準だけ。ほかは必要なときだけ出す。 */
import * as THREE from 'three';
import {
  CRATES,
  DEVICE,
  GRENADES,
  KNIFE,
  KNIFE_INDEX,
  MARK,
  ROUND_TIME,
  SHOP,
  SITES,
  TERMINAL,
  TERMINAL_POS,
  siteAt,
  WALLS,
  WEAPONS,
  WEAPON_PICKUP_RANGE,
  ammoOf,
  defuseKept,
  heldKind,
  horizontalSpeed,
  screenAngle,
  spreadFor,
  weaponAt,
  type DeathMsg,
  type TerminalMsg,
  type HurtMsg,
  type MarkMsg,
  type WeaponDef,
} from '@nova/shared';
import { S } from './audio.ts';
import { allies } from './others.ts';
import { cam } from './render.ts';
import { G, curWeapon, loadoutName, player, self, sim, world } from './state.ts';
import { FONT, ctx2d, drawWithFont, mkCanvas } from './textures.ts';
import { $, rnd } from './util.ts';

const ids = [
  'sl1', 'sl2', 'sl3', 'sl4', 'sl5', 'slots', 'vit', 'gun', 'hpN', 'arN', 'hm', 'wname', 'mag', 'res', 'rl', 'fps',
  'ch', 'scope', 'feed', 'nums', 'banner', 'banT', 'banS',
] as const; // prettier-ignore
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

/* ---------- 撃たれた方向 ---------- */
const HURT_SEC = 1;
const hurts: { el: SVGSVGElement; dir: number; t: number }[] = [];
/** 撃たれた:方向の弧と音。同じ方向から続けて撃たれたら、出ている弧を延ばす */
export function showHurt(m: HurtMsg) {
  S.hurt();
  const same = hurts.find((h) => Math.abs(screenAngle(h.dir, m.dir)) < 0.35);
  if (same) {
    same.dir = m.dir;
    same.t = 0;
    return;
  }
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '-130 -130 260 260');
  // 半径120、上を中心に左右18度の弧
  const [x, y] = [120 * Math.sin(Math.PI / 10), -120 * Math.cos(Math.PI / 10)];
  const arc = `<path d="M${-x} ${y}A120 120 0 0 1 ${x} ${y}"/>`;
  el.innerHTML = arc + arc;
  $('hurt').appendChild(el);
  hurts.push({ el, dir: m.dir, t: 0 });
}
/** 向きを変えても、撃たれた方向を指し続ける */
function updateHurts(dt: number) {
  // 味方の目線で観戦している間は、向きが合わないので出さない
  $('hurt').hidden = !$('spec').hidden;
  for (let i = hurts.length - 1; i >= 0; i--) {
    const h = hurts[i]!;
    h.t += dt;
    if (h.t > HURT_SEC) {
      h.el.remove();
      hurts.splice(i, 1);
      continue;
    }
    h.el.style.transform = `rotate(${screenAngle(player.yaw, h.dir).toFixed(3)}rad)`;
    h.el.style.opacity = String(Math.min(1, (HURT_SEC - h.t) * 3));
  }
}

/* ---------- 味方の合図 ---------- */
const marks = new Map<string, { m: MarkMsg; el: HTMLDivElement; end: number }>();
export function clearMarks() {
  for (const k of marks.values()) k.el.remove();
  marks.clear();
}
/** 合図が届いた:画面と地図に印を出し、音を鳴らす */
export function showMark(m: MarkMsg) {
  marks.get(m.id)?.el.remove();
  const el = document.createElement('div');
  el.className = m.kind;
  el.append(m.kind === 'enemy' ? '敵' : 'ここ', document.createElement('i'));
  $('marks').appendChild(el);
  marks.set(m.id, { m, el, end: performance.now() + MARK.life * 1000 });
  S.mark(m.kind === 'enemy');
}
function updateMarks() {
  const [W, H] = [innerWidth, innerHeight];
  for (const [id, k] of marks) {
    if (performance.now() >= k.end) {
      k.el.remove();
      marks.delete(id);
      continue;
    }
    const v = new THREE.Vector3(k.m.x, k.m.y, k.m.z).applyMatrix4(cam.matrixWorldInverse);
    const behind = v.z > 0;
    v.applyMatrix4(cam.projectionMatrix);
    // 後ろにあるときは、左右を合わせて画面の端に出す
    const x = behind ? (v.x < 0 ? 2 : -2) : v.x;
    const y = behind ? 0 : v.y;
    const px = Math.min(W - 40, Math.max(40, ((x + 1) / 2) * W));
    const py = Math.min(H - 150, Math.max(110, ((1 - y) / 2) * H));
    // ひし形の中心が、指した場所に来るようにする
    k.el.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-75%)`;
  }
}

/* ---------- 倒された理由 ---------- */
/** 倒された瞬間の相手の位置を、地図に出す秒数 */
const KILLER_MARK_SEC = 3;
let killerMark: { x: number; z: number; until: number } | null = null;
/** 倒された:相手・武器・頭か胴か・距離・残り体力を、次のラウンドまで出す */
export function showDeath(m: DeathMsg) {
  const id = weaponAt(m.w);
  const weapon = m.w === KNIFE_INDEX ? KNIFE.name : id ? WEAPONS[id].name : '';
  $('deathN').textContent = m.name;
  $('deathS').textContent =
    `${weapon} ・ ${m.head ? '頭' : '胴'} ・ ${Math.round(m.dist)}m ・ 残り体力 ${m.hp}`;
  $('death').hidden = false;
  E.banner.classList.remove('on');
  killerMark = { x: m.x, z: m.z, until: G.time + KILLER_MARK_SEC };
}
/** 次のラウンドで生き返ったとき、部屋を出たときに消す */
export function clearDeath() {
  $('death').hidden = true;
  killerMark = null;
}

/* ---------- 中央の端末 ---------- */
/** 起動した瞬間の敵の位置(地図に数秒だけ出す)。次のラウンドには持ち越さない */
let scan: { at: [number, number][]; until: number; round: number } | null = null;
/** 端末が起動した:音と、右上の知らせ。自分のチームなら、敵の位置を地図に出す */
export function showScan(m: TerminalMsg) {
  S.terminal(m.ally);
  if (m.ally) scan = { at: m.at, until: G.time + TERMINAL.show, round: world.round?.num ?? 0 };
  const d = document.createElement('div');
  const who = document.createElement('span');
  who.textContent = m.ally ? '味方' : '敵';
  who.className = m.ally ? 'al' : 'en';
  d.append(who, m.ally ? 'が端末を起動。敵の位置を地図に表示' : 'が端末を起動。位置を知られた');
  E.feed.prepend(d);
  setTimeout(() => d.remove(), 4000);
}

/** 倒されたときの表示 */
export function deathBanner() {
  E.banT.textContent = '倒されました';
  E.banS.textContent = '次のラウンドまで待機';
  E.banner.classList.remove('on');
  void E.banner.offsetWidth;
  E.banner.classList.add('on');
}

/** 右上の撃破ログ:「倒した人 武器 倒された人」。味方はシアン、敵は黄、自分は太字 */
export function feedKill(
  killer: { name: string; me: boolean },
  weapon: string,
  victim: { name: string; me: boolean },
  head: boolean,
  killerIsAlly: boolean,
) {
  const d = document.createElement('div');
  const add = (tag: string, text: string, cls = '') => {
    const e = document.createElement(tag);
    e.textContent = text;
    e.className = cls;
    d.appendChild(e);
  };
  add('span', killer.name, (killerIsAlly ? 'al' : 'en') + (killer.me ? ' me' : ''));
  add('em', weapon);
  if (head) add('i', '頭');
  add('span', victim.name, (killerIsAlly ? 'en' : 'al') + (victim.me ? ' me' : ''));
  E.feed.prepend(d);
  while (E.feed.children.length > 5) E.feed.lastChild!.remove();
  setTimeout(() => d.remove(), 4000);
}

// ミニマップ(動かない部分は一度だけ描く)
const MS = 6;
const mx = (x: number) => (x + 30) * MS;
const mz = (z: number) => (z + 30) * MS;
const mmStatic = mkCanvas(360);
drawWithFont('AB', () => {
  const g = ctx2d(mmStatic);
  g.clearRect(0, 0, 360, 360);
  g.fillStyle = 'rgba(8,14,30,.85)';
  g.fillRect(0, 0, 360, 360);
  for (const [s, c] of [
    [SITES.A, 'rgba(46,230,255,.22)'],
    [SITES.B, 'rgba(255,58,168,.22)'],
  ] as const) {
    g.fillStyle = c;
    g.fillRect(mx(s.cx - 5), mz(-20), 60, 72);
  }
  g.fillStyle = '#5b6a8c';
  for (const [x1, z1, x2, z2] of WALLS) g.fillRect(mx(x1), mz(z1), (x2 - x1) * MS, (z2 - z1) * MS);
  g.fillStyle = 'rgba(150,165,200,.45)';
  for (const [x, z, sx, sz, , y0] of CRATES)
    if (!y0) g.fillRect(mx(x - sx / 2), mz(z - sz / 2), sx * MS, sz * MS);
  g.font = `600 32px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#5ff0ff';
  g.fillText('A', mx(SITES.A.cx), mz(SITES.A.cz));
  g.fillStyle = '#ff6ac0';
  g.fillText('B', mx(SITES.B.cx), mz(SITES.B.cz));
});
export function drawMinimap() {
  const g = ctx2d(mmc);
  g.clearRect(0, 0, 360, 360);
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
  // 味方の合図(ひし形)
  for (const { m } of marks.values()) {
    const [x, z] = [mx(m.x), mz(m.z)];
    g.beginPath();
    g.moveTo(x, z - 11);
    g.lineTo(x + 11, z);
    g.lineTo(x, z + 11);
    g.lineTo(x - 11, z);
    g.closePath();
    g.fillStyle = m.kind === 'enemy' ? '#ffd21f' : '#2ee6ff';
    g.strokeStyle = '#000';
    g.lineWidth = 4;
    g.stroke();
    g.fill();
  }
  // 端末で見つけた敵(起動した瞬間の位置)
  if (scan && G.time < scan.until && world.round?.num === scan.round)
    for (const [x, z] of scan.at) {
      g.beginPath();
      g.arc(mx(x), mz(z), 9, 0, 7);
      g.strokeStyle = '#000';
      g.lineWidth = 6;
      g.stroke();
      g.fillStyle = '#ffd21f';
      g.fill();
    }
  // 倒された瞬間の相手の位置(×印)
  if (killerMark && G.time < killerMark.until) {
    const [kx, kz] = [mx(killerMark.x), mz(killerMark.z)];
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(kx - 10, kz - 10 * s);
      g.lineTo(kx + 10, kz + 10 * s);
    }
    g.lineCap = 'round';
    for (const [c, w] of [
      ['#000', 11],
      ['#ffd21f', 6],
    ] as const) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.stroke();
    }
  }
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

let slotKey = '';
let slotUntil = 0;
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
  set(
    'wname',
    kind === 'knife' ? KNIFE.name : kind === 'smoke' || kind === 'flash' ? GRENADES[kind].name : w.name,
  );
  set('rl', kind !== 'gun' ? '' : s.reloading > 0 ? 'リロード中' : n === 0 ? 'R でリロード' : '');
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
  // 武器の一覧は、持ち替えた直後と購入中だけ
  const key = `${s.cur}/${s.w1}/${s.w2}`;
  if (key !== slotKey) {
    slotKey = key;
    slotUntil = G.time + 1.5;
  }
  // 倒されて観戦している間は、自分の体力と武器は出さない
  E.vit.hidden = E.gun.hidden = !self.alive;
  E.slots.hidden = !self.alive || (G.time > slotUntil && world.round?.phase !== 'buy');
  const spread = kind === 'gun' ? currentSpread(w) : 0.004;
  const px = (Math.tan(spread) * (innerHeight / 2)) / Math.tan((cam.fov * Math.PI) / 360);
  E.ch.style.setProperty('--g', (3 + Math.min(px, 140)).toFixed(1) + 'px');
  E.ch.style.display = s.scoped || !self.alive ? 'none' : '';
  E.scope.style.display = s.scoped && self.alive ? 'block' : 'none';
}

/** 浮かぶダメージ数字と命中表示 */
export function updateHudFx(dt: number) {
  updateHurts(dt);
  updateMarks();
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
    'phL',
    'phT',
    'act',
    'actL',
    'actF',
    'actK',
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

const nearTerminal = (v: { x: number; z: number }) =>
  Math.hypot(v.x - TERMINAL_POS.x, v.z - TERMINAL_POS.z) <= TERMINAL.range;
const TERMINAL_HINT: Record<string, () => string> = {
  ready: () => '<kbd>F</kbd> 長押しで、敵の位置を地図に出す',
  closed: () => `端末は戦闘開始${TERMINAL.opens}秒後から使える`,
};

/** 解除中に、保存される所を過ぎていたか(音を1回だけ鳴らす) */
let wasKept = false;

export function roundHud() {
  const r = world.round;
  if (!r || r.phase === 'lobby') clearDeath();
  R.rnd!.hidden = !r || r.phase === 'waiting' || r.phase === 'lobby';
  R.moneyRow!.hidden = r?.phase !== 'buy';
  setR('money', self.money.toLocaleString());
  const d = world.device;
  const planted = d?.status === 'planted';
  if (r) {
    const mine = world.group === 0 ? r.score0 : r.score1;
    const theirs = world.group === 0 ? r.score1 : r.score0;
    setR('scU', String(mine));
    setR('scE', String(theirs));
    setR('phL', planted && r.phase === 'combat' ? '装置' : (PHASE[r.phase] ?? ''));
    setR('phT', mmss(planted && r.phase === 'combat' ? d!.timeLeft : r.timeLeft));
    R.rnd!.classList.toggle('planted', planted && r.phase === 'combat');
    // ラウンドの結果(試合の結果は board.ts)
    R.rend!.hidden = r.phase !== 'end';
    if (r.phase === 'end') {
      const won = r.winner === self.team;
      setR('rendT', won ? 'ラウンド勝利' : 'ラウンド敗北');
      setR('rendS', (REASON[r.reason] ?? ['', ''])[won ? 0 : 1]);
    }
  } else R.rend!.hidden = true;
  // 設置・解除の進み具合
  R.act!.hidden = !self.actKind;
  if (self.actKind) {
    const defusing = self.actKind === 2;
    const scanning = self.actKind === 3;
    const total = defusing ? ROUND_TIME.defuse : scanning ? TERMINAL.hold : ROUND_TIME.plant;
    const doing = defusing ? '解除中' : scanning ? '起動中' : '設置中';
    const kept = defusing && defuseKept(self.act) > 0;
    setR('actL', `${doing} ${Math.max(0, total - self.act).toFixed(1)}秒${kept ? '(保存済み)' : ''}`);
    // 保存される所の目印
    const keep = defusing ? defuseKept(ROUND_TIME.defuse) : 0;
    R.actK!.hidden = !keep;
    R.actK!.style.left = `${(keep / total) * 100}%`;
    if (kept && !wasKept) S.kept();
    wasKept = kept;
    R.actF!.style.width = Math.min(100, (self.act / total) * 100).toFixed(1) + '%';
  }
  // 操作の案内
  let hint = '';
  const v = self.view;
  // 観戦できる味方がいるときは、代わりに「観戦中」を出す
  if (self.actKind || r?.phase === 'matchEnd') hint = '';
  else if (world.online && !self.alive) hint = $('spec').hidden ? '次のラウンドまで待機' : '';
  else if (r?.phase === 'buy') hint = '<kbd>B</kbd> 購入';
  else if (!world.online)
    hint = self.hasDevice && siteAt(v.x, v.z) && $('guide').hidden ? '<kbd>F</kbd> 長押しで設置' : '';
  else if (r?.phase === 'combat' && TERMINAL_HINT[r.terminal] && nearTerminal(v))
    hint = TERMINAL_HINT[r.terminal]!();
  else if (self.hasDevice && r?.phase === 'combat')
    // 装置を持っていることは、戦闘の始めの6秒だけ知らせる
    hint = siteAt(v.x, v.z)
      ? '<kbd>F</kbd> 長押しで設置'
      : r.timeLeft > ROUND_TIME.combat - 6
        ? '装置を A か B へ運ぶ'
        : '';
  else if (planted && self.team === 'defense' && Math.hypot(d!.x - v.x, d!.z - v.z) <= DEVICE.defuseRange)
    hint = `<kbd>F</kbd> 長押しで解除${self.act > 0 ? `(残り${(ROUND_TIME.defuse - self.act).toFixed(1)}秒)` : ''}`;
  else if (dropNearby()) hint = '<kbd>E</kbd> 拾う';
  setHtml('hint', hint);
}
