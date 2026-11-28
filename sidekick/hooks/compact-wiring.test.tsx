import { expect, test } from 'claude-code/testing'

import { labelsOf } from './test-kit'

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

// エンジンの代わり。command.run の呼び出しと、送られた文を残す。
function engine(on: any, opts: { percent?: number } = {}) {
  const seen = { commands: [] as { command: string; args: string }[], submitted: [] as string[], toasts: [] as string[] }
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [{ id: 'sidekick', isPlaced: true }] }))
  on('session.cwd', () => ({ value: 'D:/p' }))
  on('clock.every', () => ({ deny: 'test: no timers' }))
  on('clock.sleep', () => ({ value: undefined }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000, tokens: 1000, percent: opts.percent ?? 85 }, rateLimits: [] } }))
  on('session.model', () => ({ value: 'claude-test-model' }))
  on('tool.call', () => ({ result: {} }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('command.run', (_: any, e: any) => {
    seen.commands.push({ command: e.command, args: e.args })

    return { text: '' }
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
const labels = async (ui: any) => labelsOf(await ui.drawn())
const done = (over: object = {}): any => ({ answer: 'a', durationMs: 5, isAborted: false, turnId: 't1', reason: 'answer', ...over })

test('at 80% and over the pane offers /compact を実行 and 要約して続ける; under 80% it does not', async ($, on) => {
  engine(on, { percent: 85 })
  await start($)
  await settle()
  const ui = await mount($)
  expect(await labels(ui)).toEqual(expect.arrayContaining(['/compact を実行', '要約して続ける']))
  await ui.unmount()
})

test('under 80% there is no compact offer', async ($, on) => {
  engine(on, { percent: 79 })
  await start($)
  await settle()
  const ui = await mount($)
  expect(await labels(ui)).not.toContain('/compact を実行')
  await ui.unmount()
})

test('the offer is not drawn while Claude runs', async ($, on) => {
  engine(on)
  await start($)
  await settle()
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await settle()
  expect(await labels(ui)).not.toContain('/compact を実行')
  await $.turn.complete(done())
  await settle()
  expect(await labels(ui)).toContain('/compact を実行')
  await ui.unmount()
})

test('/compact を実行 runs the command; 要約して続ける sends the summary request', async ($, on) => {
  const seen = engine(on)
  await start($)
  await settle()
  const ui = await mount($)
  await ui.press({ key: 'compact-step-0' })
  await settle()
  expect(seen.commands).toEqual([{ command: 'compact', args: '' }])
  expect(seen.submitted).toEqual([])
  await ui.press({ key: 'compact-step-1' })
  await settle()
  expect(seen.submitted).toEqual(['ここまでの内容を要約して、続きから進めてください'])
  await ui.unmount()
})

test('a second press on the compact offer within 3 seconds is ignored', async ($, on) => {
  const seen = engine(on)
  await start($)
  await settle()
  const ui = await mount($)
  await ui.press({ key: 'compact-step-0' })
  await ui.press({ key: 'compact-step-0' })
  await settle()
  expect(seen.commands).toEqual([{ command: 'compact', args: '' }])
  // 別の行は、続けて押せる。
  await ui.press({ key: 'compact-step-1' })
  await settle()
  expect(seen.submitted).toEqual(['ここまでの内容を要約して、続きから進めてください'])
  await ui.unmount()
})
