import * as THREE from 'three';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** 1を超える明るさの色(ブルームで光る) */
export const HDR = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

export const store = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem('nova:' + k);
      return v == null ? d : (JSON.parse(v) as T);
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem('nova:' + k, JSON.stringify(v));
    } catch {
      /* 保存できなくても続ける */
    }
  },
};

export const settings = {
  sens: store.get('sens', 0.5),
  fov: store.get('fov', 78),
  vol: store.get('vol', 0.6),
  hq: store.get('hq', true),
};
export type SettingKey = 'sens' | 'fov' | 'vol';
