# Project Nova — 作業メモ(Claude Code 向け)

ブラウザで遊ぶ3対3のタクティカルFPS。仕様の正は `docs/design.md`、進め方の正は `docs/claude-code-prompt.md`。

## 構成

- `shared/` — サーバーとクライアントの共通コード(TypeScript のまま読み込む。ビルドなし)
  - `config/weapons.ts` 武器の数値(試作の `const W` と同じ)
  - `src/rules.ts` ルール・経済・投げ物の定数 / `src/net.ts` 通信の定数
- `server/` — Colyseus 0.18(`@colyseus/core` + `@colyseus/ws-transport`)。`tsx` で TS を直接実行
  - `src/app.ts` サーバー定義(テストでも使う) / `src/rooms/` ルームと状態(`@colyseus/schema` 5 のデコレーター)
- `client/` — Vite + TypeScript + Three.js r160、`@colyseus/sdk` 0.18
- `reference/nova-prototype.html` — 試作。見た目・武器モデル・演出・HUD は確定。分割して流用し、作り直さない
- `e2e/two-clients.mjs` — サーバーとクライアントを起動し、ヘッドレスブラウザ2つで接続を確かめる

## コマンド

- `npm run dev` — サーバー(ws://localhost:2567)とクライアント(http://localhost:5173)を同時に起動
- `npm run check` — lint + 整形チェック + 型チェック + 単体テスト(コミット前に通す)
- `npm test` / `npm run typecheck` / `npm run lint` / `npm run format`
- `npm run e2e` — 2クライアント接続の動作確認(ポート 2567 と 5173 を使う)

## 決まりごと

- 武器・経済の数値は勝手に変えない。変えたいときは理由を添えて提案する
- 権威サーバー方式。クライアントが送るのは入力だけ。位置・命中・所持金・ラウンドはサーバーが決める
- `shared/` の計算(移動・ぶれ・ダメージ・経済・ラウンド進行)には単体テストを書く
- Colyseus の API は推測で書かない。公式ドキュメント(docs.colyseus.io)が開けない環境では、`node_modules/@colyseus/*/build/*.d.ts` の型定義とコメントで確かめる
  - 0.18 の主な入口:`defineServer` / `defineRoom`、`Room` の `patchRate` / `setSimulationInterval`、入力バッファ(`core/build/input/`)、巻き戻し(`Rewind`)、遅延の模擬(`applySimulatedLatency` / `COLYSEUS_LATENCY`)、クライアントの状態監視は `Callbacks.get(room)`、予測は `@colyseus/sdk/predict`
- フェーズごとにブランチ(`claude/phase-N`)を切る。main へのマージはユーザーの了承後
- あとから戻しにくい判断(データ構造、通信形式、ライブラリ追加)は着手前に選択肢つきで確認する
