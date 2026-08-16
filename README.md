# 神託 SHINTAKU — Your Cosmic Genesis

AIが織り出す「個人の創世神話」を体験するWebアプリ。Cloudflare Pages + Pages Functions で公開。

(Vercelで運用していたものを移行。元の `api/oracle.js` (Vercel Serverless Function) は
`functions/api/oracle.js` (Cloudflare Pages Functions) に書き換え済み。フロント (index.html) は無変更。)

## 構成

```
index.html              # メインUI (Three.js + Web Audio + UI, ビルド不要の静的ファイル)
functions/
  api/
    oracle.js            # Anthropic API プロキシ (APIキー保護、Cloudflare Pages Functions)
package.json
.dev.vars.example         # ローカル動作確認用の環境変数テンプレート
```

## 環境変数

- `ANTHROPIC_API_KEY` (必須) — Cloudflare Dashboard の Pages プロジェクト設定、または
  `wrangler pages secret put ANTHROPIC_API_KEY --project-name=shintaku` で設定。
- `ANTHROPIC_MODEL` (任意, 既定値 `claude-opus-4-7`)

## ローカル動作確認

```
cp .dev.vars.example .dev.vars   # 値を埋める
npx wrangler pages dev .
```

## デプロイ

Cloudflare Pages にGit連携 (このリポジトリのpushで自動デプロイ)。
Build command: なし / Build output directory: `/` (リポジトリ直下)。
