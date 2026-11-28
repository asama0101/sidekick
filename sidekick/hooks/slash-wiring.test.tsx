import { expect, test } from 'claude-code/testing'

import { labelsOf, textsOf } from './test-kit'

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

// 0: /compact, 1: /clear, 2: /foo bar baz, 3: 普通の文
const PHRASES = ['/compact', '/clear', '/foo bar baz', '普通の文']

function engine(on: any, phrases: string[] = PHRASES) {
  const seen = { commands: [] as { command: string; args: string }[], submitted: [] as string[], toasts: [] as string[] }
  on('store.get', (_: any, e: any) => ({ value: e.key === 'quick' ? phrases : undefined }))
  on('store.set', () => ({ value: undefined }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('command.run', (_: any, e: any) => {
    seen.commands.push({ command: e.command, args: e.args })

    return { text: '' }
  })
  on('prompt.submit', (_: any, e: any) => {
    seen.submitted.push(e.text)

    return { text: e.text }
  })
  // fork の 30 秒の時間切れは、返さない（fork の答えを待たせる）。
  on('clock.sleep', (_: any, e: any) => (e.ms === 30_000 ? new Promise(() => {}) : { value: undefined }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('model.fork', () => ({ value: { isAnswered: true, text: JSON.stringify({ reason: 'R', steps: ['案 A で進めて'] }), usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }))
  on('ui.toast', (_: any, e: any) => {
    seen.toasts.push(e.text)

    return { value: undefined }
  })

  return seen
}

const start = ($: any) => $.session.start({ cwd: 'D:/p', surface: 'terminal', interactive: true })
const mount = ($: any) => $.ui.mount({ ...PANE, surface: 'terminal' })

test('a phrase that starts with / runs as a command; a plain phrase is sent as a prompt', async ($, on) => {
  const seen = engine(on)
  await start($)
  const ui = await mount($)
  await ui.press({ key: 'quick-0' })
  await ui.press({ key: 'quick-2' })
  expect(seen.commands).toEqual([
    { command: 'compact', args: '' },
    { command: 'foo', args: 'bar baz' },
  ])
  expect(seen.submitted).toEqual([])
  await ui.press({ key: 'quick-3' })
  expect(seen.submitted).toEqual(['普通の文'])
  await ui.unmount()
})

test('/clear needs a second press: the first only tells, the second runs it', async ($, on) => {
  const seen = engine(on)
  await start($)
  const ui = await mount($)
  await ui.press({ key: 'quick-1' })
  expect(seen.commands).toEqual([])
  expect(seen.toasts).toContain('もう一度押すと /clear を実行します')
  await ui.press({ key: 'quick-1' })
  expect(seen.commands).toEqual([{ command: 'clear', args: '' }])
  await ui.unmount()
})

test('another phrase between the two presses cancels the first /clear press', async ($, on) => {
  const seen = engine(on)
  await start($)
  const ui = await mount($)
  await ui.press({ key: 'quick-1' })
  await ui.press({ key: 'quick-0' })
  await ui.press({ key: 'quick-1' })
  expect(seen.commands).toEqual([{ command: 'compact', args: '' }])
  await ui.unmount()
})

test('switching the tab between the two presses cancels the first /clear press', async ($, on) => {
  const seen = engine(on)
  await start($)
  const ui = await mount($)
  await ui.press({ key: 'quick-1' })
  await ui.press({ key: 'tab-git' })
  await ui.press({ key: 'tab-quick' })
  await ui.press({ key: 'quick-1' })
  expect(seen.commands).toEqual([])
  await ui.unmount()
})

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))
const settle = async () => {
  for (let i = 0; i < 20; i++) await flush()
}

test('a command run from a phrase lands in 最近送った文 and clears the old suggestions', async ($, on) => {
  engine(on)
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.turn.complete({ answer: 'a', durationMs: 5, isAborted: false, turnId: 't1', reason: 'answer' })
  await settle()
  expect(labelsOf(await ui.drawn())).toContain('案 A で進めて')
  await ui.press({ key: 'quick-0' })
  await settle()
  expect(labelsOf(await ui.drawn())).not.toContain('案 A で進めて')
  await ui.press({ key: 'recent-toggle' })
  expect(textsOf(await ui.drawn()).filter(t => /^[0-9]+\. /.test(t))).toEqual(['1. /compact'])
  await ui.unmount()
})

test('opening 最近送った文 between the two presses cancels the first /clear press', async ($, on) => {
  const seen = engine(on)
  await start($)
  const ui = await mount($)
  await ui.press({ key: 'quick-1' })
  await ui.press({ key: 'recent-toggle' })
  await ui.press({ key: 'quick-1' })
  expect(seen.commands).toEqual([])
  await ui.unmount()
})

// 保存した定型文が空でも、/compact と /clear の固定ボタンは出る。
const emptyStoreEngine = (on: any) => engine(on, [])

test('the プロンプト tab has fixed /compact and /clear buttons even with no saved phrase', async ($, on) => {
  const seen = emptyStoreEngine(on)
  await start($)
  const ui = await mount($)
  expect(labelsOf(await ui.drawn())).toEqual(expect.arrayContaining(['/compact', '/clear']))
  await ui.press({ key: 'cmd-compact' })
  expect(seen.commands).toEqual([{ command: 'compact', args: '' }])
  await ui.unmount()
})

test('the fixed /clear button needs a second press, like a phrase', async ($, on) => {
  const seen = emptyStoreEngine(on)
  await start($)
  const ui = await mount($)
  await ui.press({ key: 'cmd-clear' })
  expect(seen.commands).toEqual([])
  expect(seen.toasts).toContain('もう一度押すと /clear を実行します')
  await ui.press({ key: 'cmd-clear' })
  expect(seen.commands).toEqual([{ command: 'clear', args: '' }])
  await ui.unmount()
})
