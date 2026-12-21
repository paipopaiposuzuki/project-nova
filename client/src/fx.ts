/** 効果:弾道・火花・光・弾痕・破片・薬莢。試作と同じ。 */
import * as THREE from 'three';
import { scene, vmScene } from './render.ts';
import { glow, scorch } from './textures.ts';
import { V3, rnd } from './util.ts';

export const sparks = (() => {
  const n = 900;
  const pos = new Float32Array(n * 3).fill(-999);
  const col = new Float32Array(n * 3);
  const base = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const life = new Float32Array(n);
  const max = new Float32Array(n);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const p = new THREE.Points(
    g,
    new THREE.PointsMaterial({
      size: 0.07,
      map: glow,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  p.frustumCulled = false;
  scene.add(p);
  let head = 0;
  return {
    emit(at: THREE.Vector3, n2: number, c: THREE.Color, spd: number, nrm: THREE.Vector3 | null, up = 1) {
      for (let k = 0; k < n2; k++) {
        const i = head;
        head = (head + 1) % n;
        pos[i * 3] = at.x;
        pos[i * 3 + 1] = at.y;
        pos[i * 3 + 2] = at.z;
        const d = V3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize();
        if (nrm) d.addScaledVector(nrm, 1.2).normalize();
        const s = spd * rnd(0.35, 1);
        vel[i * 3] = d.x * s;
        vel[i * 3 + 1] = d.y * s + up;
        vel[i * 3 + 2] = d.z * s;
        base[i * 3] = c.r;
        base[i * 3 + 1] = c.g;
        base[i * 3 + 2] = c.b;
        max[i] = life[i] = rnd(0.25, 0.6);
      }
    },
    update(dt: number) {
      for (let i = 0; i < n; i++) {
        if (life[i]! <= 0) continue;
        life[i] -= dt;
        if (life[i]! <= 0) {
          pos[i * 3 + 1] = -999;
          col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0;
          continue;
        }
        vel[i * 3 + 1] -= 9.8 * dt;
        pos[i * 3] += vel[i * 3]! * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1]! * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2]! * dt;
        if (pos[i * 3 + 1]! < 0.02) {
          pos[i * 3 + 1] = 0.02;
          vel[i * 3 + 1] *= -0.35;
          vel[i * 3] *= 0.6;
          vel[i * 3 + 2] *= 0.6;
        }
        const f = life[i]! / max[i]!;
        col[i * 3] = base[i * 3]! * f;
        col[i * 3 + 1] = base[i * 3 + 1]! * f;
        col[i * 3 + 2] = base[i * 3 + 2]! * f;
      }
      g.attributes.position!.needsUpdate = true;
      g.attributes.color!.needsUpdate = true;
    },
  };
})();

const tracerGeo = new THREE.BoxGeometry(1, 1, 1);
const tracerMat = new THREE.MeshBasicMaterial({
  color: new THREE.Color(1.2, 3.2, 4),
  transparent: true,
  opacity: 0.9,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const tracers: { m: THREE.Mesh; a: THREE.Vector3; d: THREE.Vector3; dist: number; tr: number }[] = [];
export function tracer(a: THREE.Vector3, b: THREE.Vector3) {
  const m = new THREE.Mesh(tracerGeo, tracerMat);
  scene.add(m);
  const d = b.clone().sub(a);
  const dist = d.length();
  d.normalize();
  tracers.push({ m, a: a.clone(), d, dist, tr: 0 });
}

interface Fx {
  o: THREE.Sprite | THREE.Mesh;
  t: number;
  life: number;
  size: number;
  grow: number;
  ring?: boolean;
}
const fx: Fx[] = [];
export function sprite(
  p: THREE.Vector3,
  tex: THREE.Texture,
  color: THREE.Color,
  size: number,
  life: number,
  grow = 1,
) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: tex,
      color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  s.position.copy(p);
  s.scale.setScalar(size);
  scene.add(s);
  fx.push({ o: s, t: 0, life, size, grow });
}
export function ringFx(m: THREE.Mesh, life: number, size: number, grow: number) {
  scene.add(m);
  fx.push({ o: m, t: 0, life, size, grow, ring: true });
}

const decalGeo = new THREE.PlaneGeometry(0.16, 0.16);
const decalMat = new THREE.MeshBasicMaterial({
  map: scorch,
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
});
const decals: THREE.Mesh[] = [];
export function decal(p: THREE.Vector3, n: THREE.Vector3) {
  const d = decals.length >= 90 ? decals.shift()! : new THREE.Mesh(decalGeo, decalMat);
  if (!d.parent) scene.add(d);
  d.position.copy(p).addScaledVector(n, 0.01);
  d.lookAt(p.clone().add(n));
  d.rotation.z = rnd(0, 6.28);
  decals.push(d);
}

const debris: { m: THREE.Mesh; v: THREE.Vector3; av: THREE.Vector3; t: number }[] = [];
export function addDebris(m: THREE.Mesh, v: THREE.Vector3) {
  scene.add(m);
  debris.push({ m, v, av: V3(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)), t: 0 });
}

const casings: { m: THREE.Mesh; v: THREE.Vector3; av: THREE.Vector3; t: number }[] = [];
const caseGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.026, 8);
export function addCasing(at: THREE.Vector3, mat: THREE.Material) {
  const m = new THREE.Mesh(caseGeo, mat);
  vmScene.add(m);
  m.position.copy(at);
  casings.push({
    m,
    v: V3(rnd(1, 1.6), rnd(1.2, 1.8), rnd(-0.2, 0.3)),
    av: V3(rnd(-20, 20), rnd(-20, 20), rnd(-20, 20)),
    t: 0,
  });
}

const matOf = (o: THREE.Sprite | THREE.Mesh) => o.material as THREE.Material & { opacity: number };

export function updateFx(dt: number) {
  sparks.update(dt);
  for (let i = tracers.length - 1; i >= 0; i--) {
    const r = tracers[i]!;
    r.tr += 380 * dt;
    const a = Math.max(0, r.tr - 6);
    const b = Math.min(r.dist, r.tr);
    if (a >= r.dist) {
      scene.remove(r.m);
      tracers.splice(i, 1);
      continue;
    }
    const mid = r.a.clone().addScaledVector(r.d, (a + b) / 2);
    r.m.position.copy(mid);
    r.m.lookAt(mid.clone().add(r.d));
    r.m.scale.set(0.025, 0.025, Math.max(0.01, b - a));
  }
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i]!;
    f.t += dt;
    const k = f.t / f.life;
    matOf(f.o).opacity = Math.max(0, 1 - k);
    const sc = f.size * (1 + (f.grow - 1) * k);
    if (f.ring) f.o.scale.set(sc, sc, sc);
    else f.o.scale.setScalar(sc);
    if (k >= 1) {
      scene.remove(f.o);
      matOf(f.o).dispose();
      if (f.ring) f.o.geometry.dispose();
      fx.splice(i, 1);
    }
  }
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i]!;
    d.t += dt;
    d.v.y -= 14 * dt;
    d.m.position.addScaledVector(d.v, dt);
    if (d.m.position.y < 0.05) {
      d.m.position.y = 0.05;
      d.v.y *= -0.35;
      d.v.x *= 0.7;
      d.v.z *= 0.7;
      d.av.multiplyScalar(0.7);
    }
    d.m.rotation.x += d.av.x * dt;
    d.m.rotation.y += d.av.y * dt;
    d.m.rotation.z += d.av.z * dt;
    if (d.t > 1.1) matOf(d.m).opacity = Math.max(0, 1 - (d.t - 1.1) / 0.6);
    if (d.t > 1.7) {
      scene.remove(d.m);
      matOf(d.m).dispose();
      debris.splice(i, 1);
    }
  }
  for (let i = casings.length - 1; i >= 0; i--) {
    const c = casings[i]!;
    c.t += dt;
    c.v.y -= 7 * dt;
    c.m.position.addScaledVector(c.v, dt);
    c.m.rotation.x += c.av.x * dt;
    c.m.rotation.z += c.av.z * dt;
    if (c.t > 0.6) {
      vmScene.remove(c.m);
      casings.splice(i, 1);
    }
  }
}
