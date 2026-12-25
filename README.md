# Project Nova

ブラウザで遊ぶ、友達との3対3のタクティカルFPS(2対2もできる。足りない人数は Bot が入る)。

**遊ぶ:https://project-nova-play.onrender.com**(PCのブラウザで、マウスとキーボードを使う)

- 開くとすぐ練習場。中央をクリックすると始まる。裏でサーバーが起きるまで、約1分かかることがある
- 「友達と遊ぶ」で待合室を開き、招待 URL を送る。「すぐ対戦」なら Bot とすぐ始まる
- ルールと操作は、右上の「ルール」か H キー

## 中身

- `shared/` `server/` `client/` — 本体(npm workspaces のモノレポ)
- `docs/design.md` — 設計書(仕様の正)
- `docs/deploy.md` — 公開の手順(Render の無料プラン)
- `docs/tuning.md` — 武器や経済の数値を変える方法
- `docs/simulation.md` — Bot どうしの試合で勝率などを測る方法
- `e2e/` — 実際のブラウザでの確認
- `reference/nova-prototype.html` — 最初の試作(1ファイル。ブラウザで開けば遊べる)
- `docs/claude-code-prompt.md` `docs/improve-prompt.md` `docs/improve-proposal.md` — 作ったときの指示文と提案の記録

## 開発

Node.js 22 以上が必要。Windows の PowerShell では `npm` の代わりに `npm.cmd` を使う。

```bash
npm install
```

```bash
npm run dev
```

- 画面: http://localhost:5173 / サーバー: ws://localhost:2567
- `npm run check` で lint・整形・型・単体テスト、`npm run e2e` でブラウザでの確認
- 構成と決まりごとは `CLAUDE.md`

## 公開

GitHub の main に push すると、Render が自動で入れ替える。遊んでいる人は切断されるので、遊んでいないときに行う。
