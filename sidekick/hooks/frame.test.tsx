import { expect, test } from 'claude-code/testing'

import { renderFrame } from './frame'
import { bracket, COLORS } from './theme'
import { textsOf } from './test-kit'

// 注入する Box・Text は名前の文字列。描かれた { type, props, children } の木を調べる。
const ui = { Box: 'Box', Text: 'Text' }
type Node = { type: string; props: Record<string, any>; children: any[] }

test('bracket wraps a label in square brackets', async () => {
  expect(bracket('▶ 送信')).toBe('[▶ 送信]')
})

test('renderFrame draws a round border, dark teal by default and yellow with accent', async () => {
  const plain = renderFrame(ui, { children: 'x' }) as Node
  expect(plain.props.borderStyle).toBe('round')
  expect(plain.props.borderColor).toBe(COLORS.frame)
  expect(plain.props.borderColor).toBe('promptBorder')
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
