import { expect, test } from 'claude-code/testing'

import { renderSteps } from './band-view'
import { ESC, labelsOf, textsOf } from './test-kit'

// 注入する Box・Text・Button は名前の文字列。描かれた { type, props, children } の木を調べる。
const ui = { Box: 'Box', Text: 'Text', Button: 'Button' }
type Node = { type: string; props: Record<string, unknown>; children: unknown[] }

function find(node: any, pred: (n: Node) => boolean): Node[] {
  if (Array.isArray(node)) return node.flatMap(c => find(c, pred))
  if (typeof node !== 'object' || node === null) return []
  const out: Node[] = pred(node) ? [node] : []
  for (const c of node.children ?? []) out.push(...find(c, pred))
  return out
}

const draw = (steps: { items: string[]; reason: string; recommended: number | null } | null, onPick: (i: number) => void = () => {}, columns?: number, compact?: { items: string[]; onPick(i: number): void }) =>
  renderSteps(ui, { steps, onPick, columns, compact }) as Node | null

test('no steps draws nothing', async () => {
  expect(draw(null)).toBeNull()
})

test('the reason and the numbered steps are drawn under 💡 提案, behind a double rule', async () => {
  const tree = draw({ items: ['a', 'b'], reason: 'R', recommended: null })
  const t = textsOf(tree)
  expect(t).toContain('💡 提案')
  expect(t).toContain('R')
  expect(t.filter(x => /^═+$/.test(x))).toHaveLength(1)
  expect(labelsOf(tree)).toEqual(['a', 'b'])
  // 二重線には、上下に 1 行ずつの空きがある。
  const rule = find(tree, n => n.type === 'Box' && n.props.marginY === 1)
  expect(rule).toHaveLength(1)
})

test('each step is a Button keyed band-step-N, labelled with its text', async () => {
  const tree = draw({ items: ['a', 'b'], reason: 'R', recommended: null })
  expect(find(tree, n => n.type === 'Button').map(b => b.props.key)).toEqual(['band-step-0', 'band-step-1'])
})

test('the recommended step is bold and marked (推奨); the others are not', async () => {
  const tree = draw({ items: ['a', 'b'], reason: 'R', recommended: 1 })
  const marks = (key: string) => find(find(tree, n => n.props?.key === key)[0], n => n.type === 'Text' && n.children.includes(' (推奨)'))
  expect(marks('band-step-1')).toHaveLength(1)
  expect(marks('band-step-0')).toHaveLength(0)
  expect(find(tree, n => n.type === 'Text' && n.props?.bold === true && n.children.includes('b'))).toHaveLength(1)
})

test('ESC sequences and bidi marks are stripped from the reason and the steps', async () => {
  const bad = (s: string) => `${ESC}[31m${s}${ESC}[0m‮`
  const tree = draw({ items: [bad('s0'), bad('s1')], reason: bad('reason'), recommended: 0 })
  const all = [...textsOf(tree), ...labelsOf(tree)]
  expect(all.join('')).not.toContain(ESC)
  expect(all.join('')).not.toContain('‮')
  expect(JSON.stringify(tree)).not.toContain('\u001b')
  for (const w of ['s0', 's1', 'reason']) expect(all.some(x => x.includes(w))).toBe(true)
})

test('the rule is as wide as the pane, less 2 columns, and at least 8', async () => {
  const width = (columns?: number) => textsOf(draw({ items: ['a'], reason: 'R', recommended: null }, () => {}, columns)).find(x => /^═+$/.test(x))!.length
  expect(width(80)).toBe(78)
  expect(width(4)).toBe(8)
  expect(width(undefined)).toBe(36)
})

test('compact rows come after the steps, keyed compact-step-N; with no steps they still sit under 💡 提案', async () => {
  const compact = { items: ['x', 'y'], onPick() {} }
  const both = draw({ items: ['a'], reason: 'R', recommended: null }, () => {}, undefined, compact)
  expect(find(both, n => n.type === 'Button').map(b => b.props.key)).toEqual(['band-step-0', 'compact-step-0', 'compact-step-1'])
  expect(labelsOf(both)).toEqual(['a', 'x', 'y'])
  const only = draw(null, () => {}, undefined, compact)
  expect(textsOf(only)).toContain('💡 提案')
  expect(labelsOf(only)).toEqual(['x', 'y'])
  expect(draw(null, () => {}, undefined, { items: [], onPick() {} })).toBeNull()
})
