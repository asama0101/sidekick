import { expect, test } from 'claude-code/testing'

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

function engine(on: any) {
  const seen = { commands: [] as { command: string; args: string }[], submitted: [] as string[], toasts: [] as string[] }
  on('store.get', (_: any, e: any) => ({ value: e.key === 'quick' ? PHRASES : undefined }))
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
