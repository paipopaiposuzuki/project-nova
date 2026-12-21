/** 購入画面(試作と同じ。お金と購入フェーズはフェーズ3で入れる)。 */
import * as THREE from 'three';
import { WEAPONS, WEAPON_IDS, type WeaponId } from '@nova/shared';
import { S } from './audio.ts';
import { lock } from './input.ts';
import { G } from './state.ts';
import { $, V3, clamp } from './util.ts';
import { buildGun, buildVM } from './viewmodel.ts';

let thumbs: Partial<Record<WeaponId, string>> = {};

/** 武器のモデルを横から描いた絵を作る */
export function makeThumbs() {
  const out: Partial<Record<WeaponId, string>> = {};
  try {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(480, 200, false);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xbfe9ff, 0x202030, 2.4));
    const d = new THREE.DirectionalLight(0xffffff, 2.6);
    d.position.set(-2, 3, 1);
    s.add(d);
    const rl = new THREE.DirectionalLight(0x2ee6ff, 4);
    rl.position.set(-1, 1, -3);
    s.add(rl);
    const rl2 = new THREE.DirectionalLight(0xff3aa8, 3);
    rl2.position.set(-1, -1, 3);
    s.add(rl2);
    const c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
    const A = 480 / 200;
    for (const k of WEAPON_IDS) {
      const g = buildGun(k).g;
      s.add(g);
      const box = new THREE.Box3().setFromObject(g);
      const ctr = box.getCenter(V3());
      const size = box.getSize(V3());
      const half = Math.max(size.z / 2 / A, size.y / 2) * 1.08;
      Object.assign(c, { left: -half * A, right: half * A, top: half, bottom: -half });
      c.updateProjectionMatrix();
      c.position.set(ctr.x - 5, ctr.y, ctr.z);
      c.lookAt(ctr);
      r.render(s, c);
      out[k] = r.domElement.toDataURL('image/png');
      s.remove(g);
      g.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    r.dispose();
    r.forceContextLoss();
  } catch {
    /* 絵がなくても購入はできる */
  }
  thumbs = out;
}

function renderCards() {
  for (const slot of [1, 2] as const) {
    $('cards' + slot).innerHTML = WEAPON_IDS.filter((k) => WEAPONS[k].slot === slot)
      .map((k) => {
        const w = WEAPONS[k];
        const eq = G.loadout[w.slot] === k;
        const bars: [string, number][] = [
          ['威力', (w.body * (w.pellets || 1)) / 150],
          ['連射', w.rate / 13],
          ['精度', 1 - w.spread / 0.09],
        ];
        return `<button class="card${eq ? ' eq' : ''}" data-k="${k}">${eq ? '<span class="eqb">装備中</span>' : ''}${thumbs[k] ? `<img src="${thumbs[k]}" alt="">` : ''}<span class="top"><strong>${w.name}</strong><span class="cp">${w.price ? w.price.toLocaleString() : '無料'}</span></span>${bars.map(([n, v]) => `<span class="bar">${n}<b><i style="width:${Math.round(clamp(v, 0.05, 1) * 100)}%"></i></b></span>`).join('')}</button>`;
      })
      .join('');
  }
}
export function openBuy() {
  G.buyOpen = true;
  renderCards();
  $('buy').hidden = false;
  document.exitPointerLock();
}
export function closeBuy() {
  G.buyOpen = false;
  $('buy').hidden = true;
}
for (const slot of [1, 2] as const)
  $('cards' + slot).addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.card');
    if (!b) return;
    const k = b.dataset.k as WeaponId;
    const w = WEAPONS[k];
    G.loadout[w.slot] = k;
    G.ammo[k] = w.mag;
    if (G.cur !== w.slot) {
      G.last = G.cur;
      G.cur = w.slot;
    }
    G.reloading = 0;
    G.scoped = false;
    G.swapT = w.swap;
    buildVM();
    closeBuy();
    lock();
    S.swap();
  });
$('bclose').addEventListener('click', () => {
  closeBuy();
  lock();
});
