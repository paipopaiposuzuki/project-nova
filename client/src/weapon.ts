/**
 * 射撃と動きの演出。計算(弾数・連射・リロード・反動・弾道)は shared の stepPlayer が行い、
 * ここは1刻みの結果を見て、音・弾道・手元の反動などを出す(試作の fire / weaponUpdate の演出部分)。
 */
import * as THREE from 'three';
import {
  KNIFE,
  KNIFE_INDEX,
  MOVE_DT,
  WEAPONS,
  horizontalSpeed,
  tracePellet,
  weaponAt,
  type HitMsg,
  type KillMsg,
  type NadeMsg,
  type SwingMsg,
  type PlayerSimState,
  type ShotMsg,
  type StepEvents,
} from '@nova/shared';
import { S, at } from './audio.ts';
import { decal, sparks, sprite, tracer } from './fx.ts';
import { feedKill, hitFx, killBanner } from './hud.ts';
import { isAlly, remoteKilled, remoteMuzzle, remoteName, remoteTargets } from './others.ts';
import { cam } from './render.ts';
import { G, self, stats } from './state.ts';
import { glow } from './textures.ts';
import { HDR, V3 } from './util.ts';
import { onFireVM } from './viewmodel.ts';

/** 自分の1刻みの結果を演出する(巻き戻しの再計算では呼ばない) */
export function presentLocalStep(ev: StepEvents, s: PlayerSimState) {
  if (ev.landed) {
    S.land();
    G.shake += 0.01;
  }
  const hs = horizontalSpeed(s);
  if (s.ground && hs > 4.5) {
    G.stepD += hs * MOVE_DT;
    if (G.stepD > 2.3) {
      G.stepD = 0;
      S.step();
    }
  } else G.stepD = 1.6;
  if (ev.swapped) S.swap();
  if (ev.reloadStarted) S.click(1800);
  if (ev.reloadStage === 1) S.click(2200);
  if (ev.reloadStage === 2) S.click(3200);
  if (ev.reloadStage === 3) {
    S.click(1500);
    S.click(2600, 0.07);
  }
  if (ev.scopeToggled) S.scope();
  if (ev.swing) {
    G.fireT = 0;
    S.swing();
  }
  if (ev.thrown) {
    G.throwT = 0.35;
    S.toss();
  }
  if (ev.shot) {
    const w = WEAPONS[ev.shot.weapon];
    stats.shots++;
    cam.updateMatrixWorld();
    const mz = V3(0.17, -0.13, -0.9).applyMatrix4(cam.matrixWorld);
    const targets = remoteTargets();
    ev.shot.dirs.forEach((d, i) => {
      const r = tracePellet(ev.shot!.origin, d, targets);
      const end = V3(
        ev.shot!.origin.x + d.x * r.t,
        ev.shot!.origin.y + d.y * r.t,
        ev.shot!.origin.z + d.z * r.t,
      );
      if (i < 4) tracer(mz, end);
      if (r.normal) impact(end, V3(r.normal.x, r.normal.y, r.normal.z));
    });
    G.shake += w.shake;
    G.fovKick += w.slot === 1 && !w.auto ? 1.2 : 0.25;
    G.vmKick = 1;
    G.flashT = 0.05;
    G.fireT = 0;
    onFireVM();
    S.shot(w);
  }
}

/** 壁や床への着弾(試作と同じ:弾痕・火花・光) */
function impact(p: THREE.Vector3, n: THREE.Vector3) {
  decal(p, n);
  sparks.emit(p.clone().addScaledVector(n, 0.02), 6, HDR(1.2, 3, 4), 3, n, 0.3);
  sprite(p.clone().addScaledVector(n, 0.03), glow, HDR(2, 3.5, 4), 0.35, 0.12);
}

/** 他の人の射撃を受け取った数(自動テスト用) */
export const remoteShotCount = { n: 0 };

/** 他の人が撃った:弾道と音(遠いほど小さく) */
export function presentRemoteShot(m: ShotMsg) {
  remoteShotCount.n++;
  const id = weaponAt(m.w);
  if (!id) return;
  const from = remoteMuzzle(m.id) ?? V3(...m.o);
  for (const e of m.e) {
    const end = V3(...e);
    tracer(from, end);
    sparks.emit(end, 4, HDR(1.2, 3, 4), 2.5, null, 0.3);
  }
  at(from, 12, () => S.shot(WEAPONS[id]));
}

/** 他の人がナイフを振った */
export function presentRemoteSwing(m: SwingMsg) {
  const p = remoteMuzzle(m.id);
  if (p) at(p, 8, () => S.swing(m.hit));
}

/** 投げ物の出来事(投げた・跳ねた・スモーク・フラッシュ) */
export function presentNade(m: NadeMsg) {
  const p = V3(m.x, m.y, m.z);
  if (m.e === 'throw') at(p, 10, () => S.toss());
  else if (m.e === 'bounce') at(p, 10, () => S.clink());
  else if (m.e === 'smoke') at(p, 14, () => S.hiss());
  else if (m.e === 'flash') {
    at(p, 18, () => S.bang());
    sprite(p, glow, HDR(6, 6, 5.5), 5, 0.25, 1.6);
    sparks.emit(p, 30, HDR(4, 4, 3.5), 5, null, 1);
  }
}

/** サーバーが命中を確かめた */
export function onHitConfirm(m: HitMsg) {
  stats.hits++;
  if (m.head) stats.heads++;
  hitFx(m.dmg, m.head, m.kill, V3(...m.at));
}

/** 誰かが倒された(全員に届く) */
export function onKillMsg(m: KillMsg, myId: string) {
  const id = weaponAt(m.w);
  const wname = m.w === KNIFE_INDEX ? KNIFE.name : id ? WEAPONS[id].name : '';
  // 見えていない相手は手元にいないので、名前はメッセージのものを使う
  const killer = m.killer === myId ? 'あなた' : m.kn || remoteName(m.killer);
  const victim = m.victim === myId ? 'あなた' : m.vn || remoteName(m.victim);
  feedKill(
    { name: killer, me: m.killer === myId },
    wname,
    { name: victim, me: m.victim === myId },
    m.head,
    m.killer === myId || (m.victim !== myId && isAlly(m.killer)),
  );
  if (m.killer === myId) {
    stats.kills++;
    killBanner(m.head);
  }
  if (m.victim !== myId) remoteKilled(m.victim);
  else {
    self.alive = false;
    G.mouseDown = false;
  }
}
