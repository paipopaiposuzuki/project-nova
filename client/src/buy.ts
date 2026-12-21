/** 購入画面(試作と同じ。お金と購入フェーズはフェーズ3で入れる)。 */
import * as THREE from 'three';
import {
  GRENADES,
  SHOP,
  UTILITY,
  WEAPONS,
  WEAPON_IDS,
  armorAfterBuy,
  priceOf,
  type ItemId,
  type ShopItem,
} from '@nova/shared';
import { S } from './audio.ts';
import { lock } from './input.ts';
import { buyItem } from './session.ts';
import { G, self, sim, world } from './state.ts';
import { $, V3, clamp } from './util.ts';
import { buildItem } from './viewmodel.ts';

let thumbs: Partial<Record<ItemId, string>> = {};

/** 武器のモデルを横から描いた絵を作る */
export function makeThumbs() {
  const out: Partial<Record<ItemId, string>> = {};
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
    for (const k of [...WEAPON_IDS, 'smoke', 'flash'] as const) {
      const g = buildItem(k).g;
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

/** 今買えるか(オンラインは購入フェーズ中・出現位置のまわり・お金が足りるとき。オフラインの練習場は無料) */
function canBuy(item: ShopItem): boolean {
  if (!world.online) return true;
  if (world.round?.phase !== 'buy' || !self.alive) return false;
  if (item === 'lightArmor' || item === 'fullArmor') {
    if (armorAfterBuy(item, self.armor) === null) return false;
  }
  if (item === 'smoke' && sim().nSmoke >= SHOP.smoke.max) return false;
  if (item === 'flash' && sim().nFlash >= SHOP.flash.max) return false;
  return priceOf(item) <= self.money;
}

let shownKey = '';
function renderCards() {
  const s = sim();
  shownKey = `${self.money}/${s.w1}/${s.w2}/${self.armor}/${s.nSmoke}/${s.nFlash}/${world.round?.phase}`;
  $('buyMoney').textContent = world.online ? self.money.toLocaleString() : '練習場は無料';
  const price = (p: number) => (!world.online ? '無料' : p ? p.toLocaleString() : '無料');
  for (const slot of [1, 2] as const) {
    $('cards' + slot).innerHTML = WEAPON_IDS.filter((k) => WEAPONS[k].slot === slot)
      .map((k) => {
        const w = WEAPONS[k];
        const eq = (w.slot === 1 ? s.w1 : s.w2) === WEAPON_IDS.indexOf(k);
        const bars: [string, number][] = [
          ['威力', (w.body * (w.pellets || 1)) / 150],
          ['連射', w.rate / 13],
          ['精度', 1 - w.spread / 0.09],
        ];
        return `<button class="card${eq ? ' eq' : ''}" data-k="${k}"${canBuy(k) ? '' : ' disabled'}>${eq ? '<span class="eqb">装備中</span>' : ''}${thumbs[k] ? `<img src="${thumbs[k]}" alt="">` : ''}<span class="top"><strong>${w.name}</strong><span class="cp">${price(w.price)}</span></span>${bars.map(([n, v]) => `<span class="bar">${n}<b><i style="width:${Math.round(clamp(v, 0.05, 1) * 100)}%"></i></b></span>`).join('')}</button>`;
      })
      .join('');
  }
  $('cards3').innerHTML = (['lightArmor', 'fullArmor'] as const)
    .map((k) => {
      const a = SHOP[k].armor;
      const eq = self.armor >= a;
      return `<button class="card${eq ? ' eq' : ''}" data-k="${k}"${canBuy(k) ? '' : ' disabled'}>${eq ? '<span class="eqb">装備中</span>' : ''}<span class="arm">+${a}</span><span class="top"><strong>${k === 'lightArmor' ? 'ライトアーマー' : 'フルアーマー'}</strong><span class="cp">${price(SHOP[k].price)}</span></span><span class="bar">耐久<b><i style="width:${a * 2}%"></i></b></span></button>`;
    })
    .join('');
  renderNades();
}

function renderNades() {
  const s = sim();
  const price = (p: number) => (!world.online ? '無料' : p.toLocaleString());
  $('cards4').innerHTML = (['smoke', 'flash'] as const)
    .map((k) => {
      const have = k === 'smoke' ? s.nSmoke : s.nFlash;
      const max = SHOP[k].max;
      const desc =
        k === 'smoke'
          ? `直径${UTILITY.smoke.diameter}m・${UTILITY.smoke.duration}秒`
          : `向いた相手を最大${UTILITY.flash.maxBlind}秒盲目に`;
      return `<button class="card${have ? ' eq' : ''}" data-k="${k}"${canBuy(k) ? '' : ' disabled'}>${have ? `<span class="eqb">${have} / ${max}</span>` : ''}${thumbs[k] ? `<img src="${thumbs[k]}" alt="">` : ''}<span class="top"><strong>${GRENADES[k].name}</strong><span class="cp">${price(SHOP[k].price)}</span></span><span class="bar">${desc}</span></button>`;
    })
    .join('');
}

/** 開いている間、お金や装備が変わったら描き直す。購入フェーズが終わったら閉じる */
export function refreshBuy() {
  if (!G.buyOpen) return;
  if (world.online && world.round?.phase !== 'buy') {
    closeBuy();
    lock();
    return;
  }
  const s = sim();
  if (
    shownKey !== `${self.money}/${s.w1}/${s.w2}/${self.armor}/${s.nSmoke}/${s.nFlash}/${world.round?.phase}`
  )
    renderCards();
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
for (const id of ['cards1', 'cards2', 'cards3', 'cards4'])
  $(id).addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.card');
    if (!b || b.disabled) return;
    buyItem(b.dataset.k as ShopItem);
    S.buy();
    // 練習場は試作どおり選んだら戻る。対戦中は続けて買えるよう開いたまま
    if (!world.online) {
      closeBuy();
      lock();
    }
  });
$('bclose').addEventListener('click', () => {
  closeBuy();
  lock();
});
