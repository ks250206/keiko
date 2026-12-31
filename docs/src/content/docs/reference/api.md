---
title: API・CLI リファレンス
description: keiko モジュール（src/lib.shiki）の全公開型・関数・メソッド、ドライバ CLI（driver/cli.mjs）、JavaScript ドライバ API、失敗証跡 JSON スキーマの完全リファレンス。
---

`keiko` パッケージ（`src/lib.shiki`）が公開するすべての `pub` シンボルと、Node.js ドライバ（`driver/cli.mjs`・`driver/chromium.mjs`・`driver/fixture.mjs`）の仕様一覧です。Shiki 側からは `import keiko`（または `import keiko.{Suite, Scenario, scenario, role, label, text}` など）で利用します。

---

## Shiki モジュール：`keiko`（`src/lib.shiki`）

### ロケーター型と関数

#### `Locator`

```shiki
pub enum Locator {
  Role(String, String),
  Label(String),
  Text(String),
}
```

完全一致（`exact: true`）で要素を検索するロケーターを表す列挙型です。

| バリアント | 説明 | Playwright の対応 |
| --- | --- | --- |
| `Role(kind, name)` | ARIA ロール `kind` とアクセシブルな名前 `name` の完全一致 | `page.getByRole(kind, { name, exact: true })` |
| `Label(name)` | フォームコントロールの関連ラベル `name` の完全一致 | `page.getByLabel(name, { exact: true })` |
| `Text(value)` | 正規化済み表示テキスト `value` の完全一致 | `page.getByText(value, { exact: true })` |

#### `role`

```shiki
pub fn role(kind: String, name: String) -> Locator
```

`Locator.Role(kind, name)` を生成するヘルパー関数です。

#### `label`

```shiki
pub fn label(name: String) -> Locator
```

`Locator.Label(name)` を生成するヘルパー関数です。

#### `text`

```shiki
pub fn text(value: String) -> Locator
```

`Locator.Text(value)` を生成するヘルパー関数です。

---

### ステップ型

#### `Step`

```shiki
pub enum Step {
  Visit(String),
  Click(Locator),
  Fill(Locator, String),
  Press(Locator, String),
  Visible(Locator),
  Value(Locator, String),
  Url(String),
}
```

ブラウザドライバが先頭から順に実行する操作・期待値検証の単位です。各ステップでロケーターは毎回新しく解決されます。

| バリアント | 動作 | 失敗条件の例 |
| --- | --- | --- |
| `Visit(path)` | `origin + path` へ移動（`page.goto`） | 接続拒否、タイムアウト、HTTP ステータスが 2xx 以外 |
| `Click(target)` | 対象要素をクリック（`locator.click`） | 要素未発見、複数一致、非表示・無効のままタイムアウト |
| `Fill(target, value)` | 対象入力欄へ `value` を入力（`locator.fill`） | 要素未発見、複数一致、編集不可のままタイムアウト |
| `Press(target, key)` | 対象要素へキー `key` を送信（`locator.press`） | 要素未発見、複数一致、タイムアウト |
| `Visible(target)` | 対象要素が表示されるまで待機（`toBeVisible`） | 待機上限内に表示されない、複数一致 |
| `Value(target, expected)` | 対象入力欄の値が `expected` と一致するまで待機（`toHaveValue`） | 待機上限内に期待値と一致しない |
| `Url(path)` | ページ URL が `origin + path` と一致するまで待機（`toHaveURL`） | 待機上限内にクエリ・フラグメント含め一致しない |

---

### シナリオ型・関数・メソッド

#### `Scenario`

```shiki
pub struct Scenario {
  pub name: String,
  pub steps: Array[Step],
  pub timeout_ms: Int,
}
```

1 つの独立したブラウザテストシナリオを表す構造体です。実行時にはシナリオごとに新しい `BrowserContext` が割り当てられます。

| フィールド | 型 | 説明 |
| --- | --- | --- |
| `name` | `String` | スイート内で一意かつ空白以外の文字を含むシナリオ名 |
| `steps` | `Array[Step]` | 実行するステップの配列（先頭は必ず `Step.Visit`） |
| `timeout_ms` | `Int` | シナリオ内の各操作・期待値検証の待機上限（ミリ秒、既定 `5000`） |

#### `scenario`

```shiki
pub fn scenario(name: String) -> Scenario
```

名前 `name`、`steps: []`、`timeout_ms: 5000` で新しい `Scenario` を作成します。

#### `impl Scenario` メソッド

すべてのメソッドは `self` を変更せず、新しい `Scenario` を返します。

```shiki
impl Scenario {
  pub fn timeout(self: Self, ms: Int) -> Self
  pub fn visit(self: Self, path: String) -> Self
  pub fn click(self: Self, target: Locator) -> Self
  pub fn fill(self: Self, target: Locator, value: String) -> Self
  pub fn press(self: Self, target: Locator, key: String) -> Self
  pub fn visible(self: Self, target: Locator) -> Self
  pub fn value(self: Self, target: Locator, expected: String) -> Self
  pub fn url(self: Self, path: String) -> Self
}
```

| メソッド | 説明 |
| --- | --- |
| `timeout(ms)` | シナリオ内の各操作・検証（自動再試行を含む）の待機上限を `ms` ミリ秒に設定する |
| `visit(path)` | `Step.Visit(path)` を末尾に追加する。`path` は `/` で始まるローカル絶対パス |
| `click(target)` | `Step.Click(target)` を末尾に追加する |
| `fill(target, value)` | `Step.Fill(target, value)` を末尾に追加する |
| `press(target, key)` | `Step.Press(target, key)` を末尾に追加する |
| `visible(target)` | `Step.Visible(target)` を末尾に追加する |
| `value(target, expected)` | `Step.Value(target, expected)` を末尾に追加する |
| `url(path)` | `Step.Url(path)` を末尾に追加する。`path` は `/` で始まるローカル絶対パス（クエリ・フラグメント含む） |

---

### スイート型と構築関数

#### `Suite`

```shiki
pub struct Suite {
  pub directory: String,
  pub scenarios: Array[Scenario],
}
```

ドライバへ渡すテストスイート全体を表す構造体です。

| フィールド | 型 | 説明 |
| --- | --- | --- |
| `directory` | `String` | 静的配信するディレクトリパス。`external_suite` の場合は空文字列 `""` |
| `scenarios` | `Array[Scenario]` | 順に実行される検証済みシナリオ配列 |

#### `suite`

```shiki
pub fn suite(directory: String, scenarios: Array[Scenario]) -> Result[Suite, String]
```

静的ディレクトリ `directory` を一時的なループバックサーバーで配信する `Suite` を構築します。実行時に `--base-url`（または JS の `baseUrl`）が指定された場合は外部サーバーが優先されます。

#### `external_suite`

```shiki
pub fn external_suite(scenarios: Array[Scenario]) -> Result[Suite, String]
```

`directory: ""` の `Suite` を構築します。実行時には必ず `--base-url`（JavaScript API では `baseUrl`）の指定が必要で、未指定の場合はドライバがエラー（終了コード `2`）になります。

#### `suite` / `external_suite` の検証エラー一覧

| エラー文字列 | 発生条件 |
| --- | --- |
| `"expected a static directory"` | `suite` の `directory.trim()` が空（`external_suite` では発生しない） |
| `"expected at least one scenario"` | `scenarios` が空配列 |
| `"scenario names must be nonempty and unique"` | `name.trim()` が空、または同一スイート内に同名のシナリオがある |
| `"expected a positive timeout within timer range"` | `timeout_ms < 1` または `timeout_ms > 2147483647` |
| `"each scenario must start with visit"` | `steps` が空、または `steps[0]` が `Step.Visit(_)` ではない |
| `"expected a local path starting with /"` | `Step.Visit(path)` または `Step.Url(path)` の `path` が `/` 始まりでない、`//` 始まり、または `\` を含む |

---

## ドライバ CLI：`driver/cli.mjs`

### コマンド構文

```sh
node driver/cli.mjs <tests.shiki> [--base-url ORIGIN] [--suite NAME] [--output DIR] [--headed]
```

位置引数は Shiki ソースファイル 1 つのみ受け付けます（0 個または 2 個以上は終了コード `2`）。

### CLI オプション

| オプション | 型 | 既定値 | 説明 |
| --- | --- | --- | --- |
| `--suite NAME` | `string` | `"suite"` | コンパイル済み ES モジュールから呼び出す公開関数名 |
| `--base-url ORIGIN` | `string` | 未指定 | 接続先の HTTP / HTTPS オリジン（認証情報・ルート以外のパス・クエリ・フラグメント・ポート `0` は不可） |
| `--output DIR` | `string` | `"keiko-results"` | 失敗証跡ディレクトリ（`run-*`）の出力先 |
| `--headed` | `boolean` | `false` | ブラウザをヘッド付き（表示あり）で起動する |

### 環境変数

| 環境変数 | 説明 |
| --- | --- |
| `CHROMIUM_PATH` | Playwright 同梱ブラウザの代わりに起動する Chromium 実行ファイルのパス |

### 終了コード

| コード | 意味 |
| --- | --- |
| `0` | 全シナリオ成功 |
| `1` | 1 件以上のシナリオが失敗 |
| `2` | CLI 引数不正、`shiki build` 失敗、公開関数不足、スイートまたは `--base-url` 不正、環境エラー |

---

## JavaScript ドライバ API

### `run(suite, options?)`（`driver/chromium.mjs`）

```js
import { run } from "./driver/chromium.mjs";

const failures = await run(suite, {
  baseUrl: undefined,        // string | undefined
  output: "keiko-results",   // string
  headed: false,             // boolean
});
```

- **引数 `suite`**：Shiki を `--target js` でビルドしたモジュールから返される `keiko.Suite` オブジェクト（`scenarios` が空でなく、`baseUrl` 未指定時は `directory` が非空であること）。
- **引数 `options`**：
  - `baseUrl`：接続する外部サーバーの HTTP(S) オリジン。省略時は `serve(suite.directory)` を起動。
  - `output`：失敗証跡ディレクトリの親パス（既定 `"keiko-results"`）。
  - `headed`：`true` でブラウザウィンドウを表示（既定 `false`）。
- **戻り値**：`Promise<number>` — 失敗したシナリオ件数（全件成功なら `0`）。
- **例外**：スイート不正、`--base-url` 必須違反や不正オリジン、不正な `timeout_ms`、オリジン境界外への `Visit`/`Url` などは例外を投げます（CLI 経由では終了コード `2` に変換されます）。

### `serve(directory)`（`driver/fixture.mjs`）

```js
import { serve } from "./driver/fixture.mjs";

const app = await serve("dist");
// app.origin -> "http://127.0.0.1:<ephemeral-port>"
await app.close();
```

`directory` を `127.0.0.1` の空きポートで配信するループバック静的サーバーを起動します。`directory` がディレクトリでない場合は例外を投げます。

---

## 失敗証跡 JSON スキーマ（`case-N.json`）

失敗した各シナリオ（1 始まりの番号 `N`）について `<output>/run-*/case-N.json` に書き出される JSON オブジェクトのフィールド一覧です。

| フィールド | 型 | 説明 |
| --- | --- | --- |
| `scenario` | `string` | 失敗したシナリオ名 |
| `caseNumber` | `number` | 1 から始まるシナリオ番号（ファイル名 `case-N` と一致） |
| `step` | `number` | 失敗したステップの 1 始まり位置 |
| `operation` | `string` | ステップのタグ名（`"Visit"`, `"Click"`, `"Fill"`, `"Press"`, `"Visible"`, `"Value"`, `"Url"`） |
| `target` | `{ tag: string, value: string \| [string, string] }` | 対象ロケーター（`Visit` / `Url` では省略） |
| `timeoutMs` | `number` | 当該シナリオの待機上限（ミリ秒） |
| `expected` | `string` | 期待した状態または値（`url.href`、`"clickable"`、`"visible"`、入力文字列、`"press <key>"`） |
| `actual` | `string` | 失敗直前の実測値（URL、`"not found"`、`"<n> matches"`、入力値、`"hidden"`、`"disabled"`、`"visible"`、`"unavailable"`） |
| `url` | `string` | 失敗時点の `page.url()` |
| `error` | `string` | ANSI 制御文字を除去した Playwright のエラーメッセージ |
| `screenshot` | `string \| null` | 同ディレクトリ内の PNG ファイル名（`"case-N.png"`）。撮影失敗時は `null` |
| `captureError` | `string` | スクリーンショット撮影に失敗した場合のみ付与されるエラーメッセージ |
