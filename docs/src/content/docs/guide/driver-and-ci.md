---
title: ドライバ CLI・証跡・CI 連携
description: driver/cli.mjs のオプション、--base-url の仕様、終了コード、失敗時の JSON とスクリーンショット証跡、JavaScript API、GitHub Actions での実行構成を解説します。
---

Keiko の実行エンジンは Node.js 製のドライバ（`driver/cli.mjs`・`driver/chromium.mjs`・`driver/fixture.mjs`）で構成されています。Shiki ソースのコンパイルから配信・Chromium 制御・失敗証跡の保存・終了コードの返却までを一貫して担います。

## ドライバ CLI（`driver/cli.mjs`）

### 基本構文

```sh
node driver/cli.mjs <tests.shiki> [--base-url ORIGIN] [--suite NAME] [--output DIR] [--headed]
```

Keiko リポジトリ内では `npm run keiko -- ...` 経由でも呼び出せます。

```sh
npm run keiko -- examples/booking/src/lib.shiki --suite failures --output ./reports
```

### オプションと環境変数

| 指定 | 既定値 | 説明 |
| --- | --- | --- |
| `<tests.shiki>`（必須・1 件） | — | `keiko.Suite` を返す公開関数を含む Shiki ファイルのパス |
| `--suite NAME` | `"suite"` | 実行する公開関数名（`pub fn <NAME>() -> keiko.Suite`） |
| `--base-url ORIGIN` | なし | 起動済みサーバーの HTTP / HTTPS オリジン。指定時は静的配信を行わない |
| `--output DIR` | `"keiko-results"` | 失敗時の証跡ディレクトリ（`run-*`）を作成する親ディレクトリ |
| `--headed` | `false` | ブラウザウィンドウを表示して実行する（通常版 Chromium と画面環境が必要） |
| `CHROMIUM_PATH`（環境変数） | なし | 既存の Chromium 実行ファイルパスを指定（Playwright 同梱版の代わりに起動） |

:::note
`--headed` を指定して実画面で動きを確認したい場合は、ヘッドレス専用シェルではなく通常版の Chromium が必要です。Playwright で導入する場合は `npx playwright install chromium` を実行してください。
:::

### `--base-url` の厳密なオリジン規則

`--base-url` には **HTTP または HTTPS のオリジンのみ** を指定できます。ポート番号と末尾の `/` は省略可能で、末尾の `/` は自動的に正規化されます。

- **許可される例**：`http://localhost:4173`、`http://127.0.0.1:8080/`、`https://staging.example.org`
- **拒否される例（終了コード `2`）**：
  - スキーム省略や HTTP(S) 以外（`localhost:8080`、`file:///tmp`）
  - 認証情報を含む URL（`https://user:pass@example.org`）
  - ルート以外のパス・クエリ・フラグメント（`https://example.org/subdir`、`https://example.org?`、`https://example.org/#section`）
  - 不正なポート（`http://example.org:0`、`https://example.org:65536`、`http://example.org:`）

`--base-url` を指定した場合、Keiko は `suite.directory` を参照せず（存在しないディレクトリが設定されていても無視します）、静的サーバーも起動しません。また、テスト終了時に外部サーバーを停止することもしません。

## 終了コードとコンソール出力

| 終了コード | 意味 |
| --- | --- |
| `0` | すべてのシナリオが成功 |
| `1` | 1 件以上のシナリオで操作または期待値検証が失敗 |
| `2` | 引数エラー、`shiki build` 失敗、公開関数未定義、`--base-url` 不正・未指定、静的ディレクトリ不正、ドライバ起動失敗などの実行環境エラー |

正常時・失敗時のコンソール出力形式は次のとおりです。

```text
Serving http://127.0.0.1:43210
PASS register a booking
PASS next context starts empty
2 passed, 0 failed
```

外部サーバー使用時は先頭行が `Using http://127.0.0.1:43210` になります。ステップが失敗した場合は標準エラー出力に次の 1 行が出力されます。

```text
FAIL missing confirmation step 9 Visible expected "visible" received "not found" keiko-results/run-xxxxxx/case-1.json
```

## 失敗時の証跡（JSON とスクリーンショット）

1 件でもシナリオが失敗すると、Keiko は `<output>/run-XXXXXX/` ディレクトリを作成し、失敗したシナリオごとに **`case-N.json`** と **`case-N.png`** を保存します（`N` は 1 から始まるシナリオ番号です）。すべてのシナリオが成功した実行では証跡ディレクトリを作成しません。

### スクリーンショット（`case-N.png`）

失敗したステップの直後、`BrowserContext` を閉じる前に `page.screenshot({ fullPage: true, timeout: 5000 })` でページ全体を撮影します。

たとえば予約デモの失敗スイート（`npm run demo:fail`）の 1 件目では、「企画会議」は登録されたものの、意図的に期待した「承認済み」が表示されず、`expected` が `"visible"`、`actual` が `"not found"` となって次のような画面が保存されます。

<img src="../../booking-failure.png" alt="失敗時の予約画面（booking-failure.png）" style="border-radius: 10px; border: 1px solid var(--line);" />

スクリーンショットの取得自体が失敗した場合（ページが閉じられた後など）は、`case-N.json` の `screenshot` が `null` になり、理由が `captureError` フィールドに記録されます。

### 診断レポート（`case-N.json`）

診断 JSON には、再試行を新たに開始せず失敗直前の実測状態を記録します。

```json
{
  "scenario": "missing confirmation",
  "caseNumber": 1,
  "step": 9,
  "operation": "Visible",
  "target": {
    "tag": "Text",
    "value": "承認済み"
  },
  "timeoutMs": 1200,
  "expected": "visible",
  "actual": "not found",
  "url": "http://127.0.0.1:43210/#bookings",
  "error": "expect(locator).toBeVisible() failed\n...",
  "screenshot": "case-1.png"
}
```

`actual` の値は失敗した操作の種類に応じて次のように自動判定されます。

- **`Visit` / `Url`**：失敗時点の `page.url()`
- **ロケーターを使う操作（`Click` / `Fill` / `Press` / `Visible` / `Value`）**：
  - 一致要素が 0 件 → `"not found"`
  - 一致要素が 2 件以上 → `"<件数> matches"`（例：`"2 matches"`）
  - 一致要素が 1 件で `Fill` または `Value` → 現在の入力値（`locator.inputValue({ timeout: 500 })`）
  - 一致要素が 1 件で非表示 → `"hidden"`
  - 一致要素が 1 件で `Visible` 以外かつ無効状態 → `"disabled"`
  - 上記以外 → `"visible"`
- 実測値の取得自体が例外を送出した場合 → `"unavailable"`

:::caution
`case-N.json` と `case-N.png` には入力した値や表示中の画面内容がそのまま記録されます。認証情報や個人情報を含む本番データは使わず、必ずテスト専用データで実行してください。
:::

## 組み込み静的サーバーの仕様（`driver/fixture.mjs`）

`--base-url` を省略したとき、ドライバは `driver/fixture.mjs` の `serve(directory)` で一時的な HTTP サーバーを起動します。

- `127.0.0.1` の空きポート（ポート `0`）で待ち受けます。
- リクエストパスが `/` で終わる場合は `index.html` を補完します。
- `realpath` と `relative` で実パスを解決し、ルートディレクトリ外へのパストラバーサル（`..`）は `404` で拒否します。
- 対応 MIME タイプ：`.html`（`text/html; charset=utf-8`）、`.js` / `.mjs`（`text/javascript`）、`.css`（`text/css`）、`.json`（`application/json`）、`.svg`（`image/svg+xml`）、`.png`（`image/png`）、`.jpg`（`image/jpeg`）、`.woff2`（`font/woff2`）、その他は `application/octet-stream`。
- 全シナリオ終了後（例外発生時を含む）に `server.close()` と `server.closeAllConnections()` で確実に停止します。

## JavaScript から直接実行する

Shiki ファイルをあらかじめ `shiki build --target js` で ES モジュール化している場合や、Node.js のテストランナーから組み込みたい場合は、`driver/chromium.mjs` の `run` 関数を直接呼び出せます。

```js
import { run } from "./driver/chromium.mjs";
import { suite } from "./suite.mjs"; // shiki build ... --target js -o suite.mjs

const failures = await run(suite(), {
  baseUrl: "http://localhost:4173",
  output: "./reports",
  headed: false,
});
process.exitCode = failures ? 1 : 0;
```

`run` の戻り値は失敗したシナリオ件数（`number`）です。すべてのシナリオが成功すれば `0` を返します。

## CI・GitHub Actions での実行

### 起動済みサーバーと組み合わせる Bash パターン

外部サーバーの起動・準備完了待ち・テスト後の終了は呼び出し側で管理します。たとえば同梱の `examples/booking/server.mjs` は待受開始時にオリジン（`http://127.0.0.1:<port>`）を標準出力へ 1 行出力するため、Bash の `coproc` と `trap` で安全に連携できます。

```bash
set -euo pipefail
coproc APP { exec node examples/booking/server.mjs; }
pid=$APP_PID
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
read -r -t 10 origin <&"${APP[0]}"
node driver/cli.mjs examples/booking/src/external.shiki --base-url "$origin"
```

### GitHub Actions ワークフロー例

Keiko 本体の CI（`.github/workflows/ci.yml`）では、Shiki CLI 0.15.2 と Node.js 24、Playwright の Chromium シェルを導入したうえで `scripts/check.sh` を実行し、失敗証跡を `actions/upload-artifact` で 7 日間保存しています。

```yaml
name: E2E
on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  e2e:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v6
        with:
          persist-credentials: false
      - name: Install Shiki 0.15.2
        run: |
          name=shiki-0.15.2-x86_64-unknown-linux-gnu
          curl -fsSL --retry 3 -o "$RUNNER_TEMP/$name.zip" \
            "https://github.com/ks250206/shiki-lang/releases/download/v0.15.2/$name.zip"
          echo "1d0267dce122ad89c2c5f93e027d6d1f836d62ff78d3d51b2ace87492a6845ce  $RUNNER_TEMP/$name.zip" | sha256sum -c -
          unzip -q "$RUNNER_TEMP/$name.zip" -d "$RUNNER_TEMP"
          echo "$RUNNER_TEMP/$name" >> "$GITHUB_PATH"
      - uses: actions/setup-node@v6
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npx playwright install --with-deps chromium --only-shell
      - run: scripts/check.sh
        env:
          KEIKO_TEST_OUTPUT: ${{ runner.temp }}
      - name: Upload failure evidence
        if: always()
        uses: actions/upload-artifact@v7
        with:
          name: keiko-evidence
          path: ${{ runner.temp }}/keiko-*/run-*/*
          if-no-files-found: ignore
          retention-days: 7
```

`scripts/check.sh` は次の検証を一括で行います。

1. ルートパッケージ `.` と `examples/booking` に対して `shiki fmt --check`、`shiki check`、`shiki lint`、`shiki test` を実行
2. `npm test`（`node --test tests/*.test.mjs`）を実行し、ヘッドレス Chromium で終了コード `0` / `1` / `2`、JSON と PNG 証跡、状態分離、`--base-url` 検証、タイムアウト、静的サーバーの停止を自動確認

### Miyabi・Iroha との連携

同じ親ディレクトリに [Miyabi](https://ks250206.github.io/miyabi/) や [Iroha](https://ks250206.github.io/iroha/) をチェックアウトしてビルド（`npm ci && npm run build`）しておくと、同梱の `examples/booking/src/related.shiki` を使ってそれぞれの `dist/` に対するスモーク E2E テストを実行できます。

```sh
npm run keiko -- examples/booking/src/related.shiki --suite miyabi
npm run keiko -- examples/booking/src/related.shiki --suite iroha
```
