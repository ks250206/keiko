---
title: シナリオ設計と検証ステップ
description: Keiko の完全一致ロケーター、ブラウザ操作（訪問・クリック・入力・キー操作・再読み込み）、期待値アサーション、待機上限、スイート検証規則を解説します。
---

Keiko のテストは **ロケーター（`Locator`）**、**ステップ（`Step`）**、**シナリオ（`Scenario`）**、**スイート（`Suite`）** の 4 つの要素で組み立てます。すべて Shiki のイミュータブルな値として定義され、ドライバが先頭から順にブラウザ上で解釈・実行します。

## ロケーター（`Locator`）

Keiko は CSS セレクターや XPath ではなく、ユーザーや支援技術が画面上で認識する **ロール・ラベル・表示テキスト** で要素を特定します。

| 関数 | 生成する値 | Playwright での解決方法 |
| --- | --- | --- |
| `keiko.role(kind, name)` | `Locator.Role(kind, name)` | `page.getByRole(kind, { name, exact: true })` |
| `keiko.label(name)` | `Locator.Label(name)` | `page.getByLabel(name, { exact: true })` |
| `keiko.text(value)` | `Locator.Text(value)` | `page.getByText(value, { exact: true })` |

```shiki
import keiko.{role, label, text}

let submit_btn = role("button", "新規予約")
let dialog = role("dialog", "新規予約")
let title_input = label("予約名")
let item_text = text("企画会議")
```

### 完全一致と strictness（厳密モード）

- すべてのロケーターは **`exact: true`（完全一致）** で照合されます。部分一致で意図しない要素を拾う事故を防ぎます。
- ロケーターは値として変数に保持して再利用できますが、ドライバは **各ステップの実行ごとに要素を新しく再検索** します。画面の再描画で DOM ノードが差し替わっても古い参照になりません。
- 条件に一致する要素が 2 つ以上ある場合は Playwright の strictness エラーで失敗し、診断 JSON の `actual` に `"2 matches"` のように件数が記録されます。

:::tip
同じ入力欄に対して `fill`・`value`・`press` と続けて操作したい場合は、`let title = keiko.label("予約名")` のように変数へ束縛しておくと記述の重複とタイプミスを減らせます。
:::

## 操作ステップと画面遷移

`keiko.scenario(name)` で空のシナリオを作り、メソッドチェーンでステップを積み上げます。各メソッドは元の `Scenario` を変更せず、ステップを追加した新しい `Scenario` を返します。

| メソッド | 追加される `Step` | ブラウザ上の動作 |
| --- | --- | --- |
| `.visit(path)` | `Step.Visit(path)` | `origin + path` へ移動（`page.goto`）。HTTP ステータスが 2xx 以外なら失敗 |
| `.click(target)` | `Step.Click(target)` | 対象要素がクリック可能になるまで待機してクリック（`locator.click`） |
| `.fill(target, value)` | `Step.Fill(target, value)` | 入力欄をクリアして文字列を入力（`locator.fill`） |
| `.press(target, key)` | `Step.Press(target, key)` | 対象要素へキーボード入力を送信（`locator.press`、例：`"Enter"`, `"Escape"`） |

### 画面の読み込みと再訪問（リロード検証）

各シナリオの **最初のステップは必ず `.visit(path)`** である必要があります。また、シナリオの途中で再び `.visit(path)` を呼ぶと、そのパスへ再読み込み・再遷移できるため、永続化や `localStorage` の維持を確認するテストを簡潔に書けます。

次の例（`examples/booking/src/external.shiki`）では、フォーム送信後に `/bookings` へ遷移したあと、もう一度 `.visit("/bookings")` を実行して再訪時にもサーバー上の予約が残っていることを検証しています。

```shiki
import keiko.{Scenario, scenario, text, role, label}

fn reserve() -> Scenario {
  scenario("save and reload")
    .visit("/")
    .fill(label("予約名"), "企画会議")
    .click(role("button", "登録"))
    .url("/bookings")
    .visible(text("企画会議"))
    .visit("/bookings")
    .visible(text("再訪"))
    .visible(text("企画会議"))
}
```

`.visit(path)` の実行時に HTTP レスポンスがエラー（404 や 500 など `!response.ok()`）を返した場合は `HTTP 404` のようなエラーでステップが失敗します。接続拒否やタイムアウト超過もステップ失敗として証跡が保存されます。

### キーボード操作によるフォーム送信・ダイアログ操作

`.press(target, key)` を使うと、フォームの `Enter` 送信やモーダルダイアログの `Escape` 閉じといったキーボード操作もそのまま検証できます。

```shiki
import keiko

pub fn iroha() -> keiko.Suite {
  let test = keiko.scenario("open and close Iroha")
    .visit("/")
    .click(keiko.role("button", "予約フォームを開く"))
    .visible(keiko.role("dialog", "新規予約"))
    .press(keiko.role("button", "閉じる"), "Escape")
    .click(keiko.role("button", "EN"))
    .visible(keiko.text("Forms & dialogs"))
  keiko.suite("../iroha/dist", [test]).unwrap()
}
```

## 期待値アサーションと待機上限

Keiko の期待値検証はすべて Playwright の自動再試行付きアサーション（`expect(...)`）を使っており、非同期描画やネットワーク応答の完了をシナリオの待機上限（`timeout_ms`）まで待ち続けます。

| メソッド | 追加される `Step` | 検証内容（期待状態になるまで自動再試行） |
| --- | --- | --- |
| `.visible(target)` | `Step.Visible(target)` | 対象要素が表示状態であること（`expect(locator).toBeVisible`） |
| `.value(target, expected)` | `Step.Value(target, expected)` | 入力要素の値が `expected` と完全一致すること（`expect(locator).toHaveValue`） |
| `.url(path)` | `Step.Url(path)` | 現在の URL が `origin + path` と完全一致すること（`expect(page).toHaveURL`） |
| `.timeout(ms)` | —（`timeout_ms` を更新） | シナリオ内の各操作・検証の待機上限をミリ秒で設定（既定 `5000`） |

### `url(path)` の照合範囲

`.url(path)` は、現在の配信オリジンと `path` を結合した完全な URL を照合します。パスだけでなく **クエリ文字列（`?page=2`）やフラグメント（`/#bookings`）も含めて厳密に一致** する必要があります。

### `timeout(ms)` の適用範囲

- `keiko.scenario(name)` の既定値は **`5000` ミリ秒** です。
- `.timeout(ms)` はシナリオ全体の設定フィールド `timeout_ms` を上書きするため、チェーンのどこで呼んでも同じシナリオ内のすべてのステップ（`visit`・操作・アサーション）の待機上限として適用されます。
- 意図的に失敗を検証したいシナリオでは `.timeout(1200)` のように短く設定すると、待ち時間を抑えつつ確実にタイムアウトを確認できます。
- 有効な範囲は `1` から `2147483647`（32 ビット符号付き整数の上限）です。

## 共通手順を関数で再利用する

`Scenario` はイミュータブルな構造体なので、共通の操作列をヘルパー関数に切り出し、そこから派生した正常系・失敗系シナリオを安全に作れます。

```shiki
import keiko
import keiko.{Suite, Scenario, scenario, role, label, text}

fn register(name: String) -> Scenario {
  let title = label("予約名")
  scenario(name)
    .visit("/")
    .visible(text("予約はありません"))
    .click(role("button", "新規予約"))
    .fill(title, "企画会議")
    .value(title, "企画会議")
    .press(title, "Enter")
    .url("/#bookings")
    .visible(text("企画会議"))
}

pub fn failures() -> Suite {
  keiko.suite("examples/booking/web", [
    register("missing confirmation").visible(text("承認済み")).timeout(1200),
    scenario("wrong URL").visit("/").url("/#other").timeout(1200),
  ]).unwrap()
}
```

このように元の `register(...)` を変更せずに `.visible(...)` や `.timeout(...)` を追加できるため、同じファイル内に `suite()`（通常検証）と `failures()`（失敗証跡やエッジケースの検証）を共存させられます。

## スイート構築時の検証ルール

`keiko.suite(directory, scenarios)` と `keiko.external_suite(scenarios)` は `Result[Suite, String]` を返し、ブラウザを起動する前に計画の不備をすべて弾きます。

| 条件 | 違反時の戻り値 |
| --- | --- |
| `suite` の `directory` が空文字または空白のみ | `Err("expected a static directory")` |
| `scenarios` が空配列 `[]` | `Err("expected at least one scenario")` |
| シナリオ名が空白のみ、またはスイート内で重複 | `Err("scenario names must be nonempty and unique")` |
| `timeout_ms < 1` または `timeout_ms > 2147483647` | `Err("expected a positive timeout within timer range")` |
| シナリオが空、または最初のステップが `Step.Visit(_)` 以外 | `Err("each scenario must start with visit")` |
| `Visit` / `Url` のパスが `/` 始まりでない、`//` 始まり、または `\` を含む | `Err("expected a local path starting with /")` |

:::note
`Visit` と `Url` に外部オリジン（`https://example.com/` や `//example.com`）や相対パス（`relative`）を書けない設計になっているため、テストが意図せず対象アプリ外のオリジンへ遷移することを防ぎます。ドライバ側でも `new URL(value, origin).origin !== origin` を二重チェックしています。
:::

### `shiki test` でテスト計画そのものを検証する

`Scenario` と `Suite` は純粋な Shiki データなので、ブラウザを動かさずに `shiki test` でステップ列やバリデーション結果を高速に単体テストできます。

```shiki
import keiko
import keiko.{scenario, role, label, text, Step, Locator}

@test fn plan_builds_expected_steps() {
  let input = label("予約名")
  let s = scenario("reserve")
    .visit("/")
    .fill(input, "朝会")
    .visible(text("朝会"))
    .timeout(700)
  assert s.timeout_ms == 700
  assert s.steps == [
    Step.Visit("/"),
    Step.Fill(Locator.Label("予約名"), "朝会"),
    Step.Visible(Locator.Text("朝会")),
  ]
  assert keiko.suite("web", [s]).is_ok()
}
```

## シナリオ間の状態分離

Keiko のドライバは、スイート内の各シナリオを実行するたびに `browser.newContext()` で新しい `BrowserContext` を作成し、成功時も失敗時も終了後に `context.close()` で破棄します。

- **ブラウザ側の状態（分離される）**：Cookie、`localStorage`、`sessionStorage`、キャッシュなどはシナリオ間で一切共有されません。あるシナリオが途中で失敗しても、後続のシナリオはクリーンなブラウザ状態で続行されます。
- **サーバー側の状態（アプリ側で管理）**：`--base-url` で起動済みのサーバーに接続する場合、サーバーのメモリやデータベースに書き込まれたデータはブラウザを閉じても残ります。`examples/booking/src/external.shiki` のように、テスト専用の DB や初期化済みプロセスを用意して実行してください。
