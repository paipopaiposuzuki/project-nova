# 数値の調整(tuning.json)

リポジトリの一番上に `tuning.json` を置くと、下の表の数値を上書きできます。コードは直さなくてよく、ビルドもし直しません。

- サーバーは、試合が始まるたびに `tuning.json` を読み直します。中身が変わっていれば、その数値を使い、つながっている全員に同じ数値を配ります(予測がずれないように)
- 書いた項目だけが変わります。ファイルから消した項目は、元の値(下の表)に戻ります
- 知らない項目、数値でない値、負の値は無視し、サーバーのログに「無視した項目」として出ます
- JSON の書き間違いがあるときは、前の数値のまま動き、ログに出ます
- 遊んでいる最中に書き換えると、別の部屋で進行中の試合にもすぐ効きます。だれも遊んでいないときに書き換えてください
- 置き場所を変えたいときは、環境変数 `NOVA_TUNING` にファイルのパスを入れます
- 公開先(Render)では、`tuning.json` を GitHub に push すると反映されます

## 例

```json
{
  "$memo": "$ や _ で始まる項目はメモとして無視される",
  "weapons": {
    "rifle": { "price": 3000, "body": 28 },
    "sniper": { "body": 110 }
  },
  "knife": { "body": 45 },
  "economy": { "lossReward": 1800 },
  "round": { "buy": 15 }
}
```

元の数値は `shared/config/weapons.ts`(武器・ナイフ・投げ物)、`shared/src/rules.ts`(試合・経済・購入・投げ物の効果・装置)、`shared/src/movement.ts`(移動)にあります。
元の数値そのものを変えるときは、そのファイルを直し、`docs/design.md` も直してください。

## 武器(weapons.<武器>.<項目>)

| 武器                    | price | head | body | rate | mag | reload | swap | spread | move  | bloom  | kick  | pellets | falloff | falloffMult | scoped | zoom |
| ----------------------- | ----- | ---- | ---- | ---- | --- | ------ | ---- | ------ | ----- | ------ | ----- | ------- | ------- | ----------- | ------ | ---- |
| classic(標準ピストル)   | 0     | 50   | 20   | 6.5  | 12  | 1.75   | 0.45 | 0.004  | 0.03  | 0      | 0.012 |         |         |             |        |      |
| sheriff(ヘビーピストル) | 400   | 85   | 34   | 2.5  | 7   | 2.25   | 0.45 | 0.003  | 0.05  | 0      | 0.05  |         |         |             |        |      |
| smg(SMG)                | 1200  | 42   | 20   | 13   | 25  | 2.25   | 0.5  | 0.009  | 0.014 | 0.0025 | 0.008 |         | 15      | 0.7         |        |      |
| shotgun(ショットガン)   | 1100  | 22   | 15   | 1.1  | 6   | 2.5    | 0.5  | 0.065  | 0.012 | 0      | 0.07  | 8       | 9       | 0.6         |        |      |
| rifle(ライフル)         | 2900  | 80   | 26   | 8    | 25  | 2.5    | 0.5  | 0.0025 | 0.06  | 0.0035 | 0.014 |         |         |             |        |      |
| sniper(スナイパー)      | 4700  | 255  | 120  | 0.75 | 5   | 3.7    | 0.8  | 0.09   | 0.12  | 0      | 0.09  |         |         |             | 0      | 28   |

| 項目                  | 意味                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| price                 | 値段                                                                                                 |
| head / body           | 頭 / 胴に当たったときのダメージ(ショットガンは1粒あたり)                                             |
| rate                  | 連射(発/秒)                                                                                          |
| mag                   | 装弾数                                                                                               |
| reload / swap         | リロード / 持ち替えの秒数                                                                            |
| spread                | 止まっているときのぶれ                                                                               |
| move                  | 最高速で動いているときに足されるぶれ                                                                 |
| bloom                 | 連射1発ごとに足されるぶれ(10発まで)                                                                  |
| kick                  | 反動                                                                                                 |
| pellets               | ショットガン:粒の数                                                                                  |
| falloff / falloffMult | この距離(m)を超えると、ダメージがこの倍率になる。もともと入っている SMG とショットガンだけ変えられる |
| scoped / zoom         | スナイパー:スコープ中のぶれ / スコープ中の視野角                                                     |

見た目と音の項目(snd・sl・shake)も上書きできます。slot(枠)は変えられません。

## そのほか

| 項目                                                 | 初期値            | 意味                                                             |
| ---------------------------------------------------- | ----------------- | ---------------------------------------------------------------- |
| knife.head / knife.body                              | 100 / 50          | ナイフのダメージ(仮の数値)                                       |
| knife.rate                                           | 2                 | ナイフを振る回数(回/秒)                                          |
| knife.range                                          | 2                 | ナイフが届く距離(m)                                              |
| knife.swap                                           | 0.4               | ナイフへの持ち替え秒数                                           |
| grenades.smoke.swap / grenades.flash.swap            | 0.4 / 0.4         | 投げ物への持ち替え秒数                                           |
| grenades.throwSpeed / grenades.lobSpeed              | 17 / 8            | 左クリック / 右クリックで投げる速さ(m/s)                         |
| match.roundsToWin                                    | 5                 | 先にこのラウンド数を取った側の勝ち                               |
| match.halfLength                                     | 4                 | このラウンド数で攻守交代                                         |
| round.buy / round.combat                             | 20 / 90           | 購入 / 戦闘の秒数                                                |
| round.detonate                                       | 40                | 設置から爆発までの秒数                                           |
| round.plant / round.defuse                           | 4 / 7             | 設置 / 解除にかかる秒数                                          |
| round.defuseKeep                                     | 3.5               | 解除をここまで進めると保存される秒数。0 なら無効(離すと最初から) |
| round.roundEnd / round.matchEnd                      | 5 / 15            | ラウンド / 試合の結果を見せる秒数                                |
| economy.startMoney                                   | 800               | 前半・後半の開始資金                                             |
| economy.winReward                                    | 3000              | ラウンド勝利の報酬                                               |
| economy.lossReward / lossStreakBonus / lossRewardMax | 1900 / 500 / 2900 | 敗北の報酬、連敗ごとの追加、上限                                 |
| economy.killReward / plantReward                     | 200 / 300         | 撃破 / 設置(攻撃側全員)の報酬                                    |
| economy.maxMoney                                     | 9000              | 所持金の上限                                                     |
| shop.lightArmor.price / armor                        | 400 / 25          | ライトアーマー                                                   |
| shop.fullArmor.price / armor                         | 1000 / 50         | フルアーマー                                                     |
| shop.smoke.price / max                               | 300 / 1           | スモークの値段 / 持てる数                                        |
| shop.flash.price / max                               | 200 / 2           | フラッシュの値段 / 持てる数                                      |
| player.maxHp / maxArmor                              | 100 / 50          | 体力 / アーマーの上限                                            |
| player.armorAbsorb                                   | 0.5               | アーマーが引き受けるダメージの割合                               |
| utility.smoke.diameter / duration / maxFuse          | 6 / 15 / 2        | スモークの直径(m)/ 続く秒数 / 止まらなくても広がるまでの秒数     |
| utility.flash.fuse / maxBlind                        | 1 / 2             | フラッシュが炸裂するまで / 最大の盲目(秒)                        |
| utility.flash.full / far                             | 15 / 40           | この距離(m)までは全力、ここで効かなくなる                        |
| utility.flash.smokeClear                             | 1.5               | フラッシュで煙が晴れる秒数。0 なら無効                           |
| utility.flash.smokeReach                             | 2                 | 煙の端からこの距離(m)までの炸裂で晴れる                          |
| speed.run / walk / crouch                            | 6.75 / 3.7 / 2.6  | 走り / 歩き / しゃがみの速さ(m/s)                                |
| speed.jump / gravity                                 | 7 / 20            | ジャンプの初速 / 重力                                            |
| speed.accelGround / accelAir                         | 16 / 2.5          | 地上 / 空中での加速の強さ                                        |
| speed.crouchRate                                     | 8                 | しゃがむ速さ                                                     |
| terminal.hold                                        | 3                 | 中央の端末(試作)の起動にかかる秒数。0 なら端末を置かない         |
| terminal.opens                                       | 15                | 戦闘開始から、端末が使えるようになるまでの秒数                   |
| terminal.range / show                                | 1.6 / 3           | 端末を使える距離(m)/ 敵の位置を地図に出す秒数                    |
| device.defuseSoundGap                                | 1                 | 同じ人が解除を始めた音を、次に鳴らせるまでの秒数                 |
| device.defuseRange / pickupRange                     | 1.6 / 1.4         | 解除できる距離 / 落ちた装置を拾う距離(m)                         |

## Bot の強さ(bots.<段階>.<項目>)

段階は `easy`(やさしい)/ `normal`(ふつう)/ `hard`(つよい)。元の数値は `shared/config/bots.ts` にあります。

| 項目            | easy | normal | hard | 意味                                 |
| --------------- | ---- | ------ | ---- | ------------------------------------ |
| turnSpeed       | 200  | 401    | 600  | 振り向く速さ(度/秒)                  |
| sight           | 35   | 45     | 60   | 見える距離(m)                        |
| fov             | 90   | 110    | 130  | 視野の広さ(度)                       |
| reactMin        | 0.7  | 0.35   | 0.2  | 見つけてから撃つまでの最短の秒数     |
| reactRange      | 0.5  | 0.3    | 0.15 | それに足される秒数(0〜この値)        |
| errYaw          | 12   | 6.875  | 3.5  | 見つけた瞬間の照準のずれ・左右(度)   |
| errPitch        | 6    | 3.4375 | 1.75 | 同・上下(度)                         |
| errDecay        | 1.8  | 3.5    | 6    | ずれの減る速さ(大きいほど早く合う)   |
| jitter          | 1.2  | 0.2865 | 0.15 | 狙い続けている間の揺れ(度)           |
| recoilControl   | 0    | 0      | 0.7  | 反動を戻す割合(0〜1)                 |
| burstOn         | 0.5  | 0.3    | 0.35 | 連射で撃つ秒数                       |
| burstOff        | 0.4  | 0.25   | 0.3  | 連射を止める秒数                     |
| moveWhileFiring | 1    | 0      | 0    | 1なら撃ちながら横へ歩く              |
| dodge           | 0    | 0      | 1    | 1なら撃つ合間に横へ動く              |
| rifleMoney      | 4500 | 2900   | 2900 | この所持金以上でライフルを買う       |
| smgMoney        | 2200 | 1600   | 1600 | 同・SMG                              |
| sheriffMoney    | 1500 | 400    | 400  | 同・ヘビーピストル                   |
| fullArmorMoney  | 2500 | 1000   | 1000 | 同・フルアーマー                     |
| sniperChance    | 0    | 0.2    | 0    | 買えるときスナイパーを選ぶ確率(0〜1) |
| shotgunChance   | 0.4  | 0.4    | 0    | 同・ショットガン                     |
| holdSplit       | 0.45 | 0.3    | 0.3  | 守り方「1人ずつ」を選ぶ割合          |
| holdStack       | 0.2  | 0.3    | 0.3  | 同「2人+1人」                        |
| holdRetake      | 0.35 | 0.4    | 0.4  | 同「控えて、設置後に取り返す」       |
| hear            | 0    | 1      | 1    | 1なら、守りが足音にも反応する        |
| callDelay       | 2    | 1.2    | 0.7  | 見聞きした敵が味方に伝わるまでの秒数 |
| regroup         | 1    | 1      | 1    | 1なら、そろってから取り返しに入る    |
| watch           | 0.3  | 1      | 1    | 設置後、分担した方向を見ている割合   |

守り方の3つは合計が1でなくてもかまいません(比で決まります)。同じ守り方は、ほかに選べるものがあれば3回続きません。
変えた数値は `npm run sim -- --tuning ファイル` で試せます(`docs/simulation.md`)。

例:`{ "bots": { "hard": { "reactMin": 0.3 } } }`
