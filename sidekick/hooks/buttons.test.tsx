import { expect, test } from 'claude-code/testing'

import { renderHistoryTab } from './history-view'
import { renderMore } from './more'
import { renderPromptTab } from './quick-view'
import { buttonFaces, labelsOf, textsOf } from './test-kit'

// 注入する Box・Text・Button・Input は名前の文字列。描かれた { type, props, children } の木を調べる。
const ui = { Box: 'Box', Text: 'Text', Button: 'Button', Input: 'Input' }
const noop = () => {}

test('最近送った文 is a plain heading, always followed by its body', async () => {
  const tree = renderPromptTab(ui, { total: 2, onAdd: noop, recent: { count: 3, body: 'BODY' } })
  expect(buttonFaces(tree)).toEqual([])
  expect(textsOf(tree)).toContain('最近送った文（3）')
  expect(JSON.stringify(tree)).toContain('BODY')
})

test('the history rows have only 定型文に追加, in square brackets; the label stays', async () => {
  const tree = renderHistoryTab(ui, { sent: ['hello'], onAddQuick: noop })
  expect(buttonFaces(tree)).toEqual(['[＋ 定型文に追加]'])
  expect(labelsOf(tree)).toEqual(['＋ 定型文に追加'])
})

test('the もっと見る and 閉じる buttons wear square brackets; labels stay', async () => {
  const closed = renderMore(ui, { tab: 'quick', total: 7, open: false, onToggle: noop })
  expect(buttonFaces(closed)).toEqual(['[▾ もっと見る（あと 2 件）]'])
  const open = renderMore(ui, { tab: 'quick', total: 7, open: true, onToggle: noop })
  expect(buttonFaces(open)).toEqual(['[▴ 閉じる]'])
  expect(labelsOf(open)).toEqual(['▴ 閉じる'])
})
