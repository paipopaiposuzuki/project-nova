/**
 * 試作の訓練ドローンの体。他プレイヤーの体として流用する(当たり判定の形は shared/src/hitbox.ts)。
 */
import * as THREE from 'three';
import { addDebris, ringFx, sparks, sprite } from './fx.ts';
import { outlineSize } from './render.ts';
import { glow } from './textures.ts';
import { HDR, rnd } from './util.ts';
import { kLight } from './world.ts';

// prettier-ignore
export const armorBase = new THREE.MeshStandardMaterial({ color: 0x3a4258, metalness: 0.85, roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 0 });
const jointMat = new THREE.MeshStandardMaterial({ color: 0x0f121a, metalness: 0.6, roughness: 0.55 });
export const eyeBase = new THREE.MeshBasicMaterial({ color: HDR(4, 1.3, 0.25) });
const DG = {
  torus: new THREE.TorusGeometry(0.34, 0.025, 8, 40),
  disc: new THREE.CylinderGeometry(0.24, 0.3, 0.07, 24),
  thigh: new THREE.CapsuleGeometry(0.07, 0.3, 4, 10),
  shin: new THREE.CapsuleGeometry(0.06, 0.28, 4, 10),
  knee: new THREE.SphereGeometry(0.07, 12, 10),
  pelvis: new THREE.BoxGeometry(0.32, 0.14, 0.2),
  abd: new THREE.CylinderGeometry(0.12, 0.15, 0.16, 14),
  torso: new THREE.BoxGeometry(0.46, 0.42, 0.27),
  plate: new THREE.BoxGeometry(0.36, 0.2, 0.04),
  core: new THREE.CylinderGeometry(0.065, 0.065, 0.03, 20),
  shoulder: new THREE.SphereGeometry(0.11, 14, 12),
  arm: new THREE.CapsuleGeometry(0.055, 0.34, 4, 10),
  hand: new THREE.SphereGeometry(0.055, 10, 8),
  neck: new THREE.CylinderGeometry(0.05, 0.06, 0.09, 10),
  helm: new THREE.SphereGeometry(0.165, 22, 16),
  visor: new THREE.BoxGeometry(0.24, 0.055, 0.05),
  ant: new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6),
  tip: new THREE.SphereGeometry(0.02, 8, 6),
};
/** 輪郭を付ける部品(光る部品と、胸の板・アンテナは除く) */
const OUTLINED = new Set<THREE.BufferGeometry>([
  DG.disc, DG.thigh, DG.shin, DG.knee, DG.pelvis, DG.abd, DG.torso, DG.shoulder, DG.arm, DG.hand, DG.neck, DG.helm,
]); // prettier-ignore
/** 輪郭の色:敵の黄と同系の明るい色(ブルームでにじまない明るさに抑える) */
const OUTLINE_COLOR = HDR(1, 0.82, 0.3);

/**
 * 敵の輪郭:同じ形の裏面だけを、画面上で一定の太さだけ外へ広げて描く。
 * 奥行きは体より0.4m奥にして、体の内側に線が出ない(外形だけになる)ようにする。
 * ふつうの奥行きの判定を受けるので、壁の向こうの輪郭は見えない。
 */
const outlineMat = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });
outlineMat.onBeforeCompile = (sh) => {
  sh.uniforms.outlineSize = outlineSize;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', 'attribute vec3 outDir;\nuniform vec2 outlineSize;\n#include <common>')
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec2 od = normalize((projectionMatrix * vec4(normalMatrix * outDir, 0.0)).xy + 1e-6);
      gl_Position.xy += od * outlineSize * gl_Position.w;
      vec4 back = projectionMatrix * vec4(mvPosition.xy, mvPosition.z - 0.4, 1.0);
      gl_Position.z = back.z / back.w * gl_Position.w;`,
    );
};
/** 広げる向き。箱は面の向きだと角が割れるので、角の方向にする */
function withOutDir(geo: THREE.BufferGeometry) {
  if (geo.attributes.outDir) return geo;
  const p = geo.attributes.position!;
  const out = (geo.attributes.normal as THREE.BufferAttribute).clone();
  if (geo instanceof THREE.BoxGeometry)
    for (let i = 0; i < p.count; i++)
      out.setXYZ(i, Math.sign(p.getX(i)), Math.sign(p.getY(i)), Math.sign(p.getZ(i)));
  geo.setAttribute('outDir', out);
  return geo;
}

/** ドローンの体(見た目だけ)を作る。outlines は輪郭(敵のときだけ見せる) */
export function buildDroneBody(armor: THREE.Material, eye: THREE.Material) {
  const body = new THREE.Group();
  const outlines: THREE.Mesh[] = [];
  const M = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    px: number,
    py: number,
    pz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    m.rotation.set(rx, ry, rz);
    body.add(m);
    if (OUTLINED.has(geo)) {
      const o = new THREE.Mesh(withOutDir(geo), outlineMat);
      m.add(o);
      outlines.push(o);
    }
    return m;
  };
  M(DG.torus, eye, 0, 0.07, 0, Math.PI / 2);
  M(DG.disc, jointMat, 0, 0.1, 0);
  for (const s of [-1, 1]) {
    M(DG.thigh, armor, s * 0.11, 0.64, 0);
    M(DG.knee, jointMat, s * 0.11, 0.45, 0.02);
    M(DG.shin, armor, s * 0.11, 0.27, 0);
    M(DG.shoulder, armor, s * 0.29, 1.29, 0);
    M(DG.arm, armor, s * 0.33, 1.03, 0, 0, 0, s * 0.12);
    M(DG.hand, jointMat, s * 0.36, 0.8, 0);
  }
  M(DG.pelvis, armor, 0, 0.87, 0);
  M(DG.abd, jointMat, 0, 0.97, 0);
  M(DG.torso, armor, 0, 1.15, 0);
  M(DG.plate, jointMat, 0, 1.19, 0.14);
  M(DG.core, eye, 0, 1.19, 0.165, Math.PI / 2);
  M(DG.neck, jointMat, 0, 1.4, 0);
  const helm = M(DG.helm, armor, 0, 1.62, 0);
  helm.scale.set(1, 1.05, 1.05);
  M(DG.visor, eye, 0, 1.63, 0.14);
  M(DG.ant, jointMat, 0.09, 1.82, -0.03);
  M(DG.tip, eye, 0.09, 1.9, -0.03);
  return { body, outlines };
}

/** 体を砕く(倒されたとき) */
export function shatter(body: THREE.Object3D, root: THREE.Object3D) {
  body.updateMatrixWorld(true);
  const c = root.position.clone().setY(root.position.y + 1);
  body.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.material === outlineMat) return;
    const mat = (o.material as THREE.Material).clone();
    mat.transparent = true;
    const m = new THREE.Mesh(o.geometry, mat);
    o.getWorldPosition(m.position);
    o.getWorldQuaternion(m.quaternion);
    o.getWorldScale(m.scale);
    const v = m.position.clone().sub(c).setY(0).normalize().multiplyScalar(rnd(1.5, 4));
    v.y = rnd(2, 5.5);
    addDebris(m, v);
  });
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.8, 1, 48),
    new THREE.MeshBasicMaterial({
      color: HDR(4, 1.4, 0.3),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.copy(root.position).setY(root.position.y + 0.06);
  ringFx(ring, 0.45, 0.3, 9);
  sprite(c, glow, HDR(5, 2, 0.6), 2.5, 0.25, 1.6);
  sparks.emit(c, 70, HDR(4, 1.6, 0.4), 7, null, 2);
  kLight.position.copy(c);
  kLight.intensity = 60;
}
