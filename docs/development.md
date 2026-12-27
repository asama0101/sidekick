# 開発者向けの情報

利用者向けの説明は [README.md](../README.md)。ここは、このリポジトリを直す人向けの、構成とテストの手順。

## 構成

- `sidekick/hooks/`: プラグインの本体（`.ts`・`.tsx`）と、同じ場所に置くテスト（`*.test.tsx`）。
- `sidekick/.claude-plugin/plugin.json`: プラグインのマニフェスト。
- `.claude-plugin/marketplace.json`: マーケットプレイスの定義（リポジトリ直下）。

## テスト

テストは `sidekick/hooks/*.test.tsx` にある。Claude Code の `claude-code/testing` を使うので、Claude Code の外（`bun test` など）では動かない。

リポジトリのルートで、次のコマンドを実行する。Claude Code が入っている環境が要る。

```bash
claude plugin test sidekick
```

最後に `N pass` と `0 fail` が出れば成功。マニフェスト（`plugin.json`）の確認は、次のコマンドで行う。

```bash
claude plugin validate sidekick
```

PR を出すと、CI（GitHub Actions、`.github/workflows/test.yml`）が同じ 2 つを実行する。CI は、実行のたびに Claude Code の最新版を入れる。
