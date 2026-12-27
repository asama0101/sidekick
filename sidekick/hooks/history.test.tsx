import { expect, test } from 'claude-code/testing'

import { preview } from './lib'
import { ESC, ancestorsOf, textsOf } from './test-kit'

const PANE = {
  plugin: 'sidekick',
  component: 'Pane',
  requestId: 'sidekick',
  props: {
    title: 'Sidekick',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

// エンジンの代わりの受け皿。送信は、そのまま通す。
function fakeEngine(on: any) {
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('session.cwd', () => ({ value: 'D:/p' }))
}

// 実際の送信は wait と origin も持つ。テストでは text と、ユーザーの送信を表す origin を渡す。
const send = ($: any, text: string, origin: any = { kind: 'composer' }) => $.prompt.submit({ text, origin })

// 一覧の行は、番号つきの Text。描画の JSON から、順に取り出す。
const rows = async (ui: any): Promise<string[]> => textsOf(await ui.drawn()).filter(text => /^[0-9]+\. /.test(text))

test('preview collapses whitespace, strips control codes and cuts at 60 characters', async () => {
  expect(preview('short')).toBe('short')
  expect(preview(`a${String.fromCharCode(0x200b)}b${String.fromCharCode(0x202e)}c`)).toBe('abc')
  expect(preview('a\n  b\tc')).toBe('a b c')
  expect(preview(`${ESC}[31mred${ESC}[0m`)).toBe('red')
  expect(preview('x'.repeat(60))).toBe('x'.repeat(60))
  expect(preview('x'.repeat(61))).toBe(`${'x'.repeat(60)}…`)
})

test('history lists sent prompts newest first with numbers, keeping duplicates', async ($, on) => {
  fakeEngine(on)
  for (const text of ['first', 'second', 'second', 'third']) {
    await send($, text)
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-quick' })
  expect(await rows(ui)).toEqual(['4. third', '3. second', '2. second', '1. first'])
  await ui.unmount()
})

test('history does not record blank prompts and passes the prompt through unchanged', async ($, on) => {
  fakeEngine(on)
  const sent = await send($, '  \n ')
  expect(sent.text).toBe('  \n ')
  await send($, 'real')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-quick' })
  expect(await rows(ui)).toEqual(['1. real'])
  await ui.unmount()
})

test('history shows 60 characters, with no button to show the whole prompt', async ($, on) => {
  fakeEngine(on)
  await send($, `${'a'.repeat(60)}${'b'.repeat(40)}`)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-quick' })
  expect(await rows(ui)).toEqual([`1. ${'a'.repeat(60)}…`])
  expect(await ui.find({ key: 'history-1' })).toBeUndefined()
  await ui.unmount()
})

test('the prompt is plain text; actions are borderless words on the next line, with a blank row between entries', async ($, on) => {
  fakeEngine(on)
  const long = 'x'.repeat(100)
  await send($, long)
  await send($, 'second')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-quick' })
  const tree = await ui.drawn()
  const json = JSON.stringify(tree)
  // 文は Button の label に入れない。操作は、枠のない（plain）短い言葉。
  expect(json).not.toContain('"label":"1. ')
  expect(json).toContain('"label":"＋ 定型文に追加"')
  const button = JSON.stringify(await ui.find({ key: 'history-add-1' }))
  expect(button).toContain('"plain":true')
  expect(button).not.toContain('"variant"')
  // 操作は、角かっこで囲んだ 1 つの Text（押せるボタンなので、青緑）。
  expect(button).toContain('"color":"suggestion"')
  expect(button).toContain('"children":["[＋ 定型文に追加]"]')
  // 履歴の一覧は縦並びで、項目の間に空行（gap 1）がある。
  const list = ancestorsOf(tree, 'history-add-1').some(
    box => (box.props as { flexDirection?: string; gap?: number } | undefined)?.gap === 1 &&
      (box.props as { flexDirection?: string } | undefined)?.flexDirection === 'column',
  )
  expect(list).toBe(true)
  await ui.unmount()
})

test('history: every prompt shows, with no 「もっと見る」', async ($, on) => {
  fakeEngine(on)
  for (let i = 1; i <= 7; i++) await send($, `h${i}`)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-quick' })
  expect(await rows(ui)).toEqual(['7. h7', '6. h6', '5. h5', '4. h4', '3. h3', '2. h2', '1. h1'])
  expect(await ui.find({ key: 'more-history' })).toBeUndefined()
  await ui.unmount()
})

test('each tab name carries its icon, the selected and the others', async ($, on) => {
  fakeEngine(on)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const tab = async (key: string) => JSON.stringify(await ui.find({ key }))
  expect(await tab('tab-quick')).toContain('💬 プロンプト')
  expect(await tab('tab-git')).toContain('🔀 Git')
  await ui.press({ key: 'tab-git' })
  expect(await tab('tab-git')).toContain('🔀 Git')
  expect(await tab('tab-quick')).toContain('💬 プロンプト')
  await ui.unmount()
})

test('the panel opens on プロンプト; the open tab is a dark teal band with yellow bold text, marked with ▸, the other a teal bracketed button', async ($, on) => {
  fakeEngine(on)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-quick' })
  const tab = async (key: string) => JSON.stringify(await ui.find({ key }))
  expect(await tab('tab-quick')).toContain('"label":"▸ プロンプト"')
  expect(await tab('tab-quick')).toContain('"backgroundColor":"#2f4d47"')
  expect(await tab('tab-quick')).not.toContain('"backgroundColor":"#f4c95d"')
  expect(await tab('tab-quick')).toContain('"bold":true')
  expect(await tab('tab-git')).toContain('"label":"Git"')
  expect(await tab('tab-git')).toContain('"color":"suggestion"')
  expect(await tab('tab-git')).not.toContain('backgroundColor')
  expect(await ui.find({ key: 'tab-history' })).toBeUndefined()
  await ui.press({ key: 'tab-git' })
  expect(await tab('tab-git')).toContain('"label":"▸ Git"')
  expect(await tab('tab-git')).toContain('"backgroundColor":"#2f4d47"')
  expect(await tab('tab-quick')).toContain('"label":"プロンプト"')
  expect(await tab('tab-quick')).toContain('"color":"suggestion"')
  expect(await tab('tab-quick')).not.toContain('backgroundColor')
  await ui.unmount()
})

test('the tabs are in the order Git, プロンプト', async ($, on) => {
  fakeEngine(on)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const json = JSON.stringify(await ui.drawn())
  expect(json.indexOf('tab-git')).toBeGreaterThan(-1)
  expect(json.indexOf('tab-git')).toBeLessThan(json.indexOf('tab-quick'))
  await ui.unmount()
})

test('one blank row separates the tabs from the body, on both tabs', async ($, on) => {
  fakeEngine(on)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // タブの行と本文は同じ縦並びの Box にあり、本文は 1 行（marginTop 1）あけて置かれる。
  const gap = async () => {
    const tabs = ancestorsOf(await ui.drawn(), 'tab-quick').at(-1) as { props?: { flexDirection?: string }; children?: { props?: { marginTop?: number } }[] }
    const column = ancestorsOf(await ui.drawn(), 'tab-quick').at(-2) as { props?: { flexDirection?: string }; children?: { props?: { marginTop?: number } }[] }
    expect(tabs).toBeDefined()
    return column.props?.flexDirection === 'column' && (column.props as { gap?: number }).gap === 1
  }
  expect(await gap()).toBe(true)
  await ui.press({ key: 'tab-git' })
  expect(await gap()).toBe(true)
  await ui.unmount()
})

test('history shows a note when nothing was sent', async ($, on) => {
  fakeEngine(on)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-quick' })
  expect(await ui.find({ type: 'Text', text: 'なし' })).toBeDefined()
  await ui.unmount()
})

test('history records only prompts the user sent: Enter, the phone or web, and the pane\'s own send', async ($, on) => {
  fakeEngine(on)
  await send($, 'typed')
  await send($, 'remote', { kind: 'bridge' })
  await send($, 'quick', { kind: 'plugin', name: 'sidekick' })
  await send($, 'to subagent', { kind: 'plugin', name: 'other' })
  await send($, 'notice', { kind: 'task-notification' })
  await send($, 'loop', { kind: 'scheduled-trigger' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-quick' })
  expect(await rows(ui)).toEqual(['3. quick', '2. remote', '1. typed'])
  await ui.unmount()
})
