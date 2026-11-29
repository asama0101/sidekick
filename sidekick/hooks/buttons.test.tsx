import { expect, test } from 'claude-code/testing'

import { renderHistoryTab } from './history-view'
import { renderMore } from './more'
import { renderPromptTab } from './quick-view'
import { buttonFaces, labelsOf } from './test-kit'

// 注入する Box・Text・Button・Input は名前の文字列。描かれた { type, props, children } の木を調べる。
const ui = { Box: 'Box', Text: 'Text', Button: 'Button', Input: 'Input' }
const noop = () => {}

test('the 最近送った文 toggle wears square brackets and keeps its label', async () => {
  const closed = renderPromptTab(ui, { total: 2, onAdd: noop, recent: { count: 3, open: false, onToggleOpen: noop, body: null } })
  expect(buttonFaces(closed)).toEqual(['[▸ 最近送った文（3）]'])
  expect(labelsOf(closed)).toEqual(['▸ 最近送った文（3）'])
  const open = renderPromptTab(ui, { total: 2, onAdd: noop, recent: { count: 3, open: true, onToggleOpen: noop, body: null } })
  expect(buttonFaces(open)).toEqual(['[▾ 最近送った文（3）]'])
})

test('the history rows wear square brackets: 全文 and 定型文に追加; labels stay', async () => {
  const tree = renderHistoryTab(ui, { sent: ['hello'], chosen: null, open: false, onToggleFull: noop, onAddQuick: noop, onToggleMore: noop })
  expect(buttonFaces(tree)).toEqual(['[▾ 全文]', '[＋ 定型文に追加]'])
  expect(labelsOf(tree)).toEqual(['▾ 全文', '＋ 定型文に追加'])
  const shown = renderHistoryTab(ui, { sent: ['hello'], chosen: 1, open: false, onToggleFull: noop, onAddQuick: noop, onToggleMore: noop })
  expect(buttonFaces(shown)[0]).toBe('[▴ 短く]')
})

test('the もっと見る and 閉じる buttons wear square brackets; labels stay', async () => {
  const closed = renderMore(ui, { tab: 'quick', total: 7, open: false, onToggle: noop })
  expect(buttonFaces(closed)).toEqual(['[▾ もっと見る（あと 2 件）]'])
  const open = renderMore(ui, { tab: 'quick', total: 7, open: true, onToggle: noop })
  expect(buttonFaces(open)).toEqual(['[▴ 閉じる]'])
  expect(labelsOf(open)).toEqual(['▴ 閉じる'])
})
