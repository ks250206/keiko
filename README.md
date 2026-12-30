# Keiko（稽古）

Shiki Edition 2026 でブラウザの E2E テストを書くためのライブラリです。Shiki で操作と期待値を指定し、Node.js のドライバーが Playwright と Chromium で実行します。静的ファイルの配信と、起動済みの Web アプリへの接続に対応しています。

## 予約サンプルを実行する

[Shiki CLI 0.14.0](https://github.com/ks250206/shiki-lang/releases/tag/v0.14.0) と [0.14.1](https://github.com/ks250206/shiki-lang/releases/tag/v0.14.1)、Node.js 24、npm、Chromium で動作確認しています。検証スクリプトは Bash を使います。開発・実行とも Python は不要です。

```sh
git clone https://github.com/ks250206/keiko.git
cd keiko
npm ci
npx playwright install --with-deps chromium --only-shell
npm run demo
```

既存の Chromium を使う場合はブラウザのインストールを省略し、`export CHROMIUM_PATH=/usr/bin/chromium` のように実行ファイルを指定できます。

```text
PASS register a booking
PASS next context starts empty
2 passed, 0 failed
```

[予約画面](examples/booking/web/index.html) は登録後に URL を更新し、一覧への反映を 350 ミリ秒遅らせます。[テスト](examples/booking/src/lib.shiki) は画面の状態を待ちます。次のシナリオでは同じサイトを開き、前の予約が残っていないことを確認します。

## Shiki でテストを書く

```shiki
import keiko

pub fn suite() -> keiko.Suite {
  let title = keiko.label("予約名")
  let booking = keiko.scenario("register")
    .visit("/")
    .click(keiko.role("button", "新規予約"))
    .fill(title, "企画会議")
    .value(title, "企画会議")
    .press(title, "Enter")
    .url("/#bookings")
    .visible(keiko.text("企画会議"))
  keiko.suite("examples/booking/web", [booking]).unwrap()
}
```

自分のプロジェクトで使う場合は、Keiko を同じ親ディレクトリに置き、Keiko 側で `npm ci` とブラウザの準備を済ませます。アプリ側で次を実行します。

```sh
shiki add keiko --path ../keiko
node ../keiko/driver/cli.mjs src/e2e.shiki
```

上記の例を `src/e2e.shiki` に保存し、`keiko.suite` の第 1 引数をアプリの静的ファイルのディレクトリに変更してください。パスはコマンドの作業ディレクトリを基準に解決します。ドライバーは `shiki build --target js` で一時的な ES モジュールを生成し、公開関数 `suite()` を呼びます。

| API | 動作 |
| --- | --- |
| `role(kind, name)` | ロールとアクセシブルな名前で検索 |
| `label(name)` / `text(value)` | ラベルまたは表示テキストで検索 |
| `visit(path)` | ローカルの絶対パスを開く。各シナリオの最初に指定 |
| `click(target)` / `fill(target, value)` / `press(target, key)` | クリック、文字列入力、キー操作 |
| `visible(target)` / `value(target, expected)` / `url(path)` | 表示、入力値、URL が期待と一致するまで再試行 |
| `timeout(ms)` | シナリオ内の各操作・検証の待機上限を設定。既定は 5,000 ミリ秒 |

ロケーターは完全一致で、操作ごとに再検索します。複数の要素に一致すると Playwright の strictness エラーになります。`url` はクエリとフラグメントも含めて照合します。シナリオ名はスイート内で一意にしてください。

## 起動済みのサーバーをテストする

アプリを起動し、リクエストを受け付ける状態になってから `--base-url` を指定します。例えば [Hare Rooms](https://github.com/ks250206/shiki-examples/tree/main/room-booking) を別の端末で起動し、Keiko のルートから次を実行します。サンプルは予約を登録するため、新しいテスト用 DB で試してください。

```sh
node driver/cli.mjs ../shiki-examples/room-booking/e2e/src/lib.shiki --base-url http://localhost:4173
```

- `--base-url` には HTTP または HTTPS のオリジンを指定します。ポートと末尾の `/` は省略できます。認証情報、ルート以外のパス、クエリ、フラグメントは指定できません。
- `visit("/bookings")` と `url("/bookings")` は同じオリジンを基準にします。パスやクエリは各ステップに書きます。
- 外部サーバーの起動、準備完了の確認、終了は呼び出し側が管理します。Keiko は静的ディレクトリを参照せず、成功時も失敗時も接続先を停止しません。接続拒否や `timeout(ms)` を超えたページ移動はステップの失敗です。

既存の `keiko.suite("dist", [booking])` にも接続先を指定できます。指定を省略すると従来どおり静的ファイルを配信します。外部サーバーだけで使う場合は、上の Shiki 例の最後の行を `keiko.external_suite([booking]).unwrap()` に変更します。この形式ではディレクトリが不要で、接続先の指定を忘れると終了コード 2 になります。

JavaScript からは、Shiki の JS 出力が返すスイートを `run` に渡します。戻り値は失敗したシナリオの件数です。

```js
import { run } from "./driver/chromium.mjs";
import { suite } from "./suite.mjs"; // shiki build ... --target js -o suite.mjs

const failures = await run(suite(), { baseUrl: "http://localhost:4173" });
process.exitCode = failures ? 1 : 0;
```

### CI での実行例

[サンプルサーバー](examples/booking/server.mjs) は待受開始時に接続先を 1 行出力します。次の Bash スクリプトはその行を待ち、[登録と再読み込みのシナリオ](examples/booking/src/external.shiki) を実行します。事前に上記の手順で依存パッケージと Chromium を用意してください。

```bash
set -euo pipefail
coproc APP { exec node examples/booking/server.mjs; }
pid=$APP_PID
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
read -r -t 10 origin <&"${APP[0]}"
node driver/cli.mjs examples/booking/src/external.shiki --base-url "$origin"
```

## 失敗の確認

```sh
npm run demo:fail
```

これは意図的に失敗する例です。表示、入力値、URL の 3 件が失敗し、直前の失敗からの状態分離を確認する 1 件は成功します。コマンドは終了コード 1 で終了します。

| 終了コード | 意味 |
| --- | --- |
| 0 | 全シナリオ成功 |
| 1 | 1 件以上の操作または検証が失敗 |
| 2 | コンパイル、スイート定義、ドライバー起動などの実行環境エラー |

失敗ごとに `keiko-results/run-*/case-N.json` と同名の PNG を保存します。N は 1 から始まるシナリオ番号です。JSON にはシナリオ名、操作の位置と種類、対象、待機上限、期待値、実測値、現在の URL、Playwright のエラーを記録します。画面を取得できない場合は `captureError` を残します。

例えば次の画面では「企画会議」は登録済みですが、意図的に期待した「承認済み」は表示されず、`expected` は `visible`、`actual` は `not found` になります。

![失敗時の予約画面](docs/booking-failure.png)

シナリオごとに新しい BrowserContext を作成し、失敗時も記録後に閉じます。後続のシナリオを実行してからブラウザと Keiko 自身が起動した静的サーバーを終了します。Cookie や localStorage は分離されます。外部サービスや DB の状態はアプリ側で管理してください。記録には入力値や画面が含まれるため、テスト専用データを使用してください。

### CLI のオプション

```sh
npm run keiko -- examples/booking/src/lib.shiki --suite failures --output ./reports
```

- `--suite NAME` で公開関数を選択します。
- `--base-url ORIGIN` で起動済みのサーバーに接続します。
- `--output DIR` で記録の保存先を変更します。
- `--headed` でブラウザを表示します。画面環境と通常版 Chromium が必要です。Playwright で導入する場合は `npx playwright install chromium` を使います。

### Miyabi と Iroha で試す

[追加サンプル](examples/booking/src/related.shiki) は、同じ親ディレクトリにある [Miyabi](https://github.com/ks250206/miyabi/pull/2) と [Iroha](https://github.com/ks250206/iroha/pull/2) のビルド済み `dist/` を使います。各リポジトリで `npm ci` と `npm run build` を実行後、Keiko のルートで実行します。

```sh
npm run keiko -- examples/booking/src/related.shiki --suite miyabi
npm run keiko -- examples/booking/src/related.shiki --suite iroha
```

## CI

`scripts/check.sh` でライブラリと予約サンプルの `shiki fmt --check`、`shiki check`、`shiki lint`、`shiki test` を実行し、ヘッドレス Chromium で CLI の終了コード、JSON と PNG、状態分離、サーバー終了を検証します。[GitHub Actions](.github/workflows/ci.yml) では同梱サンプルの記録を `keiko-evidence` として 7 日間保存します。
