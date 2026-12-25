// statusline とパネルの表示用の純粋な関数。エンジンにも `$` にも触れない。

import { stripControl } from './lib'

// ---- 整形 ----

// 使用率の色（ステータスラインと同じ境目）。60% 未満は通常（緑）、60% 以上で黄、80% 以上で赤。
export function usageColor(percent: number): 'normal' | 'warning' | 'error' {
  if (percent >= 80) return 'error'
  if (percent >= 60) return 'warning'
  return 'normal'
}

// 押せない操作の薄い字。
export const OFF_COLOR = 'subtle'

// 帯の配色。モデルの系統ごとに色を分ける。テーマの色名なので、明るいテーマでも暗いテーマでも読める。
export const BRANCH_COLOR = 'suggestion'
const MODEL_COLORS: [string, string][] = [
  ['opus', 'merged'],
  ['sonnet', 'suggestion'],
  ['haiku', 'success'],
  ['fable', 'claude'],
]

// モデル名に含まれる系統名（小文字で判定）で色を分ける。どれにも当たらないときはブランチと同じ色。
export function modelColor(name: string): string {
  const lower = name.toLowerCase()

  return MODEL_COLORS.find(([key]) => lower.includes(key))?.[1] ?? BRANCH_COLOR
}

// 行の頭に付けるアイコン。どれも、端末で 2 桁に描かれる絵文字（Emoji_Presentation）に限る（⏸ や ☁ のような、1 桁か 2 桁か分からないものは使わない）。
export const ICONS = {
  model: '🤖',
  dir: '📁',
  stopped: '💤',
  running: '⚡',
  context: '📊',
  fiveHour: '⏳',
  sevenDay: '📅',
  branch: '🌿',
  quick: '💬',
  git: '🔀',
  suggest: '💡',
  local: '💻',
  remote: '🌐',
} as const

// モデルの id（claude-sonnet-5-5 など）を、人が読む名前（Sonnet 5.5）にする。分からない形は、そのまま返す。末尾の [1m] は (1M) にする。
export function prettyModel(id: string): string {
  const ctx = /\[(\w+)\]$/.exec(id)
  const base = id.replace(/\[\w+\]$/, '')
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)
  const ver = (major: string, minor: string | undefined) => (minor === undefined ? major : `${major}.${minor}`)
  const tail = ctx === null ? '' : ` (${(ctx[1] as string).toUpperCase()})`
  // claude-sonnet-5-5、claude-opus-4-1-20250805
  const next = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(base)
  if (next !== null) return `${cap(next[1] as string)} ${ver(next[2] as string, next[3])}${tail}`
  // 古い形: claude-3-5-sonnet-20241022
  const old = /^claude-(\d+)(?:-(\d{1,2}))?-([a-z]+)(?:-\d{8})?$/.exec(base)
  if (old !== null) return `${cap(old[3] as string)} ${ver(old[1] as string, old[2])}${tail}`

  return id
}

// effort の色（ステータスラインと同じ）。low は灰色、medium は通常、high はブランチと同じ色、xhigh は紫、max は太字の紫。
export const EFFORT_COLORS: Record<string, string | null> = { low: 'inactive', medium: null, high: 'suggestion', xhigh: 'merged', max: 'merged' }

export function formatDuration(ms: number): string {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}m`
  return `${m}m${String(total % 60).padStart(2, '0')}s`
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`
  return String(n)
}

// 枠の残り時間。過去・不正な日付は null。
export function formatRemaining(resetsAtIso: string, nowMs: number): string | null {
  const t = Date.parse(resetsAtIso)
  if (!Number.isFinite(t) || t <= nowMs) return null
  const min = Math.floor((t - nowMs) / 60_000)
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${min % 60}m`
  return `${min}m`
}

// ---- /compact の提案 ----

export const COMPACT_STEPS = ['/compact を実行', '要約して続ける']
export const SUMMARY_PROMPT = 'ここまでの内容を要約して、続きから進めてください'

// コンテキストの使用率が 80% 以上のとき、提案に足す 2 つ。
export function compactSteps(percent: number | null): string[] {
  return percent !== null && percent >= 80 ? [...COMPACT_STEPS] : []
}

// ---- 枠 ----

export type LimitRow = { label: '5時間枠' | '7日枠'; percent: number; remaining: string | null }

const LIMIT_LABELS: Record<string, LimitRow['label']> = { five_hour: '5時間枠', seven_day: '7日枠' }

export function limitRows(
  rateLimits: { kind: string; percentUsed: number; resetsAt?: string }[],
  nowMs: number,
): LimitRow[] {
  const rows: LimitRow[] = []
  for (const r of rateLimits) {
    const label = LIMIT_LABELS[r.kind]
    if (!label) continue
    rows.push({ label, percent: r.percentUsed, remaining: r.resetsAt ? formatRemaining(r.resetsAt, nowMs) : null })
  }
  return rows
}

// ---- fork の返答の解析 ----

const REASON_MAX = 30
const STEP_MAX = 40
const STEPS_MAX = 4
const WAITING = '次の一手'

// 制御コードを除き、空白（改行を含む）を 1 つにまとめる。
function clean(text: string): string {
  return stripControl(text).replace(/\s+/g, ' ').trim()
}

// 長すぎる値は切らずに捨てる（null）。
function fit(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = clean(value)
  return text !== '' && text.length <= max ? text : null
}

export function parseForkReply(text: string): { reason: string; steps: string[]; recommended: number | null } {
  const broken = { reason: WAITING, steps: [] as string[], recommended: null }
  const from = text.indexOf('{')
  const to = text.lastIndexOf('}')
  if (from < 0 || to < from) return broken
  let json: unknown
  try {
    json = JSON.parse(text.slice(from, to + 1))
  } catch {
    return broken
  }
  if (typeof json !== 'object' || json === null) return broken
  const obj = json as Record<string, unknown>
  // 捨てた案があっても、recommended は元の並びの番号で来るので、残した案の番号に直す。
  const kept = (Array.isArray(obj.steps) ? obj.steps : [])
    .map((s, at) => ({ text: fit(s, STEP_MAX), at }))
    .filter((s): s is { text: string; at: number } => s.text !== null)
    .slice(0, STEPS_MAX)
  const rec = kept.findIndex(s => s.at === obj.recommended)

  return {
    reason: fit(obj.reason, REASON_MAX) ?? WAITING,
    steps: kept.map(s => s.text),
    recommended: rec >= 0 ? rec : null,
  }
}

// fork への指示。fork は会話ごと引き継ぐので、直前の返答は渡さない。
export function forkPrompt(): string {
  return [
    '直前の返答について、JSON だけを返してください。説明や前置きは書かないでください。',
    '形式: {"reason": "<今の状況、30字以内>", "steps": [...], "recommended": <番号または null>}',
    'steps は、毎回、次に頼みそうな行動を 1〜4 個、1 つ 40 字以内の具体的な命令文で返す。空配列にしない。',
    'recommended は、steps のうち、あなたが勧める 1 つの番号（0 始まり）。案を比べて勧められるときだけ書き、勧める案がなければ null にする。',
    '返答が人の判断を待っているとき（質問、案の選択、確認待ち、エラーの対処）は、その答えになる行動を返す。待っていないときは、会話の流れから自然な次の一手（テスト、レビュー、コミットなど）を返す。',
    'push、マージ、削除、リリースなどの取り消しにくい操作は、返答がその確認を求めているときだけ返す。',
  ].join('\n')
}

// ---- 実行状態 ----

export type RunState = { startedAt: number | null; tools: { id: number; name: string }[] }

export function startTurn(now: number): RunState {
  return { startedAt: now, tools: [] }
}

export function addTool(s: RunState, id: number, name: string): RunState {
  return { ...s, tools: [...s.tools, { id, name }] }
}

export function removeTool(s: RunState, id: number): RunState {
  return { ...s, tools: s.tools.filter(t => t.id !== id) }
}

// 最も古い 1 件の名前。2 件以上なら `名前 +n`。
export function toolLabel(s: RunState): string | null {
  if (s.tools.length === 0) return null
  const first = s.tools[0]?.name ?? ''
  return s.tools.length === 1 ? first : `${first} +${s.tools.length - 1}`
}
