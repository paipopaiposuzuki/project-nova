/** 購入画面。品物は絵・名前・値段だけを出し、くわしい数値はルール画面に任せる。 */
import * as THREE from 'three';
import {
  GRENADES,
  RANGES,
  RANGE_IDS,
  SHOP,
  WEAPONS,
  WEAPON_IDS,
  armorAfterBuy,
  goodRanges,
  priceOf,
  type ItemId,
  type ShopItem,
  type WeaponId,
} from '@nova/shared';
import { S } from './audio.ts';
import { lock } from './input.ts';
import { buyItem } from './session.ts';
import { G, self, sim, world } from './state.ts';
import { $, V3 } from './util.ts';
import { buildItem } from './viewmodel.ts';

/** 品物の絵。重いので、初めて購入画面を開いたときに作る(起動を待たせない) */
let thumbs: Partial<Record<ItemId, string>> | null = null;

/** 武器のモデルを横から描いた絵を作る */
function makeThumbs() {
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
const keyNow = () => {
  const s = sim();
  return `${self.money}/${s.w1}/${s.w2}/${self.armor}/${s.nSmoke}/${s.nFlash}/${world.round?.phase}`;
};
const priceText = (k: ShopItem) => (world.online && priceOf(k) ? priceOf(k).toLocaleString() : '無料');

/** 1つの品物:絵・名前・値段だけ。持っているものは値段の代わりに note を出す */
function card(k: ShopItem, name: string, picture: string, note: string, ranges = '') {
  return `<button class="card${note ? ' eq' : ''}" data-k="${k}"${canBuy(k) ? '' : ' disabled'}>${picture}<strong>${name}</strong><span class="cp">${note || priceText(k)}</span>${ranges}</button>`;
}
/** 得意な距離:「近 中 遠」のうち、得意なものだけ明るくする(shared の計算から) */
function rangeText(k: WeaponId) {
  const good = goodRanges().get(k) ?? [];
  const label = good.map((r) => RANGES[r].name).join('・');
  return `<span class="rg" role="img" aria-label="得意な距離 ${label}">${RANGE_IDS.map((r) => `<i${good.includes(r) ? ' class="on"' : ''}>${RANGES[r].name}</i>`).join('')}</span>`;
}
const thumb = (k: ItemId) => (thumbs?.[k] ? `<img src="${thumbs[k]}" alt="">` : '');

function renderCards() {
  const s = sim();
  shownKey = keyNow();
  // 描き直しても、キーボードで選んでいた品物を選んだままにする
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.k;
  $('buyMoney').textContent = world.online ? self.money.toLocaleString() : '';
  for (const slot of [1, 2] as const)
    $('cards' + slot).innerHTML = WEAPON_IDS.filter((k) => WEAPONS[k].slot === slot)
      .map((k) => {
        const have = (slot === 1 ? s.w1 : s.w2) === WEAPON_IDS.indexOf(k);
        return card(k, WEAPONS[k].name, thumb(k), have ? '装備中' : '', rangeText(k));
      })
      .join('');
  $('cards3').innerHTML = (['lightArmor', 'fullArmor'] as const)
    .map((k) => {
      const a = SHOP[k].armor;
      const name = k === 'lightArmor' ? 'ライト' : 'フル';
      return card(k, name, `<span class="arm">+${a}</span>`, self.armor >= a ? '装備中' : '');
    })
    .join('');
  // 投げ物はサーバーが計算するので、練習場では出さない
  $('nadeT').hidden = $('cards4').hidden = !world.online;
  $('cards4').innerHTML = (['smoke', 'flash'] as const)
    .map((k) => {
      const have = k === 'smoke' ? s.nSmoke : s.nFlash;
      const max = SHOP[k].max;
      const name = GRENADES[k].name + (have ? ` ×${have}` : '');
      return card(k, name, thumb(k), have >= max ? 'これ以上持てない' : '');
    })
    .join('');
  if (focused) $('buy').querySelector<HTMLElement>(`[data-k="${focused}"]`)?.focus();
}

/** 開いている間、お金や装備が変わったら描き直す。購入フェーズが終わったら閉じる */
export function refreshBuy() {
  if (!G.buyOpen) return;
  if (world.online && world.round?.phase !== 'buy') {
    closeBuy();
    lock();
    return;
  }
  if (shownKey !== keyNow()) renderCards();
}

export function openBuy() {
  if (!thumbs) makeThumbs();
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
