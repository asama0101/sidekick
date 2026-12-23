import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'
import type { Tab } from '../types'
import { addTool, compactSteps, ICONS, forkPrompt, limitRows, parseForkReply, removeTool, startTurn, SUMMARY_PROMPT, toolLabel } from './band'
import { renderSteps } from './band-view'
import { renderNow } from './now-view'
import type { StopKind } from './now-view'
import type { Next } from './branch'
import { renderBranchTab } from './branch-view'
import { blockedByDialog } from './dialog'
import { cachedEffort, forgetEffort } from './effort'
import { collect, collectLight, enrich, replaceIfSame } from './git'
import type { Run, Snapshot } from './git'
import { renderHistoryTab } from './history-view'
import { DEFAULT_QUICK, addHistory, addQuick, createClearGuard, moveQuickInGroup, addSkip, parseQuick, parseSkips, parseSlash, removeQuick, splitPhrases } from './lib'
import { renderCommandRow, renderPhraseList, renderPromptTab } from './quick-view'
import { renderFrame, thicken } from './frame'
import { bracket, COLORS } from './theme'
import { around, createRefresher, ghDelayMs, wantsGh } from './refresh'
import { renderStatusLine } from './statusline'

const PANE = 'sidekick'
const STORE_KEY = 'quick'
const SKIP_STORE_KEY = 'releaseSkip'
// /compact と /clear を、最初の 1 回だけ定型文に足したか。
const SEED_STORE_KEY = 'cmdSeeded'
const SEED_COMMANDS = ['/compact', '/clear']

// 状態は、このモジュールの atom に持つ。形を変えるときは、shape のタグを変える。
const SHAPE = { shape: 'desk-1' } as const
const history = atom({ plugin: 'sidekick', key: 'history' } as const, [], SHAPE)
const quick = atom({ plugin: 'sidekick', key: 'quick' } as const, [...DEFAULT_QUICK], SHAPE)
const tab = atom({ plugin: 'sidekick', key: 'tab' } as const, 'git' as Tab)
const selected = atom({ plugin: 'sidekick', key: 'selected' } as const, null as number | null)
// 「今はしない」を押した、リリースの状態の目印（releaseKey）。状態（最新のタグ・未リリースの数）が変わると目印も変わり、また聞く。ストアにも残す。
const releaseSkip = atom({ plugin: 'sidekick', key: 'releaseSkip' } as const, [] as string[])
// 一覧の「もっと見る」を開いているか。タブごと。
const more = atom({ plugin: 'sidekick', key: 'more' } as const, { quick: false, history: false, git: false })
const snapshot = atom({ plugin: 'sidekick', key: 'snapshot' } as const, null as Snapshot | null)
const bandGit = atom({ plugin: 'sidekick', key: 'bandGit' } as const, null as { branch: string | null; dirtyCount: number | null } | null)
const band = atom(
  { plugin: 'sidekick', key: 'band' } as const,
  {
    run: { startedAt: null as number | null, tools: [] as { id: number; name: string }[] },
    state: null as 'running' | 'stopped' | null,
    reason: '',
    steps: [] as string[],
    recommended: null as number | null,
    turnId: null as string | null,
    // 直近に動いていたツールの名前と、直近の停止がエラー・拒否のときの記録（パネル上部の欄に出す）。
    lastTool: null as string | null,
    // 直近のターンの所要時間とトークン数（上部の欄の「停止中」に出す）。
    lastTurn: null as { durationMs: number; tokens: number } | null,
    // 動いているサブエージェント（id は agentId）。
    agents: [] as { id: string; label: string; startedAt: number }[],
    lastError: null as { tool: string; kind: StopKind } | null,
  },
)
const usageView = atom(
  { plugin: 'sidekick', key: 'usageView' } as const,
  {
    model: null as string | null,
    // 今のモデルの effort（/config の行から読む。読めなければ null）と、セッションのディレクトリ。
    effort: null as string | null,
    cwd: null as string | null,
    context: null as { percent: number; tokens: number | null; window: number | null } | null,
    rateLimits: [] as { kind: string; percentUsed: number; resetsAt?: string }[],
  },
)
// 「最近送った文」の節を開いているか。
const recentOpen = atom({ plugin: 'sidekick', key: 'recentOpen' } as const, false)

// 概算の取得のまとめ。running: 取得中、again: 取得中に要求が来た（終わった直後に 1 回だけ取り直す）。session.start で戻す。
const bandFetch = { running: false, again: false }
// 実行中のツールの印。呼び出しごとに 1 つ増やす。
let toolSeq = 0
// agent.spawn で見た種類名。サブエージェントの turn.start が来た順に使う。
const spawnLabels: string[] = []
// 自分の fork の印。id は走っている fork の番号（なければ null）。userSent は、fork の開始後に prompt.submit があったか（送信元は問わない）。
// fork の最中の turn.start・turn.complete・tool.call は、prompt.submit のあとの turn.start までは帯に反映しない。session.start で戻す。
const forkGuard = { seq: 0, id: null as number | null, userSent: false }
const FORK_TIMEOUT_MS = 30_000
const branchSel = atom({ plugin: 'sidekick', key: 'branchSel' } as const, null as string | null)

// タブの名前の前のアイコン。
const TAB_ICON: Record<Tab, string> = { quick: ICONS.quick, git: ICONS.git }

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'git', label: 'Git' },
  { id: 'quick', label: 'プロンプト' },
]

// 定型文を変えたら、atom（画面）とストア（次のセッション）の両方に書く。`$` を受け取る関数は、トップレベルに置く。
// 新しい一覧は、書く時点の一覧から作る（描いた時点の古い一覧から作ると、続けて押したときに前の操作を巻き戻す）。
// ストアへは、書く順に 1 本ずつ、そのときの最新の一覧を書く（追い越されて、古い一覧が残らないように）。
// 変わらなかったときは書かない。ただし、前の書き込みが失敗していたら、書き直す。失敗は知らせる（画面だけ変わった状態を黙らせない）。
let storeChain: Promise<void> = Promise.resolve()
let storeStale = false

// 読めなかった知らせを、続けて出さないための印。読めたら戻す。
let quickFailShown = false

// 定型文を保存先から読むだけ（書かない）。描画の中からも呼べる（描画の中では、状態を書けない）。
// 取得が例外なら、知らせて null。保存された値が不正なときは、未保存と同じ（空の一覧）にする。
async function fetchQuick($: any): Promise<{ list: string[]; seeded: boolean } | null> {
  try {
    const raw = await $.store.get(STORE_KEY)
    const seeded = await $.store.get(SEED_STORE_KEY)
    quickFailShown = false

    return { list: parseQuick(raw) ?? [...DEFAULT_QUICK], seeded: seeded === true }
  } catch {
    if (!quickFailShown) {
      quickFailShown = true
      void Promise.resolve()
        .then(() => $.ui.toast('定型文を読み込めませんでした（取得に失敗）'))
        .catch(() => {})
    }

    return null
  }
}

// 定型文を保存先から読んで、atom に反映する。描画の中からは呼べない（session.start とボタンの処理から呼ぶ）。
// 読めて反映できたら true。読めなければ false（atom は変えない）。
async function loadQuick($: any): Promise<boolean> {
  const got = await fetchQuick($)
  if (got === null) {
    return false
  }
  let { list } = got
  // /compact と /clear は、最初の 1 回だけ足す。あとで消しても、足し直さない。
  if (!got.seeded) {
    list = [...SEED_COMMANDS.filter(c => !list.includes(c)), ...list]
    try {
      await $.store.set(STORE_KEY, list)
      await $.store.set(SEED_STORE_KEY, true)
    } catch {
      // 保存できなくても、画面には出す（次のセッションで、もう一度足す）。
    }
  }
  try {
    // 読んでいる間に、先の操作が一覧を作っていたら、それを残す（保存先の古い一覧で、巻き戻さない）。
    await update($, quick, current => (current.length === 0 ? list : current))
  } catch {
    // 画面を更新できなくても、次に押したときに、もう一度読む。
  }

  return true
}

async function saveQuick($: any, change: (list: string[]) => string[]) {
  clearGuard.reset()
  // 一覧が空で、保存先も読めないときは、空の一覧で保存先を上書きしないように、何も変えない。
  if ((await read($, quick)).length === 0 && !(await loadQuick($))) {
    void Promise.resolve()
      .then(() => $.ui.toast('定型文を読み込めていないため、変更できません'))
      .catch(() => {})

    return
  }
  let before: string[] = []
  let next: string[] = []
  await update($, quick, list => {
    before = list
    next = change(list)

    return next
  })
  if (!storeStale && next.length === before.length && next.every((text, i) => text === before[i])) {
    return
  }
  storeChain = storeChain.then(async () => {
    try {
      await $.store.set(STORE_KEY, await read($, quick))
      storeStale = false
    } catch {
      storeStale = true
      void Promise.resolve()
        .then(() => $.ui.toast('定型文を保存できませんでした'))
        .catch(() => {})
    }
  })
  await storeChain
}

// パネルが開いていれば閉じ、閉じていれば（幅が足りず、描かれずに待っているときも）開く。
// 人の押下で開くため、端末の幅に関係なく出る。
async function togglePane($: any) {
  const isUp = (await $.ui.panes()).some((pane: { id: string; isPlaced: boolean }) => pane.id === PANE && pane.isPlaced)
  if (isUp) {
    await $.ui.close({ id: PANE })
  } else {
    await $.ui.open({ id: PANE, title: 'Sidekick' })
  }
}

// ブランチタブの更新の状態。`$` は変数に入れられないので、`$` の見える session.start で予約を作り、ここに置く。
type Desk = {
  refresher: { request(withGh: boolean): void } | null
  timer: { cancel(): void } | null
  ghNextAt: number
  ghFailures: number
  failed: boolean
}

const runOf = ($: any): Run => argv => $.process.run(argv, { timeoutMs: 15000, env: { LC_ALL: 'C' } })

// 今のブランチと未 commit の数を読んで bandGit に書く。読んでいるあいだに作業フォルダが変わったら捨てる。
async function refreshBand($: any, cwd: string): Promise<void> {
  const light = await collectLight(runOf($))
  if ((await $.session.cwd()) === cwd) {
    await update($, bandGit, () => (light.isRepo ? { branch: light.branch, dirtyCount: light.dirtyCount } : null))
  }
}

// パネルが表示中のときだけ読む。Git タブ以外では、今のブランチと未 commit の数だけ。Git タブでは、git（と、withGh なら gh）を読んで snapshot も更新する。
async function refreshNow($: any, desk: Desk, withGh: boolean): Promise<void> {
  const panes: { id: string; isPlaced: boolean }[] = await $.ui.panes()
  if (!panes.some(pane => pane.id === PANE && pane.isPlaced)) {
    // パネルがなくても、statusline のために、ブランチと未 commit の数は読む。
    await refreshBand($, await $.session.cwd())

    return
  }
  if ((await read($, tab)) !== 'git') {
    await refreshBand($, await $.session.cwd())

    return
  }
  const cwd: string = await $.session.cwd()
  const prev = (await read($, snapshot)) as Snapshot | null
  // 作業フォルダが変わったら、前のリポジトリの表示と、gh の後退間隔を捨てて、gh も読み直す。
  const moved = prev !== null && prev.cwd !== cwd
  if (moved) {
    desk.ghFailures = 0
    desk.ghNextAt = 0
    await update($, snapshot, () => null)
  }
  const readGh = withGh || moved
  const collected = await collect(runOf($), moved ? null : prev, {
    withGh: readGh,
    cwd,
    selected: await read($, branchSel),
    now: () => new Date(),
    releaseSkips: await read($, releaseSkip),
  })
  if ((await $.session.cwd()) !== cwd) {
    return
  }
  if (readGh) {
    desk.ghFailures = collected.ghProblem ? desk.ghFailures + 1 : 0
    desk.ghNextAt = Date.now() + ghDelayMs(desk.ghFailures)
  }
  // 選んだブランチがなくなったら、選択を外して、チェックアウト中のブランチに戻す。
  // 取得のあいだに選び直されることがあるので、選択は取得のあとで読む。
  const chosen = await read($, branchSel)
  const gone = chosen !== null && !collected.branches.some(b => b.name === chosen)
  if (gone) {
    await update($, branchSel, () => null)
  }
  const current = collected.branches.find(b => b.isCurrent)
  const target = gone || chosen === null ? current?.name : chosen
  const next = target === undefined ? collected : await enrich(runOf($), collected, target)
  await update($, snapshot, () => next)
  await refreshBand($, cwd)
}

// statusline に出す値を読む。個々の失敗は握りつぶし、その項目を空にする。例外は投げない。atom には書かない。
async function readBandData($: any) {
  let usage: any = null
  try {
    usage = await $.session.usage()
  } catch {
    // 取れなければ、コンテキストと上限は出さない。
  }
  let model: string | null = null
  try {
    const name = await $.session.model()
    model = typeof name === 'string' && name !== '' ? name : null
  } catch {
    // モデル名は出さない。
  }
  let cwd: string | null = null
  try {
    const dir = await $.session.cwd()
    cwd = typeof dir === 'string' && dir !== '' ? dir : null
  } catch {
    // ディレクトリは出さない。
  }
  const effort = await cachedEffort($, cwd)

  return { usage, model, cwd, effort }
}

// readBandData の結果を atom に書く。
async function writeBandData($: any, got: Awaited<ReturnType<typeof readBandData>>) {
  const { usage, model, cwd, effort } = got
  const ctx = usage?.context
  const percent = typeof ctx?.percent === 'number' ? ctx.percent : null
  await update($, usageView, () => ({
    model,
    effort,
    cwd,
    context: percent === null ? null : { percent, tokens: typeof ctx.tokens === 'number' ? ctx.tokens : null, window: typeof ctx.window === 'number' ? ctx.window : null },
    rateLimits: Array.isArray(usage?.rateLimits) ? usage.rateLimits : [],
  }))
}

// モデル・コンテキスト・上限を読んで atom に書く。例外は投げない。
async function fetchBandData($: any): Promise<void> {
  try {
    await writeBandData($, await readBandData($))
  } catch {
    // atom を更新できなくても、フックを失敗させない。
  }
}

// 取得を 1 本にまとめる。取得中に来た要求は、終わった直後の 1 回にまとめる（古い結果が新しい結果を上書きしない）。
async function fetchSummary($: any): Promise<void> {
  if (bandFetch.running) {
    bandFetch.again = true

    return
  }
  bandFetch.running = true
  try {
    do {
      bandFetch.again = false
      await fetchBandData($)
    } while (bandFetch.again)
  } finally {
    bandFetch.running = false
  }
}

// 取得は待たない。フックの結果に影響させない。
function refetch($: any) {
  void fetchSummary($).catch(() => {})
}

// 10 秒ごとの更新。statusline がパネルの外にも出るので、パネルが置かれていなくても取得する（Git タブの更新は refreshNow が自分で確かめる）。
async function tick($: any, desk: Desk): Promise<void> {
  desk.refresher?.request(Date.now() >= desk.ghNextAt)
  refetch($)
}

// 「今はしない」。リリースの状態の目印を覚えて（再起動のあとも残す）、段階を読み直す。
async function skipRelease($: any, desk: Desk, key: string) {
  clearGuard.reset()
  await update($, releaseSkip, list => addSkip(list, key)).catch(() => {})
  try {
    await $.store.set(SKIP_STORE_KEY, await read($, releaseSkip))
  } catch {
    // 残せなくても、このセッションのあいだは覚えている。
  }
  desk.refresher?.request(false)
}

async function selectBranch($: any, desk: Desk, name: string) {
  clearGuard.reset()
  await update($, branchSel, () => name)
  const snap = (await read($, snapshot)) as Snapshot | null
  if (snap !== null) {
    const next = await enrich(runOf($), snap, name)
    // 取得のあいだに別のブランチが選ばれていたら、古い結果は書かない（選び直した側が取る）。
    if ((await read($, branchSel)) !== name) {
      return
    }
    let replaced = false
    await update($, snapshot, cur => {
      const result = replaceIfSame(cur as Snapshot | null, snap, next)
      replaced = result === next

      return result
    })
    // 取得のあいだに別の更新が入っていたら、日時が抜けないように、読み直す。
    if (!replaced) {
      desk.refresher?.request(false)
    }
  }
}

// ターンの終わりに 1 回だけ fork を呼び、理由・選択肢を帯に書く。今のターンの結果でなければ捨てる。
// 失敗（未回答・例外・解けない JSON）では何も書かない。トーストは出さない。
async function askFork($: any, turnId: string): Promise<void> {
  const id = ++forkGuard.seq
  forkGuard.id = id
  forkGuard.userSent = false
  try {
    // 費用を抑えるため、effort は low にする。
    const req = { prompt: forkPrompt(), effort: 'low' as const }
    // 返らない fork で印が残らないように、30 秒で未回答として扱う（トーストは出さない）。
    const stop = new AbortController()
    let result: any
    try {
      result = await Promise.race([$.model.fork(req), $.clock.sleep(FORK_TIMEOUT_MS, { signal: stop.signal }).then(() => null)])
    } finally {
      stop.abort()
    }
    if (result?.isAnswered !== true) {
      return
    }
    // 結果が出る前に次のプロンプトが送られていたら、消した選択肢を戻さないように捨てる。
    if (forkGuard.id === id && forkGuard.userSent) {
      return
    }
    const got = parseForkReply(String(result.text ?? ''))
    await update($, band, b => (b.turnId === turnId ? { ...b, reason: got.reason, steps: got.steps, recommended: got.recommended } : b))
  } catch {
    // 選択肢が出ないだけ。
  } finally {
    if (forkGuard.id === id) {
      forkGuard.id = null
    }
  }
}

// 選択肢を押すと、その文をそのまま送る。
// 二度押しで 2 回送らないように、送る前に、書く時点の atom から選択肢を消す。
async function pickStep($: any, i: number) {
  clearGuard.reset()
  // ダイアログが開いているあいだは、選択肢を消さずに、何も送らない。
  if (await blockedByDialog($)) {
    return
  }
  let sent: { text: string; steps: string[]; recommended: number | null; turnId: string | null } | null = null
  await update($, band, b => {
    // update は書き込みが競り負けると、この関数をやり直す。書けた回の判断だけを残す。
    sent = null
    const text = b.steps[i]
    if (text === undefined) {
      return b
    }
    sent = { text, steps: b.steps, recommended: b.recommended, turnId: b.turnId }

    return { ...b, steps: [], recommended: null }
  })
  const s = sent as { text: string; steps: string[]; recommended: number | null; turnId: string | null } | null
  if (s === null) {
    return
  }
  stepSent.push(s.text)
  $.prompt.submit({ text: s.text }).then(
    () => {
      // 自分の prompt.submit のフックが受けなかったときは、ここで履歴に載せる（二重には載せない）。
      if (takeStepSent(s.text)) {
        void update($, history, list => addHistory(list, s.text)).catch(() => {})
      }
    },
    () => {
      takeStepSent(s.text)
      void $.ui.toast('依頼を送れませんでした')
      // 押し直せるように、同じターンのあいだなら選択肢を戻す。
      void update($, band, b => (b.turnId === s.turnId && b.steps.length === 0 ? { ...b, steps: s.steps, recommended: s.recommended } : b)).catch(() => {})
    },
  )
}

// 実行中のターンを止める。止められなかったときは、トーストで知らせる。
async function stopTurn($: any) {
  clearGuard.reset()
  const id = (await read($, band)).turnId
  if (id === null) {
    return
  }
  try {
    await $.turn.abort({ turnId: id })
  } catch {
    void Promise.resolve()
      .then(() => $.ui.toast('止められませんでした'))
      .catch(() => {})
  }
}

// `/clear` の 2 度押し。ほかのボタン・タブの切り替えで、1 回目を取り消す。
const clearGuard = createClearGuard(Date.now)

// コマンドとして実行した文を、ユーザーが送った文として扱う。
async function noteUserSend($: any, text: string) {
  if (text.trim() !== '') {
    await update($, history, list => addHistory(list, text)).catch(() => {})
  }
  await update($, band, b => ({ ...b, steps: [], recommended: null })).catch(() => {})
  if (forkGuard.id !== null) {
    forkGuard.userSent = true
  }
}

// スラッシュコマンドを、入力欄で打ったときと同じに実行する。実行できなければ、文として送る。
async function execSlash($: any, command: string, args: string, text: string) {
  let ran = false
  try {
    // 知らない名前は reject される。
    await $.command.run({ command, args })
    ran = true
  } catch {
    // 下で、文として送る。
  }
  if (ran) {
    // prompt.submit を通らないので、履歴・提案・fork の印は、ここで自分で整える（prompt.submit のフックと同じ）。
    await noteUserSend($, text)
  } else {
    $.prompt.submit({ text }).catch(() => {
      void Promise.resolve()
        .then(() => $.ui.toast('依頼を送れませんでした'))
        .catch(() => {})
    })
  }
}

// ダイアログが開いているあいだは、何もしない。
async function runSlash($: any, command: string, args: string) {
  if (await blockedByDialog($)) {
    return
  }
  await execSlash($, command, args, args === '' ? `/${command}` : `/${command} ${args}`)
}

// 「/compact の提案」の行を押す。0 は /compact を実行、1 は要約の依頼を送る。続けて押したときは、3 秒間、2 回目以降を無視する（コマンドが 2 回キューされないように）。
const lastCompactAt = [0, 0]
const COMPACT_REPEAT_MS = 3000

async function pickCompact($: any, i: number) {
  clearGuard.reset()
  const now = Date.now()
  if (now - (lastCompactAt[i] ?? 0) < COMPACT_REPEAT_MS) {
    return
  }
  lastCompactAt[i] = now
  if (i === 0) {
    await runSlash($, 'compact', '')
  } else {
    await sendQuick($, SUMMARY_PROMPT)
  }
}

// 定型文を送る。`/` で始まる文は、コマンド・スキルとして実行する（`/clear` は 2 度押し）。
async function sendQuick($: any, text: string) {
  if (await blockedByDialog($)) {
    return
  }
  const slash = parseSlash(text)
  if (slash === null) {
    clearGuard.reset()
    $.prompt.submit({ text }).catch(() => {
      void Promise.resolve()
        .then(() => $.ui.toast('依頼を送れませんでした'))
        .catch(() => {})
    })

    return
  }
  if (slash.command === 'clear' && clearGuard.press(text) === 'armed') {
    void Promise.resolve()
      .then(() => $.ui.toast('もう一度押すと /clear を実行します'))
      .catch(() => {})

    return
  }
  if (slash.command !== 'clear') {
    clearGuard.reset()
  }
  await execSlash($, slash.command, slash.args, text)
}

// Git タブの「次へ進む」を押す。同じ状態（key が同じ）での二度押しは、送らない。Claude が止まったら、また押せる。
let nextSentKey: string | null = null

async function pressNext($: any, next: Next) {
  clearGuard.reset()
  // Claude が動いている間は送らない。質問や許可の待ちに依頼が割り込んで、答えが衝突するため。画面の押下が古いこともあるので、ここでも見る。
  // 印は、await の前に付ける（同時に 2 回押されても、1 回しか通らない）。送らないときは戻す。
  if (nextSentKey === next.key) {
    return
  }
  nextSentKey = next.key
  if ((await read($, band)).state === 'running' || (await blockedByDialog($))) {
    nextSentKey = null

    return
  }
  stepSent.push(next.prompt)
  $.prompt.submit({ text: next.prompt }).then(
    () => {
      if (takeStepSent(next.prompt)) {
        void update($, history, list => addHistory(list, next.prompt)).catch(() => {})
      }
    },
    () => {
      takeStepSent(next.prompt)
      nextSentKey = null
      void $.ui.toast('依頼を送れませんでした')
    },
  )
}

// 選択肢から送った文のうち、まだ履歴に載せていないもの。
const stepSent: string[] = []

// 待っている文を 1 つ取り除く。あれば真。
function takeStepSent(text: string): boolean {
  const at = stepSent.indexOf(text)
  if (at >= 0) {
    stepSent.splice(at, 1)
  }

  return at >= 0
}

async function selectTab($: any, desk: Desk, id: Tab) {
  clearGuard.reset()
  await update($, tab, () => id)
  if (id === 'git') {
    // gh が失敗して間隔が延びている間は、タブを押しても gh は読み直さない（git は読み直す）。
    desk.refresher?.request(desk.ghFailures === 0 || Date.now() >= desk.ghNextAt)
  }
}

export const register: Register = on => {
  const desk: Desk = { refresher: null, timer: null, ghNextAt: 0, ghFailures: 0, failed: false }

  on('tool.call', async ($, e, next) => {
    const tool = e.tool as string
    const id = ++toolSeq
    // 帯に出して取り直すのは、メインのやり取りのツールだけ（サブエージェントのものと、自分の fork の最中は除く）。
    // fork の最中でも、Git の更新の要求は出す。
    const shown = forkGuard.id === null && (e as { agentId?: unknown }).agentId === undefined
    if (shown) {
      await update($, band, b => ({ ...b, run: addTool(b.run, id, tool), lastTool: tool }))
      refetch($)
    }
    const refreshes = ['Bash', 'Edit', 'Write'].includes(tool)
    const command = tool === 'Bash' ? String((e as { command?: unknown }).command ?? '') : ''

    return around(
      () => next(e),
      () => {
        if (refreshes) {
          desk.refresher?.request(wantsGh(command))
        }
        if (shown) {
          void update($, band, b => ({ ...b, run: removeTool(b.run, id) })).catch(() => {})
        }
      },
    )
  })

  on('turn.start', async ($, e, next) => {
    forgetEffort()
    if (forkGuard.id !== null) {
      // prompt.submit のあとの turn.start は、本物のターン。印を外して、ふつうに扱う。
      if (!forkGuard.userSent || e.agentId !== undefined) {
        return next(e)
      }
      forkGuard.id = null
    }
    if (e.agentId !== undefined) {
      const agentId = e.agentId
      // 種類名は、$.agent.list() の id から引く。引けないときだけ、agent.spawn で見た順に使う。
      const listed = await $.agent.list().then(
        list => list.find(a => a.id === agentId)?.type,
        () => undefined,
      )
      if (listed !== undefined) {
        const seen = spawnLabels.indexOf(listed)
        if (seen >= 0) spawnLabels.splice(seen, 1)
      }
      const label = listed ?? spawnLabels.shift() ?? 'サブエージェント'
      await update($, band, b => (b.agents.some(a => a.id === agentId) ? b : { ...b, agents: [...b.agents, { id: agentId, label, startedAt: Date.now() }] })).catch(() => {})
    }
    if (e.agentId === undefined) {
      await update($, band, b => ({ ...b, state: 'running' as const, run: startTurn(Date.now()), lastTool: null, lastError: null, steps: [], recommended: null, turnId: e.turnId }))
    }
    refetch($)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) {
      const agentId = e.agentId
      await update($, band, b => ({ ...b, agents: b.agents.filter(a => a.id !== agentId) })).catch(() => {})
    }
    // 依頼のターンが終わったら、同じ状態でも「次へ進む」をもう一度押せる。サブエージェントと自分の fork の完了では、消さない。
    if (e.agentId === undefined && forkGuard.id === null) {
      nextSentKey = null
    }
    if (forkGuard.id !== null) {
      return next(e)
    }
    // 開始を見ていないターンの完了（時間切れのあとに遅れて届いた fork 自身のものなど）は、本物のターンとして扱わない。
    const seenTurn = e.agentId === undefined ? (await read($, band)).turnId : null
    if (seenTurn !== null && seenTurn !== e.turnId) {
      return next(e)
    }
    if (e.agentId === undefined) {
      const stop = e.reason === 'answer' ? null : e.reason
      // 自分で止めた（aborted）ときは、原因を調べる対象ではないので、記録しない。
      await update($, band, b => ({ ...b, state: 'stopped' as const, lastTurn: { durationMs: e.durationMs, tokens: (e.usage?.input_tokens ?? 0) + (e.usage?.output_tokens ?? 0) }, lastError: stop === 'error' || stop === 'refusal' ? { tool: b.lastTool ?? 'ツール', kind: stop } : null }))
    }
    refetch($)
    const out = await next(e)
    // ターンの完了を遅らせないように、fork は待たない。
    if (e.agentId === undefined && e.reason === 'answer') {
      void askFork($, e.turnId).catch(() => {})
    }

    return out
  })

  on('agent.spawn', async ($, e, next) => {
    spawnLabels.push(e.subagentType)
    if (spawnLabels.length > 20) {
      spawnLabels.shift()
    }

    return next(e)
  })

  on('session.start', async ($, e, next) => {
    forgetEffort()
    forkGuard.id = null
    forkGuard.userSent = false
    lastCompactAt.fill(0)
    spawnLabels.length = 0
    await update($, band, b => (b.agents.length === 0 ? b : { ...b, agents: [] })).catch(() => {})
    clearGuard.reset()
    bandFetch.running = false
    bandFetch.again = false
    desk.timer?.cancel()
    desk.refresher = createRefresher({
      // 更新が例外で止まったときは、「読み込み中」のまま黙らないように、1 回だけ知らせる。
      run: withGh =>
        refreshNow($, desk, withGh).then(
          () => {
            desk.failed = false
          },
          () => {
            if (!desk.failed) {
              desk.failed = true
              void $.ui.toast('Git タブを更新できませんでした')
            }
          },
        ),
      now: () => Date.now(),
      delay: ms => $.clock.sleep(ms),
    })
    try {
      desk.timer = $.clock.every(10_000, () => {
        void tick($, desk).catch(() => {})
      })
    } catch {
      // タイマーを作れなくても、ツール実行後の更新と、タブを押したときの更新は動く。
    }
    void $.ui.open({ id: PANE, title: 'Sidekick' }).catch(() => {})
    await loadQuick($)
    try {
      const skips = parseSkips(await $.store.get(SKIP_STORE_KEY))
      await update($, releaseSkip, () => skips)
    } catch {
      // 保存した「今はしない」を読めなくても、もう一度聞くだけ。
    }
    // 最初の更新は、保存した答えを読んだあとに頼む（読む前の空の答えで、段階を作らないように）。
    desk.refresher.request(false)
    // statusline が最初から値を出せるように、使用量も読む。
    refetch($)

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    // 履歴には、ユーザーが送ったものだけを載せる。サブエージェント宛てなど、他の送信元は載せない。
    const byUser =
      e.origin?.kind === 'composer' ||
      e.origin?.kind === 'bridge' ||
      (e.origin?.kind === 'plugin' && e.origin.name === 'sidekick')
    if (byUser && e.text.trim() !== '') {
      if (e.origin?.kind === 'plugin') {
        takeStepSent(e.text)
      }
      await update($, history, list => addHistory(list, e.text))
    }
    // 自分の fork は prompt.submit を通らないので、fork の最中の送信は、どの送信元でも本物のターンの始まり。
    if (forkGuard.id !== null && (e as { agentId?: unknown }).agentId === undefined) {
      forkGuard.userSent = true
    }
    if (byUser) {
      try {
        await update($, band, b => ({ ...b, steps: [], recommended: null }))
      } catch {
        // 選択肢が残るだけ。
      }
    }

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Link, Text } = $.ui.resolve(e)
    // 古い版が 'history' を残していても、「プロンプト」を選んでいるものとして描く。
    const current = (await read($, tab)) === 'git' ? 'git' : 'quick'
    const b = await read($, band)
    const u = await read($, usageView)
    const opened = await read($, more)
    const toggleMore = (id: 'quick' | 'history' | 'git') => void (clearGuard.reset(), update($, more, v => ({ ...v, [id]: !v[id] })).catch(() => {}))
    // 一覧が空のときは、保存先を読み直す（session.start で読めなかったときの保険）。
    // 描画の中では状態を書けないので、読むだけ。atom へは、ボタンを押したときに反映する。
    let allPhrases = await read($, quick)
    if (allPhrases.length === 0) {
      allPhrases = (await fetchQuick($))?.list ?? allPhrases
    }
    const { commands, texts } = splitPhrases(allPhrases)
    let body
    if (current === 'git') {
      body = renderBranchTab(
        { Box, Text, Button, Link },
        {
          snapshot: (await read($, snapshot)) as Snapshot | null,
          selected: await read($, branchSel),
          columns: e.props.bodyColumns,
          onSelect: name => void selectBranch($, desk, name),
          more: { open: opened.git, onToggle: () => toggleMore('git') },
          onNext: next => void pressNext($, next),
          release: { skipped: await read($, releaseSkip), onSkip: key => void skipRelease($, desk, key) },
          busy: b.state === 'running',
        },
      )
    } else {
      const sent = await read($, history)
      const isRecentOpen = await read($, recentOpen)
      body = renderPromptTab(
        { Box, Text, Button, Input },
        {
          total: allPhrases.length,
          onAdd: value => void saveQuick($, list => addQuick(list, value)).catch(() => {}),
          recent: {
            count: sent.length,
            open: isRecentOpen,
            onToggleOpen: () => void (clearGuard.reset(), update($, recentOpen, v => !v).catch(() => {})),
            body: isRecentOpen
              ? renderHistoryTab(
                  { Box, Text, Button },
                  {
                    sent,
                    chosen: await read($, selected),
                    open: opened.history,
                    onToggleFull: n => void (clearGuard.reset(), update($, selected, now => (now === n ? null : n)).catch(() => {})),
                    onAddQuick: text => void saveQuick($, list => addQuick(list, text)).catch(() => {}),
                    onToggleMore: () => toggleMore('history'),
                  },
                )
              : null,
          },
        },
      )
    }

    const now = Date.now()

    const tree = (
      <Box flexDirection="column" paddingX={1} gap={1}>
        {renderNow({ Box, Text, Button }, {
          running: b.state === 'running' ? { label: toolLabel(b.run), elapsedMs: b.run.startedAt !== null ? now - b.run.startedAt : null } : null,
          agents: b.agents.map(agent => ({ label: agent.label, elapsedMs: now - agent.startedAt })),
          idle: b.state === 'running' ? null : { lastTurn: b.lastTurn },
          error: b.state === 'running' ? null : b.lastError,
          onStop: () => void stopTurn($),
          onInvestigate: text => void sendQuick($, text),
        })}
        {renderCommandRow({ Box, Text, Button }, {
          commands,
          onSend: text => void sendQuick($, text),
          // 位置ではなく文で指す（続けて押したとき、詰まった一覧の別の文を消さない）。一覧にない文は、何もしない。
          onRemove: text => void saveQuick($, list => removeQuick(list, list.indexOf(text))).catch(() => {}),
        })}
        {/* 実行中は選択肢を描かない。 */}
        {renderSteps({ Box, Text, Button }, {
          steps: b.state === 'running' || b.steps.length === 0 ? null : { items: b.steps, reason: b.reason, recommended: b.recommended },
          onPick: i => void pickStep($, i).catch(() => {}),
          compact: b.state === 'running' ? undefined : { items: compactSteps(u.context?.percent ?? null), onPick: i => void pickCompact($, i).catch(() => {}) },
        })}
        {renderPhraseList({ Box, Text, Button }, {
          phrases: texts,
          open: opened.quick,
          onSend: text => void sendQuick($, text),
          onRemove: text => void saveQuick($, list => removeQuick(list, list.indexOf(text))).catch(() => {}),
          onMove: (text, delta) => void saveQuick($, list => moveQuickInGroup(list, text, delta)).catch(() => {}),
          onToggleMore: () => toggleMore('quick'),
        })}
        {renderFrame({ Box, Text }, {
          children: (
            <Box flexDirection="column" gap={1}>
              <Box gap={1}>
                {TABS.map(item =>
                  current === item.id ? (
                    <Button key={`tab-${item.id}`} plain label={`▸ ${item.label}`} onPress={() => selectTab($, desk, item.id)}>
                      <Text bold backgroundColor={COLORS.tabBand} color={COLORS.tabText}>{` ▸ ${TAB_ICON[item.id]} ${item.label} `}</Text>
                    </Button>
                  ) : (
                    <Button key={`tab-${item.id}`} plain label={item.label} onPress={() => selectTab($, desk, item.id)}>
                      <Text color={COLORS.button}>{bracket(`${TAB_ICON[item.id]} ${item.label}`)}</Text>
                    </Button>
                  ),
                )}
              </Box>
              {body}
            </Box>
          ),
        })}
      </Box>
    )

    return thicken(tree)
  })

  // statusline: 設定の statusLine コマンドの出力（あれば）の下に、2 行を足す。
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const { Box, Text } = $.ui.resolve(e)
    const b = await read($, band)
    const u = await read($, usageView)
    const base = await next(e)

    return (
      <Box flexDirection="column">
        {base}
        {renderStatusLine({ Box, Text }, {
          cwd: u.cwd,
          git: await read($, bandGit),
          model: u.model,
          effort: u.effort,
          context: u.context,
          limits: limitRows(u.rateLimits, Date.now()),
          run: { state: b.state, tool: toolLabel(b.run), elapsedMs: b.state === 'running' && b.run.startedAt !== null ? Date.now() - b.run.startedAt : null },
        })}
      </Box>
    )
  })

  // 入力欄の上のバンド: パネルの開閉ボタン 1 つ。アンケート中は出さない。
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }
    const { Box, Button } = $.ui.resolve(e)

    return (
      <Box>
        <Button key="panel-toggle" label="サイドパネルの開閉" onPress={() => togglePane($)} />
      </Box>
    )
  })
}
