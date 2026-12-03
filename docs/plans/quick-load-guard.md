状態: 進行中

# 定型文の読み込みの保険 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 定型文・コマンドの一覧が空で出る状態を、描画と保存のときに保存先から読み直して直し、空のまま保存先を上書きしないようにする。

**Architecture:** `session.start` にある読み込みを `loadQuick($)` に切り出す。一覧（atom `quick`）が空のとき、`ui.render` の頭と `saveQuick` の頭で `loadQuick` を呼ぶ。「読み込み済み」の印は持たない（空かどうかだけを見る）。

**Tech Stack:** TypeScript / TSX、`claude-code`（`atom`・`read`・`update`）、`claude-code/testing`。

**Spec:** 設計は、会話で承認済み（書面の設計書は作らない）。承認した設計から 1 点変えた。下の「設計からの変更点」を参照。利用者向けの動作は `docs/panel.md` と `docs/troubleshooting.md` に反映する（Task 2）。

## Global Constraints

- 文言は、日本語。`docs/` の文体（「〜する。」の常体）に合わせる。
- `$` を受け取る関数は、トップレベルに置く（`register.tsx` の既存の規則）。
- 既存の動きは変えない: `/compact`・`/clear` を初回に 1 回だけ足す、`storeChain` による書き込みの順序、「定型文を保存できませんでした」の通知。
- テストは `claude plugin test sidekick`、マニフェストは `claude plugin validate sidekick`（`docs/development.md`）。
- 範囲外: 履歴、Git タブ、statusline、版の更新（版は別の `chore:` PR で上げる慣習）。

## 設計からの変更点

承認した設計では「保存された値が不正」も読み込みの失敗にして、保存を止めるとした。だが、それだと、壊れた値が保存先に残ったとき、利用者が二度と定型文を足せなくなる。そこで、**不正な値は、今までどおり「未保存」と同じ（一覧は空、保存は許す）**にする。保存を止めて知らせるのは、`$.store.get` が例外を投げたときだけ。通知の理由も 1 種類（`取得に失敗`）になる。

実装中に、もう 1 点変えた。`ui.render` の中では、状態（atom）を書けない（`state.set: denied ... drawing is pure`）。そこで、描画では保存先を読むだけにし（`fetchQuick`）、atom への反映（`loadQuick`、`/compact`・`/clear` の初回の追加を含む）は、`session.start` と、ボタンを押したときの `saveQuick` で行う。一覧が空のまま描かれたときは、保存先の中身を表示するだけで、atom は空のまま。

## Review Focus

- 保存先に一覧があるのに、`session.start` が走らないまま描かれる → 一覧が出る（Task 1）。
- `session.start` では取得に失敗し、あとの描画では成功する → 一覧が出る（Task 1）。
- 取得が失敗し続けているときに、定型文を足す → 保存先に書かず、画面も変えず、知らせる（Task 1）。
- 正当に空（全部消した、`[]` を保存済み）→ 描画のたびに読んでも、再描画が続かず、通知も出ない（Task 1）。
- 取得の失敗が続く → 通知は 1 回だけ（描画のたびに出ない）（Task 1）。

---

### Task 1: `loadQuick` を切り出し、描画と保存の前に空なら読み直す

**Files:**
- Modify: `sidekick/hooks/register.tsx`（`saveQuick` のすぐ上に `loadQuick` を足す。`session.start` の 697–712 行付近の読み込みを呼び出しに替える。`ui.render` の 757 行付近の頭で呼ぶ。`saveQuick` の頭で呼ぶ）
- Create: `sidekick/hooks/quick-load.test.tsx`

**Interfaces:**
- Consumes: 既存の `quick` atom、`parseQuick`・`DEFAULT_QUICK`（`./lib`）、`STORE_KEY`・`SEED_STORE_KEY`・`SEED_COMMANDS`、`read`・`update`。
- Produces: `async function loadQuick($: any): Promise<boolean>`（`register.tsx` 内、export しない）。保存先を読めて一覧に反映できたら `true`。`$.store.get` が例外なら `false`。

- [x] **Step 0: ブランチを作る**（作成済み: `fix/quick-load-guard`。main では作業しない）

- [ ] **Step 1: 失敗するテストを書く**

`sidekick/hooks/quick-load.test.tsx` を作る。`quick.test.tsx` の `PANE`・`start`・`open`・`labels`・`fakeEngine` と同じ作りを、このファイルにも置く（テストファイルどうしで共有していない既存のやり方に合わせる）。`fakeEngine` は、`store.get` を `failGets: number`（先頭から何回、例外を投げるか。`Infinity` で常に）で制御できるようにする。`ui.toast` は `toasts: string[]` に溜める。テスト名と主張:

  1. `an empty list is re-read from the store at render when session.start never ran` — 保存先 `{ quick: ['x', 'y'], cmdSeeded: true }`、`start` を呼ばずに `open` → `labels` が `['x', 'y']`。
  2. `a failed read at session start is retried at render` — `failGets: 1`（`loadQuick` は最初の `store.get` で失敗したら、そこで止まる）に設定し、`start` の後に `open` → `labels` が `['x', 'y']`。`toasts` に `定型文を読み込めませんでした（取得に失敗）` が 1 回だけ。
  3. `adding while the store cannot be read does not touch the store` — `failGets: Infinity`、`start` → `open` → `ui.input({ key: 'quick-new-0', text: '新しい文' })`。`saved.get('quick')` が元のまま（`store.set` が呼ばれない）、`labels` が `['なし']`、`toasts` に `定型文を読み込めていないため、変更できません` が含まれる。
  4. `a legitimately empty list is not re-read into a loop and shows no toast` — 保存先 `{ quick: [], cmdSeeded: true }`、`start` → `open` → `labels` が `['なし']`、`toasts` に `定型文を読み込め` で始まる通知が無い。
  5. `a failure that keeps happening is announced once` — `failGets: Infinity`、`start` → `open` → `tab-git`・`tab-quick` を押して描き直す → `toasts.filter(t => t.startsWith('定型文を読み込めませんでした'))` の長さが 1。

- [ ] **Step 2: 失敗を確かめる**

Run: `claude plugin test sidekick`
Expected: 新しい 5 件のうち少なくとも 1・2・3 が FAIL（既存のテストは PASS のまま）。

- [ ] **Step 3: `loadQuick` を実装する**

`register.tsx` に `let quickFailShown = false` と `async function loadQuick($: any): Promise<boolean>` を足す（`saveQuick` の上）。方針:
  - `$.store.get(STORE_KEY)` と `$.store.get(SEED_STORE_KEY)` が例外なら、通知（`$.ui.toast('定型文を読み込めませんでした（取得に失敗）')`、失敗は握りつぶす）を `quickFailShown` が false のときだけ出して true にし、`false` を返す。
  - 読めたら `quickFailShown = false`。一覧は `parseQuick(raw) ?? [...DEFAULT_QUICK]`（不正な値は、未保存と同じ）。
  - `/compact`・`/clear` を足す処理は、今の `session.start` の中身をそのまま移す（保存の失敗は握りつぶす）。
  - `update($, quick, …)` は、現在の一覧と中身が違うときだけ呼ぶ（同じなら呼ばない。正当に空のとき再描画の連鎖を起こさないため）。
  - `session.start` では、元の `try/catch` の中で `await loadQuick($)` を呼ぶ。

- [ ] **Step 4: 描画と保存の前に呼ぶ**

  - `ui.render`（`const allPhrases = await read($, quick)` の前）: `if ((await read($, quick)).length === 0) await loadQuick($)`。例外は握りつぶす。
  - `saveQuick`（`clearGuard.reset()` の次）: 一覧が空で `loadQuick($)` が `false` なら、`$.ui.toast('定型文を読み込めていないため、変更できません')`（失敗は握りつぶす）を出して、保存先にも atom にも触れず `return`。

- [ ] **Step 5: 通ることを確かめる**

Run: `claude plugin test sidekick`
Expected: `0 fail`。Step 1 の 5 件を含め、すべて PASS。既存の `quick.test.tsx` の 3 件（`a bad stored value falls back to the defaults`、`session start still completes when the store cannot be read`、`the quick tab shows a note when every phrase is deleted`）も PASS のまま。

- [ ] **Step 6: コミット**

```bash
git add sidekick/hooks/register.tsx sidekick/hooks/quick-load.test.tsx
git commit -m "fix: 定型文の一覧が空のとき、描画と保存の前に保存先から読み直す"
```

（コミットメッセージの末尾に、このセッションの共著の行を付ける。）

### Task 2: 文書を直し、台帳を更新し、計画を閉じる

**Files:**
- Modify: `docs/panel.md`（「コマンドの行と定型文」の節）
- Modify: `docs/troubleshooting.md`（「定型文を保存できませんでした」の節の下）
- Create: `docs/README.md`（台帳）
- Move: `docs/plans/quick-load-guard.md` → `docs/plans/archive/quick-load-guard.md`

**Interfaces:**
- Consumes: Task 1 の通知文言 `定型文を読み込めませんでした（取得に失敗）`・`定型文を読み込めていないため、変更できません`。

- [ ] **Step 1: `docs/panel.md` に 1 項目足す**

「コマンドの行と定型文」の箇条書きの末尾に、次の趣旨を足す（文体は周囲に合わせる）: 一覧が空のとき、パネルを描くたびと、定型文を変える前に、保存先を読み直す。読めないときは、保存先を上書きしないために、変更を受け付けない。

- [ ] **Step 2: `docs/troubleshooting.md` に節を足す**

見出し `## 「定型文を読み込めませんでした」「定型文を読み込めていないため、変更できません」と出る`。原因（保存先を読めなかった）、画面の状態（一覧は空に見えるが、保存先の中身は消えていない）、対処（パネルを開き直す。続くときは Claude Code を起動し直す。読み込めるまで、定型文を足さない）を書く。

- [ ] **Step 3: 台帳を作る**

`docs/README.md` を、`~/.claude/reference/docs-rules.md` の書式で作る。`docs/plans/` の文書だけを載せる（既存の `panel.md` などは `spec/`・`adr/`・`plans/` の外なので載せない）。この時点では `plans/quick-load-guard.md` を載せ、Step 5 で外す（`plans/archive/` は載せなくてよい）。

- [ ] **Step 4: 検証**

Run: `claude plugin test sidekick` と `claude plugin validate sidekick`
Expected: 前者は `0 fail`、後者はエラーなし。

- [ ] **Step 5: 計画を閉じる**

この計画の 1 行目を `状態: 完了` にし、`git mv docs/plans/quick-load-guard.md docs/plans/archive/quick-load-guard.md`。台帳から、この計画の行を外す（表は、空なら見出しだけ残す）。

- [ ] **Step 6: コミット**

```bash
git add docs
git commit -m "docs: 定型文の読み込みの保険を、panel と troubleshooting に反映する"
```

（コミットメッセージの末尾に、このセッションの共著の行を付ける。）
