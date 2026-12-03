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

function fakeEngine(on: any) {
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('session.cwd', () => ({ value: 'D:/p' }))
  // 保存先は空（読めないと、定型文の追加を受け付けないため）。
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
}

const send = ($: any, text: string) => $.prompt.submit({ text, origin: { kind: 'composer' } })
const mount = ($: any) => $.ui.mount({ ...PANE, surface: 'terminal' })

test('the pane has two tabs, プロンプト and Git, and no 履歴 tab', async ($, on) => {
  fakeEngine(on)
  const ui = await mount($)
  const flat = JSON.stringify(await ui.drawn())
  expect(flat).toContain('tab-quick')
  expect(flat).toContain('tab-git')
  expect(flat).not.toContain('tab-history')
  expect(flat).toContain('💬 プロンプト')
  await ui.unmount()
})

test('the プロンプト tab folds 最近送った文; the toggle opens it, and ＋ 定型文に追加 adds to the list', async ($, on) => {
  fakeEngine(on)
  await send($, 'hello')
  const ui = await mount($)
  await ui.press({ key: 'tab-quick' })
  expect(labelsOf(await ui.drawn())).toContain('▸ 最近送った文（1）')
  expect(textsOf(await ui.drawn()).filter(t => /^[0-9]+\. /.test(t))).toEqual([])
  await ui.press({ key: 'recent-toggle' })
  expect(labelsOf(await ui.drawn())).toContain('▾ 最近送った文（1）')
  expect(textsOf(await ui.drawn()).filter(t => /^[0-9]+\. /.test(t))).toEqual(['1. hello'])
  await ui.press({ key: 'history-add-1' })
  expect(textsOf(await ui.drawn()).filter(t => t === 'hello')).toHaveLength(1)
  await ui.press({ key: 'recent-toggle' })
  expect(labelsOf(await ui.drawn())).toContain('▸ 最近送った文（1）')
  await ui.unmount()
})

test('the pane has no session header, no 凡例 and no goal', async ($, on) => {
  fakeEngine(on)
  const ui = await mount($)
  const t = textsOf(await ui.drawn()).join(' ')
  for (const word of ['Session', '凡例', '🎯 ゴール', '📊 コンテキスト', '⏳ 5時間枠']) {
    expect(t).not.toContain(word)
  }
  await ui.unmount()
})
