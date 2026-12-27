/**
 * ルール画面の中身。数値は、呼んだときの値(tuning.json を反映した shared の定数)から作る。
 * ここに数字を手で書かない(client/test/rulebook.test.ts で確かめている)。画面には触らない。
 */
import {
  BOT_LEVEL_NAMES,
  DEVICE,
  ECONOMY,
  GRENADES,
  KNIFE,
  MATCH,
  PLAYER,
  RANGES,
  RANGE_IDS,
  ROUND_TIME,
  SHOP,
  UTILITY,
  WEAPONS,
  WEAPON_IDS,
  applyDamage,
  goodRanges,
  type WeaponDef,
  defuseKept,
  TERMINAL,
} from '@nova/shared';

export interface RuleSection {
  title: string;
  /** 箇条書き */
  items?: string[];
  /** キーと説明 */
  keys?: [keys: string[], text: string][];
  table?: { head: string[]; rows: string[][] };
  note?: string;
}

/** 操作の一覧(ルール画面と設定で使う) */
export const CONTROLS: [keys: string[], text: string][] = [
  [['W', 'A', 'S', 'D'], '移動'],
  [['Space'], 'ジャンプ'],
  [['Shift'], '歩く(足音がしない)'],
  [['C'], 'しゃがむ'],
  [['左クリック'], '撃つ・投げ物を遠くへ'],
  [['右クリック'], 'スコープ・投げ物を近くへ'],
  [['中クリック'], '合図(味方に場所か敵を知らせる)'],
  [['R'], 'リロード'],
  [['1', '2', '3'], 'メイン・サブ・ナイフ'],
  [['4', '5'], 'スモーク・フラッシュ'],
  [['Q'], '直前の武器'],
  [['F'], '長押しで設置・解除'],
  [['E'], '武器を拾う'],
  [['G'], '武器を捨てる'],
  [['B'], '購入画面'],
  [['Tab'], '得点表(押している間)'],
  [['H'], 'ルール'],
  [['Esc'], '一時停止'],
];

const yen = (n: number) => n.toLocaleString('ja-JP');
/** 小数は必要な桁だけ */
const num = (n: number) => String(Math.round(n * 100) / 100);

/** 胴に当て続けて倒すまでの発数(ショットガンは近くで全粒が当たったとき) */
export function shotsToKill(w: Pick<WeaponDef, 'body' | 'pellets'>, armor: number): number {
  let hp: number = PLAYER.maxHp;
  let ar = armor;
  const dmg = w.body * (w.pellets ?? 1);
  if (dmg <= 0) return Infinity;
  for (let n = 1; n <= 999; n++) {
    ({ hp, armor: ar } = applyDamage(hp, ar, dmg));
    if (hp <= 0) return n;
  }
  return Infinity;
}

/** 連敗したときの報酬の並び(上限に届くまで) */
function lossRewards(): string {
  const out: number[] = [];
  for (let i = 0; i < 6; i++) {
    const v = Math.min(ECONOMY.lossRewardMax, ECONOMY.lossReward + ECONOMY.lossStreakBonus * i);
    if (out.length && v === out[out.length - 1]) break;
    out.push(v);
  }
  return out.map((v) => `+${yen(v)}`).join(' → ');
}

export function ruleSections(botLevel?: keyof typeof BOT_LEVEL_NAMES): RuleSection[] {
  const { roundsToWin, halfLength } = MATCH;
  const keep = defuseKept(ROUND_TIME.defuse);
  const shots = (n: number) => (Number.isFinite(n) ? `${n}発` : '-');
  return [
    {
      title: '勝ち方',
      items: [
        `攻撃側:設置場所(A か B)に装置を置いて爆発させる。または敵を全滅させる`,
        `防衛側:時間切れまで守る、置かれた装置を解除する、または設置される前に敵を全滅させる`,
        `装置が置かれたあとは、攻撃側が全滅しても、解除するか爆発するまで続く`,
        `先に${roundsToWin}ラウンド取ったチームの勝ち`,
      ],
    },
    {
      title: 'ラウンドの流れ',
      items: [
        `購入 ${num(ROUND_TIME.buy)}秒:出現位置のまわりだけ動ける。撃てない。買えるのはこの間だけ`,
        `戦闘 ${num(ROUND_TIME.combat)}秒:倒されたら次のラウンドまで復活しない(味方の目線で観戦)`,
        `設置は${num(ROUND_TIME.plant)}秒、解除は${num(ROUND_TIME.defuse)}秒、F を押し続ける。解除は装置から${num(DEVICE.defuseRange)}m以内。離すと最初から`,
        ...(keep
          ? [
              `ただし解除は、${num(keep)}秒まで進めれば、離しても次はそこから続けられる。味方が引き継いでもよい`,
            ]
          : []),
        `解除を始めた音は、近くの敵にも聞こえる。離したことは伝わらないので、解除のふりで誘い出せる`,
        `設置から${num(ROUND_TIME.detonate)}秒で爆発`,
        ...(TERMINAL.hold > 0
          ? [
              `中央の端末:戦闘開始${num(TERMINAL.opens)}秒後から、近くで F を${num(TERMINAL.hold)}秒押し続けると、その瞬間の敵の位置が味方の地図に${num(TERMINAL.show)}秒出る。両チーム合わせて1ラウンドに1回。起動音は全員に聞こえる`,
            ]
          : []),
      ],
    },
    {
      title: '前半と後半',
      items: [
        `${halfLength}ラウンド終わると攻守が入れ替わる。所持金は${yen(ECONOMY.startMoney)}に、装備は${WEAPONS.classic.name}だけに戻る`,
        `生き残ると、武器とアーマーを次のラウンドへ持ち越せる。倒されると失う`,
        ...(roundsToWin === halfLength + 1
          ? [
              `${halfLength}対${halfLength}になったら、第${halfLength * 2 + 1}ラウンドで決着(攻守は後半のまま)`,
            ]
          : []),
      ],
    },
    {
      title: 'お金',
      table: {
        head: ['できごと', 'もらえる額'],
        rows: [
          ['前半・後半の始め', yen(ECONOMY.startMoney)],
          ['ラウンドに勝つ', `+${yen(ECONOMY.winReward)}`],
          ['ラウンドに負ける(連敗すると増える)', lossRewards()],
          ['敵を1人倒す', `+${yen(ECONOMY.killReward)}`],
          ['装置を設置(攻撃側の全員)', `+${yen(ECONOMY.plantReward)}`],
          ['持てる上限', yen(ECONOMY.maxMoney)],
        ],
      },
    },
    {
      title: '武器',
      table: {
        head: [
          '武器',
          '値段',
          '頭 / 胴',
          '連射(発/秒)',
          '装弾数',
          '倒すまで(胴)',
          'アーマーあり',
          '得意な距離',
        ],
        rows: WEAPON_IDS.map((id) => {
          const w = WEAPONS[id];
          const p = w.pellets ? `${w.pellets}粒×` : '';
          return [
            w.name,
            w.price ? yen(w.price) : '初期装備',
            `${p}${num(w.head)} / ${num(w.body)}`,
            num(w.rate),
            num(w.mag),
            shots(shotsToKill(w, 0)),
            shots(shotsToKill(w, SHOP.fullArmor.armor)),
            (goodRanges().get(id) ?? []).map((r) => RANGES[r].name).join('・'),
          ];
        }),
      },
      note:
        `体力は${num(PLAYER.maxHp)}。「アーマーあり」はフルアーマーのとき。` +
        WEAPON_IDS.map((id) => WEAPONS[id])
          .filter((w) => w.falloff)
          .map((w) => `${w.name}は${num(w.falloff!)}mを超えるとダメージが${num(w.falloffMult ?? 1)}倍。`)
          .join('') +
        `${WEAPONS.shotgun.name}の発数は全粒が当たったとき。` +
        `得意な距離は、${RANGE_IDS.map((r) => `${RANGES[r].name}=${num(RANGES[r].dist)}m`).join('、')}で倒す速さを同じ枠の武器と比べたもの。` +
        `${KNIFE.name}は${num(KNIFE.range)}m以内で頭${num(KNIFE.head)} / 胴${num(KNIFE.body)}。`,
    },
    {
      title: 'アーマーと投げ物',
      table: {
        head: ['品物', '値段', '効果'],
        rows: [
          ...(['lightArmor', 'fullArmor'] as const).map((k) => [
            k === 'lightArmor' ? 'ライトアーマー' : 'フルアーマー',
            yen(SHOP[k].price),
            `耐久${num(SHOP[k].armor)}。残っている間、ダメージの${num(PLAYER.armorAbsorb * 100)}%を引き受ける`,
          ]),
          [
            GRENADES.smoke.name,
            yen(SHOP.smoke.price),
            `直径${num(UTILITY.smoke.diameter)}mの煙が${num(UTILITY.smoke.duration)}秒。${num(SHOP.smoke.max)}個まで`,
          ],
          [
            GRENADES.flash.name,
            yen(SHOP.flash.price),
            `投げて${num(UTILITY.flash.fuse)}秒後に光り、向いていた人を最大${num(UTILITY.flash.maxBlind)}秒見えなくする。味方と自分にも効く。${UTILITY.flash.smokeClear > 0 ? `煙の中か近くで光ると、その煙が${num(UTILITY.flash.smokeClear)}秒だけ晴れる。` : ''}${num(SHOP.flash.max)}個まで`,
          ],
        ],
      },
    },
    {
      title: '操作',
      keys: CONTROLS,
      note: '動きながら撃つと弾が散る。止まって撃つ・しゃがんで撃つと当たりやすい。',
    },
    {
      title: 'Bot',
      items: [
        `足りない人数は Bot が入る。強さは${Object.values(BOT_LEVEL_NAMES)
          .map((n) => `「${n}」`)
          .join('')}から選べる`,
        ...(botLevel ? [`この部屋の Bot は「${BOT_LEVEL_NAMES[botLevel]}」`] : []),
      ],
    },
  ];
}
