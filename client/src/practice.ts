/** 練習場:的・装置・案内を画面につなぐ。計算は practiceSim.ts。サーバーにつながっていない間だけ動く。 */
import {
  KNIFE,
  WEAPONS,
  damageFor,
  sumDamage,
  tracePellet,
  type PlayerCommand,
  type PlayerSimState,
  type ShotTarget,
  type StepEvents,
} from '@nova/shared';
import { S } from './audio.ts';
import { hitFx } from './hud.ts';
import { addRemote, remoteKilled, removeRemote, updateRemotes, type ValueFn } from './others.ts';
import {
  GUIDE_MOVE,
  Guide,
  createDevice,
  createTargets,
  hitTarget,
  tickDevice,
  tickTargets,
  type GuideId,
  type Target,
} from './practiceSim.ts';
import { G, newSim, player, self, world } from './state.ts';
import { $, V3, store } from './util.ts';

let targets: Target[] = [];
let device = createDevice();
let walked = 0;
const guide = new Guide(store.get('guideDone', false));

const value: ValueFn = (st, f) => (st as Target)[f];

/** 練習場を始める(最初に開いたとき、部屋を出たとき) */
export function startPractice() {
  stopPractice();
  targets = createTargets();
  for (const t of targets) addRemote(t.id, t);
  Object.assign(self, {
    alive: true,
    hp: 100,
    armor: 0,
    money: 0,
    blind: 0,
    team: 'attack',
    hasDevice: true,
  });
  self.sim = newSim();
  player.yaw = player.pitch = 0;
  world.round = null;
  world.device = null;
}

/** 部屋に入る前に片づける */
export function stopPractice() {
  for (const t of targets) removeRemote(t.id);
  targets = [];
  device = createDevice();
  world.device = null;
  Object.assign(self, { act: 0, actKind: 0, hasDevice: false });
}

function guideDone(id: GuideId) {
  if (guide.finished) return;
  guide.done(id);
  if (guide.finished) store.set('guideDone', true);
}
export function skipGuide() {
  if (world.online || guide.finished) return;
  guide.skip();
  store.set('guideDone', true);
}
export const practiceBought = () => guideDone('buy');

/** 的に当たったときの表示とダメージ */
function hit(id: string, dmg: number, head: boolean, at: { x: number; y: number; z: number }) {
  const t = targets.find((o) => o.id === id);
  if (!t) return;
  const kill = hitTarget(t, dmg);
  hitFx(dmg, head, kill, V3(at.x, at.y, at.z));
  if (!kill) return;
  S.kill();
  remoteKilled(id);
  guideDone('shoot');
}

/** 自分の1刻みの結果から、的への命中・設置・案内を進める */
export function practiceStep(ev: StepEvents, c: PlayerCommand, s: PlayerSimState, dt: number) {
  const list = (): ShotTarget[] =>
    targets.filter((t) => t.alive).map((t) => ({ id: t.id, feet: { x: t.x, y: t.y, z: t.z }, cr: 0 }));
  if (ev.shot) {
    const { origin: o, dirs, weapon } = ev.shot;
    const results = dirs.map((d) => tracePellet(o, d, list()));
    for (const [id, h] of sumDamage(results, (part, dist) => damageFor(WEAPONS[weapon], part, dist))) {
      const i = results.findIndex((r) => r.target?.id === id);
      const [d, t] = [dirs[i]!, results[i]!.t];
      hit(id, h.dmg, h.head, { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t });
    }
  }
  if (ev.swing) {
    const { origin: o, dir: d } = ev.swing;
    const r = tracePellet(o, d, list(), KNIFE.range);
    if (r.target) {
      const head = r.target.part === 'head';
      const at = { x: o.x + d.x * r.t, y: o.y + d.y * r.t, z: o.z + d.z * r.t };
      hit(r.target.id, head ? KNIFE.head : KNIFE.body, head, at);
    }
  }
  if (tickDevice(device, s, c.use, dt)) guideDone('plant');
  world.device = device.planted ? { ...device.planted, carrier: '' } : null;
  self.act = device.act;
  self.actKind = device.act > 0 ? 1 : 0;
  self.hasDevice = !device.planted;
  walked += Math.hypot(s.vx, s.vz) * dt;
  if (walked > GUIDE_MOVE) guideDone('move');
}

/** 毎フレーム:的を動かす(ホームを見ている間も動く) */
export function updatePractice(dt: number, time: number) {
  tickTargets(targets, dt, time);
  updateRemotes(dt, time, value);
}

/** 自動テスト用:今立っている的 */
export const aliveTargets = () => targets.filter((t) => t.alive);

let shown: string | null = '';
/** 案内の表示(遊んでいる間だけ) */
export function updateGuide() {
  const text = world.online || !G.locked ? null : guide.text;
  if (text === shown) return;
  shown = text;
  $('guide').hidden = !text;
  if (text) $('guideT').innerHTML = text.replace(/\[(.+?)\]/g, '<kbd>$1</kbd>');
}
