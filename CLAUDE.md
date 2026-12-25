# Project Nova — 作業メモ(Claude Code 向け)

ブラウザで遊ぶ3対3のタクティカルFPS。仕様の正は `docs/design.md`、進め方の正は `docs/claude-code-prompt.md`。

## 構成

- `shared/` — サーバーとクライアントの共通コード(TypeScript のまま読み込む。ビルドなし)
  - `config/weapons.ts` 武器の数値(試作の `const W` をもとに、ダメージを下げ、SMG とライフルの得意な距離を分けてある)
  - `config/bots.ts` Bot の強さ3段階の数値(`tuning.json` の `bots` で上書きできる)
  - `src/rules.ts` ルール・経済・投げ物の定数 / `src/net.ts` 通信の定数
  - `src/map.ts` マップの箱(WALLS / CRATES / 柱 / 梁)、設置場所、出現位置。壁を動かしたら `nav.ts` と `test/spawnsight.test.ts`(出現位置どうしが見えないこと)も確かめる
  - `src/movement.ts` 移動(固定刻み `MOVE_DT`)/ `src/combat.ts` ぶれ・反動・弾の向き・ダメージ
  - `src/collision.ts` 箱の重なりとレイキャスト / `src/hitbox.ts` 体の当たり形状
  - `src/playersim.ts` 1刻みの計算(移動+武器、`stepPlayer`)と入力の形 / `src/shots.ts` 弾の当たり先 / `src/rng.ts` 種つき乱数 / `src/range.ts` 武器の得意な距離(近・中・遠)を数値から計算
  - `src/match.ts` 攻守・勝敗・経済・アーマー・`stepOptionsFor`(購入フェーズの範囲など)/ `src/balance.ts` 実力でのチーム分け/ `src/nav.ts` Bot の通過点と経路
  - `src/grenade.ts` 投げ物の動き・フラッシュの盲目・スモークの視線判定。ナイフと投げ物の数値は `config/weapons.ts` の `KNIFE` / `GRENADES`
  - 枠の番号:1 メイン、2 サブ、3 ナイフ、4 スモーク、5 フラッシュ。入力の `slot` は 9 が「直前の武器(Q)」
- `server/` — Colyseus 0.18(`@colyseus/core` + `@colyseus/ws-transport`)。`tsx` で TS を直接実行
  - `src/app.ts` サーバー定義(テストでも使う)。本番(`NODE_ENV=production` で client/dist がある)は画面も配り、`/health` と `/tuning`(今の数値の上書き)に応える / `src/rooms/` ルームと状態(`@colyseus/schema` 5 のデコレーター)
  - `src/tuning.ts` tuning.json の読み直し(試合の始め)。適用は shared の `applyTuning`(`shared/src/tuning.ts`)
  - `players` は `@view()`。`MatchRoom.updateView` が `Match.visibleTo` で見えている人だけを各クライアントの StateView に入れる。クライアントの `room.state.players` に見えない敵はいない(テストで相手の状態を読むときは注意。人数は `round.humans` / `round.bots`)
  - 切断中の人は `isBot` が false のまま、`Match.away` に入り、`BotBrain`(standIn)が動かす。`onDrop` / `onReconnect` / `onLeave` の流れは `MatchRoom`
  - `scores`(得点表)は全員に届く。見えない敵の手がかりになるもの(位置・体力・所持金・生死)を入れない
  - `src/game/Match.ts` 試合の進行(待合室・ラウンド・経済・装置・武器の落とす/拾う・射撃とナイフの判定・投げ物)。Colyseus から切り離してあり、テストは直接 `tick()` を回す / `src/game/Bot.ts` Bot 1人の移動と射撃 / `src/game/BotTeam.ts` Bot のチームとしての動き(守り方・寄り・設置後の見張りと取り返し)。守りの側で `Match.botSite` を読まない
  - `sim/` Bot どうしの試合の測定(`npm run sim`、使い方は `docs/simulation.md`)
  - `PlayerState` のフィールド名は shared の `PlayerSimState` と同じにしてある(サーバーは直接 `stepPlayer` に渡し、クライアントは同じ名前で照合する)
  - 環境変数:`COLYSEUS_LATENCY`(往復ms の遅延を模擬)、`NOVA_DEBUG=1`(テスト用の命令を許可:`debug:teleport` / `heal` / `skip`(段階を進める)/ `restart` / `nobots` / `money` / `kill`)、`NOVA_DEBUG_REWIND=1`(巻き戻し量をログに出す)、`NOVA_PUBLIC_URL`(招待 URL に使う静的サイトの住所)
- `client/` — Vite + TypeScript + Three.js r160、`@colyseus/sdk` 0.18。試作を分割したもの
  - `render.ts` 描画の土台 / `textures.ts` / `world.ts` 空・街・マップの見た目 / `viewmodel.ts` 手元の武器と腕(ナイフと投げ物のモデルは試作にないので新しく作った)
  - `audio.ts` の `at(pos, range, fn)` で、fn の中の音を位置つき(左右・距離)で鳴らす
  - `drones.ts` ドローンの体(他プレイヤーに流用)/ `others.ts` 他プレイヤーの表示(敵は黄と輪郭、味方はシアン) / `props.ts` 床の武器・装置・爆発・投げ物・スモーク / `lobby.ts` ホームと待合室の操作 / `screens.ts` どの画面を出すか(毎フレーム状態から決める)/ `settingsPanel.ts` 設定 / `practice.ts` 練習場の的・装置・案内(計算は画面に触らない `practiceSim.ts`) / `fx.ts` 効果 / `audio.ts` 音 / `hud.ts` 画面表示(ラウンド表示を含む)/ `buy.ts` 購入画面 / `board.ts` 得点表と試合のあとの画面
  - `rules.ts` ルール画面(H キー)/ `rulebook.ts` その中身。数値は shared の定数から作り、手で書かない(`client/test/` でテスト)
  - `state.ts` 状態 / `input.ts` 入力 / `server.ts` サーバーの住所と、起きているかの確認 / `seat.ts` ページを開き直したときに席へ戻る合鍵 / `session.ts` 接続・予測・入力の送信(オフライン時は手元で計算)/ `weapon.ts` 射撃と動きの演出 / `main.ts` 起動と毎フレーム
  - 開発中(`npm run dev`)は `window.__nova` から状態を読める。`?render=0` で描画を止められる(自動テスト用)
- `reference/nova-prototype.html` — 試作。見た目・武器モデル・演出は確定。分割して流用し、作り直さない(画面表示は改良2で変えた。`docs/design.md`「画面表示」)
- `e2e/run.mjs` — 往復200msの遅延を模擬したサーバーとクライアントを起動し、ヘッドレスブラウザ2つで Bot の補充・購入・予測・巻き戻し判定・ラウンド進行・設置と解除・武器の受け渡し・試合の最後まで・ナイフ・投げ物・待合室・Bot の強さ・ルール画面・観戦・撃たれた方向と倒された理由・得点表・もう1回とチーム替え・合図を確かめる(`e2e/duel-lib.mjs` は道具)

## コマンド

- `npm run build` → `NODE_ENV=production npm start` — 本番のサーバーと同じ形(画面も 2567 で配る)。公開では、画面を静的サイトからも配る。手順は `docs/deploy.md`、数値の上書きは `docs/tuning.md`

- `npm run dev` — サーバー(ws://localhost:2567)とクライアント(http://localhost:5173)を同時に起動
- `npm run check` — lint + 整形チェック + 型チェック + 単体テスト(コミット前に通す)
- `npm test` / `npm run typecheck` / `npm run lint` / `npm run format`
- `npm run sim` — Bot どうしの試合で勝率などを測る。Bot やルールの数値を変えたら、直す前と後を比べる
- `npm run e2e` — 2クライアントの動作確認(ポート 2567 と 5173 を使う。`LATENCY=0` などで遅延を変えられる)
- `node e2e/home.mjs` — ホーム・設定・練習場・案内・待合室の入口(`npm run e2e` の後半でも走る)
- `node e2e/wake.mjs` — 画面とサーバーを分けた本番の形で、サーバーが眠っているところから試す(`DELAY=60` で起動までの秒数を変えられる。`client/dist` を作り直す)
- `node e2e/reconnect.mjs` — 切断からの復帰(通信の切断・読み込み直し・開き直し・61秒放置など。約90秒)
- `node e2e/prod.mjs` — 本番の形(`npm run build` → `NODE_ENV=production npm start`)で、テスト用の命令を使わずに1試合を通す(約1分)
- `node e2e/screens.mjs` — 購入・戦闘・設置・結果などの画面を2つの大きさで調べる(文字の重なりと切れ、戦闘中にいつも出る表示)。`OUT=フォルダ` を付けると画像も残す(遅い)
- `node e2e/visibility.mjs` — 敵の見え方(明暗比と色差)を8条件で測る。色や光を変えたら確かめる

## 決まりごと

- 試作のコードは作り直さず移す。見た目・手触りを変える修正は、試作と比べてから入れる
- Playwright でポインターロック中にマウスボタンを押すと大きな移動量が入り視点が回る。テストでは `window.__nova.G.mouseDown` / `G.pend.fire` を直接操作する
- ヘッドレスのソフトウェア描画は1秒に数フレームしか出ず、照準や往復時間がずれる。撃ち合いの確認は `?render=0` と `debug.hooks.beforeCommand`(入力を作る直前に照準を合わせる)を使う
- 武器・経済の数値は勝手に変えない。変えたいときは理由を添えて提案する
- 権威サーバー方式。クライアントが送るのは入力だけ。位置・命中・所持金・ラウンドはサーバーが決める
- `shared/` の計算(移動・ぶれ・ダメージ・経済・ラウンド進行)には単体テストを書く
- Colyseus の API は推測で書かない。公式ドキュメント(docs.colyseus.io)が開けない環境では、`node_modules/@colyseus/*/build/*.d.ts` の型定義とコメントで確かめる
  - 0.18 の主な入口:`defineServer` / `defineRoom`、`Room` の `patchRate` / `setSimulationInterval`、入力バッファ(`core/build/input/`)、巻き戻し(`Rewind`)、遅延の模擬(`applySimulatedLatency` / `COLYSEUS_LATENCY`)、クライアントの状態監視は `Callbacks.get(room)`、予測は `@colyseus/sdk/predict`
- `net.ts` か `MatchState.ts` の通信の形を変えたら、`PROTOCOL` を1つ増やし、`server/test/protocol.test.ts` の値を書き換える(画面とサーバーは別々に公開される)
- フェーズごとにブランチ(`claude/phase-N`)を切る。main へのマージはユーザーの了承後
- あとから戻しにくい判断(データ構造、通信形式、ライブラリ追加)は着手前に選択肢つきで確認する
- Python などでファイルの一部を置き換えるときは、見つからなければ止める(Prettier が書き方を変えていて黙って外れたことが何度かあった)
