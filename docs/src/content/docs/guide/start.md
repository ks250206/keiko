---
title: 導入とはじめの一歩
description: Keiko の環境構築、shiki.toml への追加、同梱の予約デモと最初のブラウザ E2E テストの実行手順。
---

**Keiko（稽古）** は、Shiki Edition 2026 でブラウザの E2E テストを書くためのライブラリです。テスト計画（ロケーター・操作・期待値・待機上限）を Shiki で型安全に記述し、同梱の Node.js ドライバが Playwright と Chromium で実ブラウザ検証を実行します。

- **型付きのテスト計画**：ロケーター・操作・期待値を Shiki の列挙型と構造体で記述し、スイート構築時に必須条件（先頭 `visit`、ローカルパス、シナリオ名の一意性など）を検証します。
- **2 つの配信モード**：静的ファイルを一時的なループバックサーバー（`127.0.0.1`）で自動配信する `keiko.suite` と、起動済みの Web アプリへ接続する `keiko.external_suite` / `--base-url` の両方に対応しています。
- **状態分離と失敗証跡**：シナリオごとに新しい `BrowserContext` を作成して Cookie や `localStorage` を分離し、失敗時は全画面スクリーンショット（`.png`）と診断レポート（`.json`）を自動で残します。

:::note
Keiko は **Shiki CLI v0.15.2**（Edition 2026）、**Node.js 24**、**npm**、**Chromium** で動作確認されています。検証スクリプトは Bash を使用し、開発・実行とも Python は不要です。
:::

## Keiko リポジトリの準備とデモ実行

まずは Keiko 本体を取得し、Playwright とヘッドレス実行用の Chromium を準備します。

```sh
git clone https://github.com/ks250206/keiko.git
cd keiko
npm ci
npx playwright install --with-deps chromium --only-shell
```

すでにシステムに Chromium がインストールされている場合はブラウザのダウンロードを省略し、環境変数 `CHROMIUM_PATH` で実行ファイルを指定できます。

```sh
export CHROMIUM_PATH=/usr/bin/chromium
```

準備ができたら、同梱の予約サンプル（`examples/booking`）を実行してみましょう。

```sh
npm run demo
```

次のような出力が得られ、終了コード `0` で終了します。

```text
Serving http://127.0.0.1:xxxxx
PASS register a booking
PASS next context starts empty
2 passed, 0 failed
```

このデモでは以下の 2 つのシナリオを順に実行しています。

1. `register a booking`：予約画面（`examples/booking/web/index.html`）を開いて「新規予約」をクリックし、「企画会議」を入力して `Enter` で登録します。アプリ側は登録後に URL ハッシュを `/#bookings` へ更新し、一覧描画を **350 ミリ秒遅延** させますが、Keiko は要素が表示されるまで自動再試行して成功します。
2. `next context starts empty`：新しい `BrowserContext` で同じ画面を開き、前のシナリオが `localStorage` に保存した予約が残っていない（「予約はありません」が表示され、入力欄も空である）ことを確認します。

### 失敗時の挙動も体験する

意図的に失敗するスイート `failures` も同梱されています。

```sh
npm run demo:fail
```

表示・入力値・URL の 3 シナリオが失敗して終了コード `1` になり、直前の失敗から状態が分離されていることを確認する 1 シナリオは成功します。失敗した 3 件それぞれについて `keiko-results/run-*/case-N.json` と `case-N.png` が保存されます。

## 自分のプロジェクトへ導入する

自分の Shiki プロジェクトから Keiko を使う場合は、`keiko` リポジトリを同じ親ディレクトリに配置し、あらかじめ `keiko` 側で `npm ci` と Chromium の準備を済ませておきます。

```text
workspace/
├── keiko/          # npm ci & Chromium 準備済み
└── my-app/         # 自分の Shiki プロジェクト
    ├── dist/       # テスト対象の静的ファイル（ビルド出力など）
    ├── shiki.toml
    └── src/
        └── e2e.shiki
```

アプリ側（`my-app/`）で依存関係を追加します。

```sh
shiki add keiko --path ../keiko
```

`shiki.toml` には次のように `[dependencies]` が記述されます。

```toml
[package]
name = "my_app"
version = "0.1.0"
edition = "2026"

[dependencies]
keiko = { path = "../keiko" }
```

## 最初のブラウザテストを書く

`src/e2e.shiki` を作成し、`keiko.Suite` を返す公開関数 `suite()` を定義します。`keiko.suite` の第 1 引数には配信する静的ディレクトリを指定してください（パスはコマンド実行時の作業ディレクトリを基準に解決されます）。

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
  keiko.suite("dist", [booking]).unwrap()
}
```

`my-app/` から Keiko の CLI ドライバを呼び出して実行します。

```sh
node ../keiko/driver/cli.mjs src/e2e.shiki
```

ドライバ内部では次の流れで処理が進みます。

1. 一時ディレクトリを作成し、`shiki build <指定ファイル> --target js -o <temp>/suite.mjs` を実行して ES モジュールを生成します。
2. 生成したモジュールを動的 `import` し、公開関数 `suite()`（`--suite NAME` で変更可能）を呼び出して `Suite` を取得します。
3. `--base-url` が未指定なら `suite.directory` を `127.0.0.1` の空きポートで静的配信し、Chromium を起動します。
4. 全シナリオを新しい `BrowserContext` で順に実行し、最後にブラウザ・静的サーバー・一時ディレクトリを確実にクリーンアップします。

:::tip
`keiko.suite(...)` や `keiko.external_suite(...)` は `Result[Suite, String]` を返します。シナリオ定義の検証ルール（空でないこと、名前の重複がないこと、先頭が `visit` であることなど）は、ブラウザを起動せずに `shiki test` で単体検証することもできます。
:::

## 起動済みサーバーをテストする場合

開発サーバーやバックエンド API を含むアプリを検証する場合は、アプリ側を起動してリクエスト受付可能にしてから `--base-url` を渡します。静的ディレクトリが不要なスイートには `keiko.external_suite` を使います。

```shiki
import keiko

pub fn suite() -> keiko.Suite {
  let flow = keiko.scenario("save and reload")
    .visit("/")
    .fill(keiko.label("予約名"), "企画会議")
    .click(keiko.role("button", "登録"))
    .url("/bookings")
    .visible(keiko.text("企画会議"))
  keiko.external_suite([flow]).unwrap()
}
```

```sh
node ../keiko/driver/cli.mjs src/e2e.shiki --base-url http://localhost:4173
```

`keiko.external_suite` を使ったスイートで `--base-url` を省略した場合は、静的配信へフォールバックせず終了コード `2` で停止します。既存の `keiko.suite("dist", [...])` に `--base-url` を渡して外部サーバーへ切り替えることもできます。

## 次に読むページ

- [シナリオ設計と検証ステップ](../scenarios/)：ロケーター、操作ステップ、再訪問、期待値アサーション、待機上限とスイート検証の詳細
- [ドライバ CLI・証跡・CI 連携](../driver-and-ci/)：CLI オプション、失敗証跡 JSON / PNG の読み方、JavaScript API、GitHub Actions での実行例
- [API・CLI リファレンス](../../reference/api/)：すべての公開型・関数・メソッドと CLI オプションの完全な一覧
