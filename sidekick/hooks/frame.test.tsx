import { expect, test } from 'claude-code/testing'

import { renderFrame, thicken } from './frame'
import { bracket, COLORS } from './theme'
import { textsOf } from './test-kit'

// 注入する Box・Text は名前の文字列。描かれた { type, props, children } の木を調べる。
const ui = { Box: 'Box', Text: 'Text' }
type Node = { type: string; props: Record<string, any>; children: any[] }

test('bracket wraps a label in square brackets', async () => {
  expect(bracket('▶ 送信')).toBe('[▶ 送信]')
})

test('renderFrame draws a round border, grey by default and yellow with accent', async () => {
  const plain = renderFrame(ui, { children: 'x' }) as Node
  expect(plain.props.borderStyle).toBe('round')
  expect(plain.props.borderColor).toBe(COLORS.frame)
  expect(plain.props.borderColor).toBe('inactive')
  const accent = renderFrame(ui, { accent: true, children: 'x' }) as Node
  expect(accent.props.borderColor).toBe('warning')
})

test('a title is the first child: a bold yellow Text; with no title there is no heading', async () => {
  const titled = renderFrame(ui, { title: '定型文', children: 'x' }) as Node
  const first = titled.children[0] as Node
  expect(first.type).toBe('Text')
  expect(first.props.bold).toBe(true)
  expect(first.props.color).toBe('warning')
  expect(first.children).toEqual(['定型文'])
  const bare = renderFrame(ui, { children: 'x' }) as Node
  expect(textsOf(bare)).toEqual([])
})

test('the children follow the heading', async () => {
  const framed = renderFrame(ui, { title: 'T', children: { type: 'Text', props: {}, children: ['body'] } }) as Node
  expect(textsOf(framed)).toEqual(['T', 'body'])
})

test('thicken gives every Text a medium weight, and leaves bold Text alone', async () => {
  const tree = { type: 'Box', props: {}, children: [{ type: 'Text', props: {}, children: ['a'] }, { type: 'Button', props: {}, children: [{ type: 'Text', props: { bold: true }, children: ['b'] }] }, 'x', false] }
  const out = thicken(tree) as any
  expect(out.children[0].props.weight).toBe('medium')
  expect(out.children[1].children[0].props.weight).toBe(undefined)
  expect(out.children[2]).toBe('x')
})
