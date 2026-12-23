import { expect, test } from 'claude-code/testing'

import { investigatePrompt, renderNow } from './now-view'
import { buttonFaces, labelsOf, textsOf } from './test-kit'

// 注入する Box・Text・Button は名前の文字列。描かれた { type, props, children } の木を調べる。
const ui = { Box: 'Box', Text: 'Text', Button: 'Button' }
type Node = { type: string; props: Record<string, any>; children: unknown[] }

function find(node: any, pred: (n: Node) => boolean): Node[] {
  if (Array.isArray(node)) return node.flatMap(c => find(c, pred))
  if (typeof node !== 'object' || node === null) return []
  const out: Node[] = pred(node) ? [node] : []
  for (const c of node.children ?? []) out.push(...find(c, pred))
  return out
}

const NONE = { running: null, agents: [], idle: null, error: null, onInvestigate() {} }

test('renderNow returns null with nothing running, no error and not idle', async () => {
  expect(renderNow(ui, NONE)).toBeNull()
})

test('a running tool shows a ⚡ row; with onStop a 止める button shows, without it none', async () => {
  const running = { label: 'Bash', elapsedMs: 42_000 }
  const plain = renderNow(ui, { ...NONE, running })
  expect(textsOf(plain)).toContain('⚡ 実行中 Bash')
  expect(textsOf(plain)).toContain('0m42s')
  expect(labelsOf(plain)).toEqual([])
  const withStop = renderNow(ui, { ...NONE, running, onStop() {} })
  expect(labelsOf(withStop)).toEqual(['■ 止める'])
  expect(find(withStop, n => n.type === 'Button')[0]!.props.key).toBe('now-stop')
})

test('a running row without a tool name reads ⚡ 実行中 only', async () => {
  expect(textsOf(renderNow(ui, { ...NONE, running: { label: null, elapsedMs: null } }))).toEqual(['⚡ 実行中'])
})

test('an error shows a ⚠ row and a 原因を調べて button', async () => {
  const tree = renderNow(ui, { ...NONE, error: { tool: 'Bash', kind: 'error' } })
  expect(textsOf(tree)).toContain('⚠ Bash エラーで停止')
  expect(labelsOf(tree)).toEqual(['▶ 原因を調べて'])
  expect(find(tree, n => n.type === 'Button')[0]!.props.key).toBe('now-investigate')
})

test('the stop kinds read エラーで停止 and 拒否で停止', async () => {
  const row = (kind: 'error' | 'refusal') => textsOf(renderNow(ui, { ...NONE, error: { tool: 'Edit', kind } })).find(t => t.startsWith('⚠'))
  expect(row('error')).toBe('⚠ Edit エラーで停止')
  expect(row('refusal')).toBe('⚠ Edit 拒否で停止')
})

test('an error that an older version never wrote (undefined) draws no ⚠ row instead of throwing', async () => {
  expect(renderNow(ui, { ...NONE, error: undefined as any })).toBeNull()
})

test('investigatePrompt names the tool and the kind', async () => {
  expect(investigatePrompt({ tool: 'Bash', kind: 'error' })).toBe('直近の Bash のエラーの原因を調べて')
  expect(investigatePrompt({ tool: 'Edit', kind: 'refusal' })).toBe('直近の Edit の拒否の原因を調べて')
})

test('control characters in the tool name are removed', async () => {
  const ESC = String.fromCharCode(27)
  const tree = renderNow(ui, { running: { label: `a${ESC}[31mb`, elapsedMs: null }, agents: [], error: { tool: `c${ESC}[0md`, kind: 'error' }, onInvestigate() {} })
  expect(JSON.stringify(tree)).not.toContain(ESC)
  expect(investigatePrompt({ tool: `c${ESC}[0md`, kind: 'error' })).not.toContain(ESC)
})

test('each running subagent shows a ⚡ row with its type and elapsed time', async () => {
  const tree = renderNow(ui, { ...NONE, agents: [{ label: 'Explore', elapsedMs: 130_000 }, { label: 'Plan', elapsedMs: 30_000 }] })
  expect(textsOf(tree)).toEqual(['⚡ サブエージェント Explore', '2m10s', '⚡ サブエージェント Plan', '0m30s'])
  expect(labelsOf(tree)).toEqual([])
})

test('a subagent alone is enough to draw the top section', async () => {
  expect(renderNow(ui, { ...NONE, agents: [{ label: 'Explore', elapsedMs: 0 }] })).not.toBeNull()
})

test('idle shows 💤 停止中 with the last turn: duration and tokens', async () => {
  const tree = renderNow(ui, { ...NONE, idle: { lastTurn: { durationMs: 102_000, tokens: 18_000 } } })
  expect(textsOf(tree)).toContain('💤 停止中  直近 1m42s  18k tokens')
})

test('idle with no last turn shows 💤 停止中 only, also when the atom came from an older version (undefined)', async () => {
  expect(textsOf(renderNow(ui, { ...NONE, idle: { lastTurn: null } }))).toEqual(['💤 停止中'])
  expect(textsOf(renderNow(ui, { ...NONE, idle: { lastTurn: undefined as any } }))).toEqual(['💤 停止中'])
})

test('a zero duration and zero tokens are left out of the idle row', async () => {
  const t = textsOf(renderNow(ui, { ...NONE, idle: { lastTurn: { durationMs: 0, tokens: 0 } } })).join(' ')
  expect(t).toBe('💤 停止中')
  const onlyTokens = textsOf(renderNow(ui, { ...NONE, idle: { lastTurn: { durationMs: 0, tokens: 5_000 } } })).join(' ')
  expect(onlyTokens).toBe('💤 停止中  5k tokens')
})

test('the frame is yellow while something runs and dark teal otherwise', async () => {
  const running = renderNow(ui, { ...NONE, running: { label: 'Bash', elapsedMs: 0 } }) as Node
  expect(running.props.borderStyle).toBe('round')
  expect(running.props.borderColor).toBe('warning')
  const agent = renderNow(ui, { ...NONE, agents: [{ label: 'Explore', elapsedMs: 0 }] }) as Node
  expect(agent.props.borderColor).toBe('warning')
  const idle = renderNow(ui, { ...NONE, idle: { lastTurn: null } }) as Node
  expect(idle.props.borderColor).toBe('promptBorder')
})

test('止める and 原因を調べて wear square brackets and their colours; the labels stay as they were', async () => {
  const stop = renderNow(ui, { ...NONE, running: { label: 'Bash', elapsedMs: 0 }, onStop() {} })
  expect(buttonFaces(stop)).toEqual(['[■ 止める]'])
  expect(labelsOf(stop)).toEqual(['■ 止める'])
  const stopText = find(find(stop, n => n.type === 'Button')[0], n => n.type === 'Text')[0]!
  expect(stopText.props.color).toBe('error')
  const err = renderNow(ui, { ...NONE, error: { tool: 'Bash', kind: 'error' } })
  expect(buttonFaces(err)).toEqual(['[▶ 原因を調べて]'])
  expect(labelsOf(err)).toEqual(['▶ 原因を調べて'])
  const errText = find(find(err, n => n.type === 'Button')[0], n => n.type === 'Text')[0]!
  expect(errText.props.color).toBe('suggestion')
})

test('the idle row sits above the sub-agent rows, where the running row would be', async () => {
  const tree = renderNow(ui, { ...NONE, idle: { lastTurn: null }, agents: [{ label: 'Explore', elapsedMs: 0 }] })
  const t = textsOf(tree)
  expect(t.findIndex(x => x.startsWith('💤'))).toBeLessThan(t.findIndex(x => x.includes('サブエージェント')))
})
