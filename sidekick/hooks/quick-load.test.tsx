import { expect, test } from 'claude-code/testing'

import { textsOf } from './test-kit'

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

// failGets: 先頭から何回、store.get が例外を投げるか（Infinity で、いつも）。
// slow.on を true にすると、store.get の返事が 20 ms 遅れる（続けて押したとき、2 回目も「空」と見えるように）。
function fakeEngine(on: any, entries: Record<string, unknown>, failGets = 0) {
  const slow = { on: false }
  const saved = new Map<string, unknown>(Object.entries(entries))
  const toasts: string[] = []
  let gets = 0
  on('store.get', (_: any, e: any) => {
    gets += 1
    if (gets <= failGets) {
      throw new Error('store unavailable')
    }

    if (slow.on) {
      return new Promise(resolve => setTimeout(() => resolve({ value: saved.get(e.key) }), 20))
    }

    return { value: saved.get(e.key) }
  })
  on('store.set', (_: any, e: any) => {
    saved.set(e.key, e.value)

    return { value: undefined }
  })
  on('ui.toast', (_: any, e: any) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))

  return { saved, toasts, slow }
}

const start = ($: any) => $.session.start({ cwd: 'D:/p', surface: 'terminal', interactive: true })
const labels = async (ui: any): Promise<string[]> => textsOf(await ui.drawn()).filter((text, i, all) => !all.slice(0, i + 1).some(t => t.startsWith('最近送った文（')) && !/^\[?[▲▼] /.test(text) && !text.startsWith('━━') && !text.startsWith('💤') && !['定型文', 'コマンド'].includes(text) && !/^\s*━+$/.test(text))
const open = async ($: any) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-quick' })

  return ui
}

test('an empty list is re-read from the store at render when session.start never ran', async ($, on) => {
  fakeEngine(on, { quick: ['x', 'y'], cmdSeeded: true })
  const ui = await open($)
  expect(await labels(ui)).toEqual(['x', 'y'])
  await ui.unmount()
})

test('a failed read at session start is retried at render', async ($, on) => {
  const { toasts } = fakeEngine(on, { quick: ['x', 'y'], cmdSeeded: true }, 1)
  await start($)
  const ui = await open($)
  expect(await labels(ui)).toEqual(['x', 'y'])
  expect(toasts.filter(t => t === '定型文を読み込めませんでした（取得に失敗）')).toHaveLength(1)
  await ui.unmount()
})

test('adding while the store cannot be read does not touch the store', async ($, on) => {
  const { saved, toasts } = fakeEngine(on, { quick: ['x', 'y'], cmdSeeded: true }, Infinity)
  await start($)
  const ui = await open($)
  await ui.input({ key: 'quick-new-0', text: '新しい文' })
  expect(saved.get('quick')).toEqual(['x', 'y'])
  expect(await labels(ui)).toEqual(['なし'])
  expect(toasts).toContain('定型文を読み込めていないため、変更できません')
  await ui.unmount()
})

test('a legitimately empty list is not re-read into a loop and shows no toast', async ($, on) => {
  const { toasts } = fakeEngine(on, { quick: [], cmdSeeded: true })
  await start($)
  const ui = await open($)
  expect(await labels(ui)).toEqual(['なし'])
  expect(toasts.filter(t => t.startsWith('定型文を読み込め'))).toEqual([])
  await ui.unmount()
})

test('a failure that keeps happening is announced once', async ($, on) => {
  const { toasts } = fakeEngine(on, { quick: ['x'], cmdSeeded: true }, Infinity)
  await start($)
  const ui = await open($)
  await ui.press({ key: 'tab-git' })
  await ui.press({ key: 'tab-quick' })
  expect(toasts.filter(t => t.startsWith('定型文を読み込めませんでした'))).toHaveLength(1)
  await ui.unmount()
})

test('two presses while the list is still empty do not undo each other', async ($, on) => {
  const { saved, slow } = fakeEngine(on, { quick: ['x', 'y', 'z'], cmdSeeded: true })
  const ui = await open($)
  slow.on = true
  await Promise.all([ui.press({ key: 'quick-del-0' }), ui.press({ key: 'quick-del-1' })])
  await new Promise(resolve => setTimeout(resolve, 200))
  expect(saved.get('quick')).toEqual(['z'])
  await ui.unmount()
})
