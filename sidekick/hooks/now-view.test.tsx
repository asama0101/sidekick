import { expect, test } from 'claude-code/testing'

import { investigatePrompt, renderNow } from './now-view'
import { labelsOf, textsOf } from './test-kit'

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

const NONE = { running: null, agents: [], error: null, onInvestigate() {} }

test('renderNow returns null with nothing running and no error', async () => {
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
