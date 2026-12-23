# 公開の手順

ゲームサーバーが画面(ビルドしたクライアント)も配るので、公開する場所は1つ、URL も1つです。
無料で公開するなら Render の無料プランを使います(下の「Render で公開する」)。

## 無料プランで知っておくこと(2026年12月時点)

- 15分間だれもアクセスしないと、サーバーが眠ります。次に開いた人は、起きるまで数十秒〜1分ほど待ちます
  - 遊んでいる間(WebSocket で通信している間)は眠りません
- 無料で動かせるのは、1か月に合計750時間までです(1つだけ動かすなら足ります)
- 地域は日本に近いシンガポールにします。日本からの往復の遅延は、おおよそ70〜120msです
  - 巻き戻し判定は往復約250msまで合うようにしてあるので、遊ぶのに問題はない見込みです
- 条件は変わることがあります。公開する前に Render の料金ページで確かめてください

## Render で公開する

前提:GitHub の paipopaiposuzuki/project-nova に、公開したいコードが入っていること。

1. 公開したいブランチを決める
   - ふだんは main を使います。フェーズのブランチ(claude/phase-5 など)を main にマージしてから進めてください
2. https://render.com で GitHub のアカウントを使って登録する(クレジットカードは要りません)
3. Render の画面で「New +」→「Blueprint」を選ぶ
4. リポジトリ project-nova を選び、ブランチ(main)を選ぶ
   - リポジトリにある `render.yaml` が読み込まれ、`project-nova`(無料・シンガポール)が表示されます
5. 「Apply」を押す
   - ビルド(`npm ci --include=dev && npm run build`)に数分かかります
   - 終わると `https://project-nova-xxxx.onrender.com` のような URL ができます
6. その URL をブラウザで開き、「友達と遊ぶ」を押す
   - 待合室の招待 URL を友達に送れば、一緒に遊べます

### 更新するとき

GitHub の main に push すると、Render が自動でビルドし直して入れ替えます(数分)。
遊んでいる途中で入れ替わると切断されるので、遊んでいないときに push してください。

### うまくいかないとき

- 開いても真っ黒・つながらない:眠っていたサーバーが起きるのを1分ほど待って、読み込み直す
- Render の画面の「Logs」に `[nova] server listening on port ...` と出ていれば、サーバーは動いています
- `https://(あなたの URL)/health` を開いて `{"ok":true}` と出れば、サーバーは応答しています

## 数値を調整するとき

`tuning.json` をリポジトリの一番上に置くと、武器や経済の数値を上書きできます。書き方と一覧は `docs/tuning.md` にあります。
Render では、`tuning.json` を GitHub に push すると反映されます(自動でビルドし直します)。

## ほかの公開先(Docker)

Docker が動くところ(VPS など)では、リポジトリの `Dockerfile` を使います。

```bash
docker build -t project-nova .
```

```bash
docker run -d -p 8080:8080 --name nova project-nova
```

`http://(サーバーのアドレス):8080` で開けます。HTTPS にするときは、前に nginx や Caddy を置いてください(WebSocket を通す設定が必要)。
VPS では `tuning.json` をコンテナに入れておけば(`-v $(pwd)/tuning.json:/app/tuning.json`)、書き換えると次の試合から反映されます。

## 手元の PC で友達と遊ぶ(公開しない)

```bash
npm run build
```

```bash
npm start
```

`NODE_ENV=production` を付けて起動すると、画面も同じポート(2567)で配ります(Windows のコマンドプロンプトでは `set NODE_ENV=production&& npm start`)。
開発用の `npm run dev`(画面は 5173)でも、待合室の招待 URL は LAN の IP に置き換わるので、同じネットワークの友達は入れます。
