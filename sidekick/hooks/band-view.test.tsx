import { expect, test } from 'claude-code/testing'

import { renderSteps } from './band-view'
import { buttonFaces, ESC, labelsOf, textsOf } from './test-kit'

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

test('the reason and the numbered steps are drawn in a yellow frame headed 💡 提案', async () => {
  const tree = draw({ items: ['a', 'b'], reason: 'R', recommended: null })
  const t = textsOf(tree)
  expect((tree as Node).props.borderStyle).toBe('round')
  expect((tree as Node).props.borderColor).toBe('#f4c95d')
  expect(t[0]).toBe('💡 提案')
  expect(t.some(x => x.startsWith('━'))).toBe(false)
  expect(t).toContain('R')
  expect(labelsOf(tree)).toEqual(['a', 'b'])
})

test('each step is a Button keyed band-step-N, labelled with its text', async () => {
  const tree = draw({ items: ['a', 'b'], reason: 'R', recommended: null })
  expect(find(tree, n => n.type === 'Button').map(b => b.props.key)).toEqual(['band-step-0', 'band-step-1'])
})

test('the recommended step is marked (推奨) inside its brackets; the others are not', async () => {
  const tree = draw({ items: ['a', 'b'], reason: 'R', recommended: 1 })
  expect(buttonFaces(tree)).toEqual(['[1  a]', '[2  b (推奨)]'])
})

test('a recommendation adds an おすすめは N line; none when there is no recommendation', async () => {
  expect(textsOf(draw({ items: ['a', 'b'], reason: 'R', recommended: 1 }))).toContain('おすすめは 2')
  expect(textsOf(draw({ items: ['a', 'b'], reason: 'R', recommended: null })).join('')).not.toContain('おすすめ')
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

test('step buttons wear square brackets; the recommended mark stays inside; labels and keys are as before', async () => {
  const tree = draw({ items: ['a', 'b'], reason: 'R', recommended: 1 })
  expect(buttonFaces(tree)).toEqual(['[1  a]', '[2  b (推奨)]'])
  expect(labelsOf(tree)).toEqual(['a', 'b'])
  const compact = draw({ items: ['a'], reason: 'R', recommended: null }, () => {}, undefined, { items: ['x'], onPick() {} })
  expect(buttonFaces(compact)).toEqual(['[1  a]', '[2  x]'])
})

test('the recommended step is bold inside its brackets; the others are not', async () => {
  const tree = draw({ items: ['a', 'b'], reason: 'R', recommended: 1 })
  const textOf = (key: string) => find(find(tree, n => n.props?.key === key)[0], n => n.type === 'Text')[0]!
  expect(textOf('band-step-1').props.bold).toBe(true)
  expect(textOf('band-step-0').props.bold).not.toBe(true)
})
