/**
 * 他プレイヤーの表示。体は訓練ドローンを流用し、攻守に関係なく敵は黄(明るい輪郭つき)、味方はシアン系で塗る。
 * 敵の目と光は試作どおりオレンジ、味方の目はシアン。位置は約100ms遅らせて補間した値。
 */
import * as THREE from 'three';
import { heldItem, type ItemId, type ShotTarget, type WeaponSimState } from '@nova/shared';
import { armorBase, buildDroneBody, eyeBase, shatter } from './drones.ts';
import { sparks } from './fx.ts';
import { scene } from './render.ts';
import { self } from './state.ts';
import { HDR } from './util.ts';
import { buildItem } from './viewmodel.ts';

/** サーバーの PlayerState(クライアント側の写し)のうち表示に使うもの */
export interface RemoteState {
  name: string;
  team: string;
  alive: boolean;
  w1: number;
  w2: number;
  cur: number;
  isBot?: boolean;
  group?: number;
}

/** 補間した値を読む関数(Predict.value) */
export type ValueFn = (st: RemoteState, field: 'x' | 'y' | 'z' | 'cr' | 'yaw' | 'pitch') => number;

interface Remote {
  id: string;
  st: RemoteState;
  root: THREE.Group;
  body: THREE.Group;
  aim: THREE.Group;
  gun: THREE.Group | null;
  gunId: ItemId | null;
  /** 足音用:前の位置と歩いた距離 */
  last: THREE.Vector3;
  stepD: number;
  armor: THREE.MeshStandardMaterial;
  eye: THREE.MeshBasicMaterial;
  outlines: THREE.Mesh[];
  team: string;
  wasAlive: boolean;
  spawn: number;
  pos: THREE.Vector3;
  cr: number;
  yaw: number;
}

/** 体の色と、ほのかな光(暗い場所でも色で見分けられるように) */
const ENEMY = { armor: 0xffd21f, glow: 0xffd21f, intensity: 0.6 } as const;
const ALLY = { armor: 0x2f8fa8, glow: 0x1fb8d8, intensity: 0.35 } as const;
const ENEMY_EYE = HDR(4, 1.3, 0.25);
const ALLY_EYE = HDR(0.3, 2.4, 3.2);

const remotes = new Map<string, Remote>();

function paint(r: Remote) {
  r.team = r.st.team;
  const ally = r.team === self.team;
  const c = ally ? ALLY : ENEMY;
  r.armor.color.setHex(c.armor);
  r.armor.emissive.setHex(c.glow);
  r.armor.emissiveIntensity = c.intensity;
  r.eye.color.copy(ally ? ALLY_EYE : ENEMY_EYE);
  for (const o of r.outlines) o.visible = !ally;
}

export function addRemote(id: string, st: RemoteState) {
  const root = new THREE.Group();
  const armor = armorBase.clone();
  const eye = eyeBase.clone();
  const { body, outlines } = buildDroneBody(armor, eye);
  root.add(body);
  const aim = new THREE.Group();
  aim.position.set(-0.2, 1.22, 0.05);
  root.add(aim);
  scene.add(root);
  const r: Remote = {
    id,
    st,
    root,
    body,
    aim,
    gun: null,
    gunId: null,
    last: new THREE.Vector3(),
    stepD: 0,
    armor,
    eye,
    outlines,
    team: '',
    wasAlive: st.alive,
    spawn: 0,
    pos: new THREE.Vector3(),
    cr: 0,
    yaw: 0,
  };
  paint(r);
  remotes.set(id, r);
}

export function removeRemote(id: string) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.root);
  remotes.delete(id);
}

export function clearRemotes() {
  for (const id of [...remotes.keys()]) removeRemote(id);
}

/** 倒された:体を砕いて隠す */
export function remoteKilled(id: string) {
  const r = remotes.get(id);
  if (!r || !r.root.visible) return;
  shatter(r.body, r.root);
  r.root.visible = false;
}

function setGun(r: Remote, id: ItemId | null) {
  if (r.gunId === id) return;
  if (r.gun) {
    r.aim.remove(r.gun);
    r.gun.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }
  r.gunId = id;
  r.gun = null;
  if (!id) return;
  const g = buildItem(id).g;
  g.rotation.y = Math.PI;
  g.position.set(0, -0.08, 0.22);
  r.aim.add(g);
  r.gun = g;
}

export function updateRemotes(dt: number, time: number, value: ValueFn) {
  for (const r of remotes.values()) {
    if (r.team !== r.st.team) paint(r);
    if (!r.st.alive) {
      r.root.visible = false;
      r.wasAlive = false;
      continue;
    }
    if (!r.wasAlive) {
      r.wasAlive = true;
      r.spawn = 0.6;
      r.root.visible = true;
    }
    r.pos.set(value(r.st, 'x'), value(r.st, 'y'), value(r.st, 'z'));
    r.cr = value(r.st, 'cr');
    r.yaw = value(r.st, 'yaw');
    r.root.position.copy(r.pos);
    r.root.rotation.y = r.yaw + Math.PI;
    r.aim.rotation.x = -value(r.st, 'pitch');
    r.aim.position.y = 1.22 - 0.45 * r.cr;
    const crouch = 1 - 0.27 * r.cr;
    r.body.position.y = 0.08 + Math.sin(time * 2.4 + r.pos.x) * 0.02;
    if (r.spawn > 0) {
      if (r.spawn === 0.6) sparks.emit(r.pos.clone().setY(r.pos.y + 1), 30, HDR(0.4, 2.5, 3.5), 2, null, 1.5);
      r.spawn = Math.max(0, r.spawn - dt);
      const k = 1 - r.spawn / 0.6;
      r.body.scale.set(1, crouch * Math.max(0.01, 1 - (1 - k) ** 3), 1);
    } else r.body.scale.set(1, crouch, 1);
    setGun(r, heldItem(r.st as unknown as WeaponSimState));
    // 他の人の足音はサーバーから届く(見えていない相手の分も。session.ts)
    if (r.id === hiddenId) r.root.visible = false;
  }
}

/** 観戦中の相手の体は隠す(カメラが体の中に入るため) */
let hiddenId = '';
export function hideRemote(id: string) {
  hiddenId = id;
}

/** 観戦用:その人の今見えている目の位置と向き */
export function remoteEye(
  id: string,
): { x: number; y: number; z: number; yaw: number; pitch: number } | null {
  const r = remotes.get(id);
  if (!r || !r.st.alive) return null;
  return { x: r.pos.x, y: r.pos.y + 1.62 - 0.5 * r.cr, z: r.pos.z, yaw: r.yaw, pitch: -r.aim.rotation.x };
}

/** 生きている味方の一覧(観戦の切り替え用) */
export function aliveAllies(): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const r of remotes.values())
    if (r.st.alive && r.st.team === self.team) out.push({ id: r.id, name: r.st.name });
  return out;
}

/** 予測の弾道用:見えている位置の相手 */
export function remoteTargets(): ShotTarget[] {
  const out: ShotTarget[] = [];
  for (const r of remotes.values())
    if (r.st.alive && r.root.visible)
      out.push({ id: r.id, feet: { x: r.pos.x, y: r.pos.y, z: r.pos.z }, cr: r.cr });
  return out;
}

/** 他プレイヤーの銃口のあたり(弾道の表示用) */
export function remoteMuzzle(id: string): THREE.Vector3 | null {
  const r = remotes.get(id);
  if (!r || !r.root.visible) return null;
  r.root.updateMatrixWorld(true);
  return r.aim.localToWorld(new THREE.Vector3(0, 0, 0.9));
}

/** 味方か(味方はいつも届いているので、手元にいない人は敵) */
export const isAlly = (id: string) => remotes.get(id)?.st.team === self.team;
export const remoteName = (id: string) => remotes.get(id)?.st.name ?? '?';

/** ミニマップ用:味方の位置 */
export function allies(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const r of remotes.values())
    if (r.st.alive && r.st.team === self.team) out.push({ x: r.pos.x, z: r.pos.z });
  return out;
}

/** 自分のチームが変わったら色を塗り直す */
export function repaintAll() {
  for (const r of remotes.values()) paint(r);
}
