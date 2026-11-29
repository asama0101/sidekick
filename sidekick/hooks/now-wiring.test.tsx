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

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))
const settle = async () => {
  for (let i = 0; i < 20; i++) await flush()
}

// エンジンの代わり。abort された turnId と、送られた文を残す。
function engine(on: any, opts: { abortFails?: boolean } = {}) {
  const seen = { aborted: [] as string[], submitted: [] as string[], toasts: [] as string[] }
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [{ id: 'sidekick', isPlaced: true }] }))
  on('session.cwd', () => ({ value: 'D:/p' }))
  on('clock.every', () => ({ deny: 'test: no timers' }))
  on('clock.sleep', () => ({ value: undefined }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000, tokens: 1000, percent: 1 }, rateLimits: [] } }))
  on('session.model', () => ({ value: 'claude-test-model' }))
  on('tool.call', () => ({ result: {} }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('turn.abort', (_: any, e: any) => {
    if (opts.abortFails) throw new Error('abort failed')
    seen.aborted.push(e.turnId)

    return { value: undefined }
  })
  on('prompt.submit', (_: any, e: any) => {
    seen.submitted.push(e.text)

    return { text: e.text }
  })
  on('ui.toast', (_: any, e: any) => {
    seen.toasts.push(e.text)

    return { value: undefined }
  })

  return seen
}

const start = ($: any) => $.session.start({ cwd: 'D:/p', surface: 'terminal', interactive: true })
const mount = ($: any) => $.ui.mount({ ...PANE, surface: 'terminal' })
const texts = async (ui: any) => textsOf(await ui.drawn())
const labels = async (ui: any) => labelsOf(await ui.drawn())
const done = (over: object = {}): any => ({ answer: 'a', durationMs: 5, isAborted: false, turnId: 't1', reason: 'answer', ...over })

test('before any turn the top frame shows 💤 停止中 only; no ⚡ or ⚠ row', async ($, on) => {
  engine(on)
  await start($)
  const ui = await mount($)
  const t = await texts(ui)
  expect(t).toContain('💤 停止中')
  expect(t.join(' ')).not.toContain('⚡')
  expect(t.join(' ')).not.toContain('⚠')
  await ui.unmount()
})

test('after a turn the idle row shows the last turn; a new turn turns it into ⚡ 実行中', async ($, on) => {
  engine(on)
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.turn.complete(done({ durationMs: 102_000, usage: { input_tokens: 10_000, output_tokens: 8_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }))
  await settle()
  expect(await texts(ui)).toContain('💤 停止中  直近 1m42s  18k tokens')
  await $.turn.start({ text: 'again', turnId: 't2' })
  await settle()
  const t = await texts(ui)
  expect(t.some(x => x.startsWith('⚡ 実行中'))).toBe(true)
  expect(t.join(' ')).not.toContain('💤')
  await ui.unmount()
})

test('while Claude runs the pane shows a ⚡ row with 止める; 止める aborts the running turn', async ($, on) => {
  const seen = engine(on)
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await settle()
  expect((await texts(ui)).some(t => t.startsWith('⚡ 実行中'))).toBe(true)
  expect(await labels(ui)).toContain('■ 止める')
  await ui.press({ key: 'now-stop' })
  await settle()
  expect(seen.aborted).toEqual(['t1'])
  await ui.unmount()
})

test('a refused abort shows a toast and does not fail', async ($, on) => {
  const seen = engine(on, { abortFails: true })
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await settle()
  await ui.press({ key: 'now-stop' })
  await settle()
  expect(seen.toasts).toContain('止められませんでした')
  await ui.unmount()
})

test('after an error stop the pane shows ⚠ with the last tool; 原因を調べて sends the prompt; the next turn clears the row', async ($, on) => {
  const seen = engine(on)
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await $.turn.complete(done({ reason: 'error' }))
  await settle()
  expect(await texts(ui)).toContain('⚠ Bash エラーで停止')
  expect(await labels(ui)).toContain('▶ 原因を調べて')
  await ui.press({ key: 'now-investigate' })
  await settle()
  expect(seen.submitted).toEqual(['直近の Bash のエラーの原因を調べて'])
  await $.turn.start({ text: 'again', turnId: 't2' })
  await settle()
  expect((await texts(ui)).join(' ')).not.toContain('⚠')
  await ui.unmount()
})

test('a normal answer leaves no ⚠ row; a refusal reads 拒否で停止; an abort leaves no ⚠ row (the person stopped it)', async ($, on) => {
  engine(on)
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.turn.complete(done())
  await settle()
  expect((await texts(ui)).join(' ')).not.toContain('⚠')
  await $.turn.start({ text: 'x', turnId: 't2' })
  await $.tool.call({ tool: 'Edit', file_path: 'a' })
  await $.turn.complete(done({ turnId: 't2', reason: 'refusal' }))
  await settle()
  expect(await texts(ui)).toContain('⚠ Edit 拒否で停止')
  await $.turn.start({ text: 'y', turnId: 't3' })
  await $.turn.complete(done({ turnId: 't3', reason: 'aborted', isAborted: true }))
  await settle()
  expect((await texts(ui)).join(' ')).not.toContain('⚠')
  await ui.unmount()
})

test('a turn that used no tool does not borrow the tool name of an earlier turn', async ($, on) => {
  engine(on)
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'a', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await $.turn.complete(done())
  await $.turn.start({ text: 'b', turnId: 't2' })
  await $.turn.complete(done({ turnId: 't2', reason: 'error' }))
  await settle()
  const t = await texts(ui)
  expect(t).toContain('⚠ ツール エラーで停止')
  expect(t.join(' ')).not.toContain('Bash')
  await ui.unmount()
})
