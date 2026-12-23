# 公開の手順

公開するものは2つです。どちらも Render の無料プランで動きます。

| もの             | Render での名前     | 役割                                                                          |
| ---------------- | ------------------- | ----------------------------------------------------------------------------- |
| 画面(静的サイト) | `project-nova-play` | 友達に送る URL。眠らないので、開いてすぐ練習できる                            |
| ゲームサーバー   | `project-nova`      | 対戦の計算をする。15分使われないと眠る。今までの URL で開いた人には画面も配る |

画面を開くと、裏でサーバーを起こします。起きるまでの約1分は練習場で遊べ、準備ができると知らせが出ます。
招待 URL で開いた人は、起きしだい自動で待合室に入ります(眠っている間に部屋が消えていても、同じ URL で作り直します)。

## 無料プランで知っておくこと(2026-12-23 に公式ページで確認)

- ゲームサーバーは、15分間だれも使わないと眠ります。次に開かれると、約1分で起きます。遊んでいる間(WebSocket で通信している間)は眠りません
- ゲームサーバーを無料で動かせるのは、1か月に合計750時間までです。静的サイトはこの時間に入りません
- 送信量は、2つ合わせて1か月に5GBまでです。**支払い方法を登録していない場合、超えると月末まで止まります**
  - 目安:1人が15分遊ぶと約4MB、初めて開いた人の読み込みが約0.6MB
- ビルドは、2つ合わせて1か月に500分までです。main に push するたびに使います
- 地域は日本に近いシンガポールです。日本からの往復の遅延は、おおよそ70〜120msです
- 条件は変わることがあります:[無料プラン](https://render.com/docs/free)、[料金](https://render.com/pricing)

## すでに公開している場合:静的サイトを足す

`render.yaml` に静的サイトが書いてあるので、main に push すると Render が自動で作ります。人がするのは、確認と、URL を1つ入れることだけです。

1. https://dashboard.render.com を開き、左の「Blueprints」から、このリポジトリの Blueprint を選ぶ
   - 最新の Sync が成功していることを確かめます。自動で始まっていなければ「Manual sync」を押します
2. サービスの一覧に `project-nova-play`(Static Site)が増え、「Deployed」になるのを待つ(数分)
3. `project-nova-play` を開き、上のほうに出ている URL(`https://project-nova-play….onrender.com`)をコピーする
4. `project-nova`(Web Service)を開き、「Environment」で変数を1つ足して保存する
   - Key:`NOVA_PUBLIC_URL`
   - Value:3 でコピーした URL
   - 今までの URL で開いた人が作る招待 URL も、静的サイトの URL になります。保存すると、サーバーが入れ替わります
5. 3 の URL をブラウザで開き、「友達と遊ぶ」を押して待合室に入れることを確かめる
   - 友達には、これからこの URL を送ってください

### うまくいかないとき

- `project-nova-play` のビルドが、すぐに失敗する:サーバーの URL が渡っていません。`project-nova-play` の「Environment」に `VITE_SERVER_URL` を足し、値に `project-nova` の URL(`https://….onrender.com`)を入れて、作り直してください
- 「サーバーを起動しています」が3分以上消えない:`project-nova` の「Logs」に `[nova] server listening on port ...` と出ているか、`https://(サーバーの URL)/health` に `{"ok":true,"protocol":…}` と出るかを見てください
- 「サーバーを新しくしています」と出る:画面だけが先に新しくなった状態です。サーバーのビルドが終わると、自動でつながります
- 「新しい版があります」と出る:ページを読み込み直してください

## はじめて公開する場合

1. https://render.com で GitHub のアカウントを使って登録する(クレジットカードは要りません)
2. 「New +」→「Blueprint」を選び、リポジトリ project-nova とブランチ main を選んで「Apply」を押す
3. 上の「静的サイトを足す」の 2 から続ける

## 更新するとき

GitHub の main に push すると、Render が自動でビルドし直して入れ替えます(数分)。
サーバーが入れ替わると、遊んでいる人は切断されます。遊んでいないときに push してください。

通信の形(`shared/src/net.ts` と `MatchState.ts`)を変えたときは、`PROTOCOL` を1つ増やします(忘れると単体テストが知らせます)。
画面とサーバーの入れ替わりに数分の差があっても、番号が合うまで画面が待ちます。

## 数値を調整するとき

`tuning.json` をリポジトリの一番上に置くと、武器や経済の数値を上書きできます。書き方と一覧は `docs/tuning.md` にあります。
Render では、`tuning.json` を GitHub に push すると反映されます(サーバーだけがビルドし直されます)。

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
