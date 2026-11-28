import { expect, test } from 'claude-code/testing'

import {
  addTool,
  COMPACT_STEPS,
  compactSteps,
  BRANCH_COLOR,
  formatDuration,
  formatRemaining,
  formatTokens,
  limitRows,
  modelColor,
  prettyModel,
  ICONS,
  EFFORT_COLORS,
  parseForkReply,
  removeTool,
  startTurn,
  toolLabel,
  usageColor,
} from './band'
import { stripControl } from './lib'

test('usageColor: 60 is warning, 80 is error', async () => {
  expect(usageColor(59)).toBe('normal')
  expect(usageColor(60)).toBe('warning')
  expect(usageColor(79)).toBe('warning')
  expect(usageColor(80)).toBe('error')
  expect(usageColor(100)).toBe('error')
})

test('formatDuration and formatTokens', async () => {
  expect(formatDuration(42_000)).toBe('0m42s')
  expect(formatDuration(102_000)).toBe('1m42s')
  expect(formatDuration(3_660_000)).toBe('1h01m')
  expect(formatTokens(999)).toBe('999')
  expect(formatTokens(18_000)).toBe('18k')
  expect(formatTokens(860_000)).toBe('860k')
  expect(formatTokens(1_200_000)).toBe('1.2M')
})

test('formatRemaining: m, h m, d h; past or invalid is null', async () => {
  const now = Date.parse('2026-11-07T00:00:00Z')
  const at = (ms: number) => new Date(now + ms).toISOString()
  const m = 60_000
  expect(formatRemaining(at(45 * m), now)).toBe('45m')
  expect(formatRemaining(at(190 * m), now)).toBe('3h 10m')
  expect(formatRemaining(at((2 * 24 + 3) * 60 * m), now)).toBe('2d 3h')
  expect(formatRemaining(at(-m), now)).toBe(null)
  expect(formatRemaining('not a date', now)).toBe(null)
})

test('limitRows keeps only five_hour and seven_day', async () => {
  const now = Date.parse('2026-11-07T00:00:00Z')
  expect(limitRows([], now)).toEqual([])
  const rows = limitRows(
    [
      { kind: 'five_hour', percentUsed: 30, resetsAt: new Date(now + 45 * 60_000).toISOString() },
      { kind: 'spend_limit', percentUsed: 5 },
      { kind: 'seven_day', percentUsed: 10 },
    ],
    now,
  )
  expect(rows).toEqual([
    { label: '5時間枠', percent: 30, remaining: '45m' },
    { label: '7日枠', percent: 10, remaining: null },
  ])
})

// ---- fork の返答の解析・実行状態・サブエージェント ----

test('parseForkReply: reads a plain JSON reply', async () => {
  expect(parseForkReply('{"reason":"R","steps":["x","y"]}')).toEqual({ reason: 'R', steps: ['x', 'y'], recommended: null })
})

test('parseForkReply: ignores a goal key if one is still sent', async () => {
  expect(parseForkReply('{"goal":"A","reason":"R","steps":["x"]}')).toEqual({ reason: 'R', steps: ['x'], recommended: null })
  expect(parseForkReply('{"goal":5,"steps":["x"]}')).toMatchObject({ steps: ['x'] })
})

test('parseForkReply: recommended points at one step, counted in the steps that are kept', async () => {
  expect(parseForkReply('{"steps":["x","y"],"recommended":1}').recommended).toBe(1)
  // 長すぎて捨てた案があっても、残した案の番号に直す。
  const long = 'あ'.repeat(41)
  expect(parseForkReply(JSON.stringify({ steps: [long, 'x', 'y'], recommended: 2 }))).toMatchObject({ steps: ['x', 'y'], recommended: 1 })
  // 捨てた案を指すとき、範囲外、数でないとき、null のときは、推奨なし。
  for (const recommended of [0, 5, -1, 1.5, '1', null, undefined]) {
    expect(parseForkReply(JSON.stringify({ steps: [long, 'x'], recommended })).recommended).toBe(null)
  }
})

test('parseForkReply: takes JSON from the first { to the last }', async () => {
  const r = parseForkReply('ok {"steps":["x"]} end')
  expect(r.steps).toEqual(['x'])
})

test('parseForkReply: broken JSON falls back to 判断待ち with no steps', async () => {
  const want = { reason: '判断待ち', steps: [], recommended: null }
  expect(parseForkReply('{"steps":')).toEqual(want)
  expect(parseForkReply('no json')).toEqual(want)
})

test('parseForkReply: length limits are exact, over-long values are dropped not cut', async () => {
  const s40 = 'あ'.repeat(40)
  const s41 = 'あ'.repeat(41)
  const ok = parseForkReply(JSON.stringify({ reason: 'r'.repeat(30), steps: [s40, s41] }))
  expect(ok).toEqual({ reason: 'r'.repeat(30), steps: [s40], recommended: null })
  expect(parseForkReply(JSON.stringify({ reason: 'r'.repeat(31), steps: [] })).reason).toBe('判断待ち')
})

test('parseForkReply: keeps at most 4 steps', async () => {
  expect(parseForkReply('{"steps":["1","2","3","4","5"]}').steps).toEqual(['1', '2', '3', '4'])
})

test('parseForkReply: strips control codes and folds newlines in steps', async () => {
  const r = parseForkReply(JSON.stringify({ steps: ['\u001b[31mx\u001b[0m', 'a\u202eb', 'a\nb'] }))
  expect(r.steps).toEqual(['x', 'ab', 'a b'])
})

test('modelColor: by family name, any case; the default is the branch colour', async () => {
  const colors = ['opus', 'sonnet', 'haiku', 'fable'].map(k => modelColor(`Claude ${k.toUpperCase()} 5`))
  expect(new Set(colors).size).toBe(4)
  expect(modelColor('Opus 5.5')).toBe(modelColor('claude-opus-5-5'))
  expect(modelColor('something else')).toBe(BRANCH_COLOR)
})

test('RunState: toolLabel shows the oldest tool and the extra count', async () => {
  let s = startTurn(1000)
  expect(s.startedAt).toBe(1000)
  expect(toolLabel(s)).toBe(null)
  s = addTool(addTool(s, 1, 'Bash'), 2, 'Edit')
  expect(toolLabel(s)).toBe('Bash +1')
  s = removeTool(s, 1)
  expect(toolLabel(s)).toBe('Edit')
  expect(toolLabel(removeTool(s, 2))).toBe(null)
})

test('stripControl: removes BOM, line/paragraph separators, soft hyphen and ALM', async () => {
  expect(stripControl('a\ufeffb\u2028c\u2029d\u00ade\u061cf')).toBe('abcdef')
})

test('EFFORT_COLORS: low grey, medium plain, high cyan, xhigh and max purple', async () => {
  expect(EFFORT_COLORS.medium).toBe(null)
  expect(EFFORT_COLORS.high).toBe(BRANCH_COLOR)
  expect(EFFORT_COLORS.low).not.toBe(EFFORT_COLORS.high)
  expect(EFFORT_COLORS.xhigh).toBe(EFFORT_COLORS.max)
})

test('ICONS: every icon is one emoji that terminals draw 2 cells wide (no text-or-emoji characters), all different', async () => {
  const icons = Object.values(ICONS)
  expect(new Set(icons).size).toBe(icons.length)
  for (const icon of icons) {
    expect([...icon]).toHaveLength(1)
    // 絵文字の面（U+1F000 以上）か、絵文字が標準の U+23F3 と U+26A1。U+FE0F を後ろに付けないと絵文字にならない文字は使わない。
    const point = icon.codePointAt(0) as number
    expect(point >= 0x1f000 || point === 0x23f3 || point === 0x26a1).toBe(true)
  }
})

test('prettyModel turns a model id into the name people read; unknown forms stay as they are', async () => {
  expect(prettyModel('claude-sonnet-5-5')).toBe('Sonnet 5.5')
  expect(prettyModel('claude-opus-5-5')).toBe('Opus 5.5')
  expect(prettyModel('claude-fable-5-1')).toBe('Fable 5.1')
  expect(prettyModel('claude-haiku-5-5')).toBe('Haiku 5.5')
  expect(prettyModel('claude-opus-4-1-20250805')).toBe('Opus 4.1')
  expect(prettyModel('claude-3-5-sonnet-20241022')).toBe('Sonnet 3.5')
  expect(prettyModel('claude-sonnet-5-5[1m]')).toBe('Sonnet 5.5 (1M)')
  expect(prettyModel('claude-sonnet-5')).toBe('Sonnet 5')
  expect(prettyModel('Opus 5.5')).toBe('Opus 5.5')
  expect(prettyModel('gpt-x')).toBe('gpt-x')
  expect(prettyModel('')).toBe('')
})

test('compactSteps: nothing under 80%, or with no usage; 80% and over offers /compact and the summary', async () => {
  expect(compactSteps(null)).toEqual([])
  expect(compactSteps(0)).toEqual([])
  expect(compactSteps(79)).toEqual([])
  expect(compactSteps(80)).toEqual(['/compact を実行', '要約して続ける'])
  expect(compactSteps(100)).toEqual(COMPACT_STEPS)
})
