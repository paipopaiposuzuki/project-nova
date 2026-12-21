# Project Nova

ブラウザで遊ぶ3対3のタクティカルFPS(試作段階)。

## 中身

- `reference/nova-prototype.html` — 見た目・武器・操作感を確認した1ファイルの試作(Three.js)。ブラウザで開けば遊べる
- `docs/claude-code-prompt.md` — 本実装をClaude Codeに任せるための指示文
- `docs/design.md` — 設計書(仕様の正)
- `docs/improve-prompt.md` — テストプレイの感想をもとに改良するための指示文(次のセッション用)
- `shared/` `server/` `client/` — 本実装(npm workspaces のモノレポ)

## 開発

Node.js 22 以上が必要。

```bash
npm install
npm run dev
```

- サーバー: ws://localhost:2567 / クライアント: http://localhost:5173
- `npm run check` で lint・整形・型・単体テスト、`npm run e2e` で2ブラウザの接続確認
- 構成と決まりごとは `CLAUDE.md`、仕様は `docs/design.md`

## 公開

ゲームサーバーが画面も配るので、公開先は1つです。無料で公開する手順(Render)は `docs/deploy.md`、数値を変える方法は `docs/tuning.md` にあります。

## 本実装の始め方

1. このリポジトリをClaude Codeで開く
2. `docs/claude-code-prompt.md` の中身を貼り付けて始める
3. フェーズごとに報告が来るので、完成条件を遊んで確かめてから次へ進める
