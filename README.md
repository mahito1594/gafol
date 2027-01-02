# gafol

コーディングエージェントと設計を議論するための、ローカルで動く決定ボードです。エージェントは CLI で論点、案、根拠を書き込み、人間はブラウザで質問や決定を返します。

使い方は `gafol --help` にあります。

## 開発

Node と pnpm のバージョンは [mise](https://mise.jdx.dev/) で揃えます。

```sh
mise trust && mise install
pnpm install
pnpm build              # dist/cli.js と dist/web/ を作る
node dist/cli.js --help
```

Web UI を変更しながら確認するときは、ボードのサーバーと開発サーバーを別々のターミナルで動かします。画面を見るには、先にセッションを作っておく必要があります。手順は [AGENTS.md](AGENTS.md) の「Checking a change」にあります。

```sh
node dist/cli.js serve --no-open --port 4173
pnpm dev                # /api を 4173 番に中継する
```

作業の進め方と決まりは [AGENTS.md](AGENTS.md) に、計画とバグは [Issue](https://github.com/mahito1594/gafol/issues) にあります。
