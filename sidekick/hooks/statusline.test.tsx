import { expect, test } from 'claude-code/testing'

import type { StatusArgs } from './statusline'
import { renderStatusLine } from './statusline'
import { ESC, textsOf } from './test-kit'

// 注入する Box・Text は名前の文字列。描かれた { type, props, children } の木を調べる。
const ui = { Box: 'Box', Text: 'Text' }

const BASE: StatusArgs = {
  cwd: null,
  git: null,
  model: null,
  effort: null,
  context: null,
  limits: [],
  run: { state: null, tool: null, elapsedMs: null },
}
const texts = (over: Partial<StatusArgs> = {}) => textsOf(renderStatusLine(ui, { ...BASE, ...over }))
const joined = (over: Partial<StatusArgs> = {}) => texts(over).join(' ')

test('row 1 shows the directory, the branch with 未 commit N, and the model / effort', async () => {
  const out = joined({ cwd: 'D:/p', git: { branch: 'main', dirtyCount: 3 }, model: 'claude-sonnet-5-5', effort: 'high' })
  expect(out).toContain('D:/p')
  expect(out).toContain('main')
  expect(out).toContain('未 commit 3')
  expect(out).toContain('Sonnet 5.5')
  expect(out).toContain('high')
})

test('row 2 shows the context, both limits and the run state', async () => {
  const limits = [
    { label: '5時間枠' as const, percent: 41, remaining: '2h' },
    { label: '7日枠' as const, percent: 22, remaining: null },
  ]
  const out = joined({ context: { percent: 58, tokens: 116_000, window: 200_000 }, limits })
  expect(out).toContain('58%')
  expect(out).toContain('116k / 200k')
  expect(out).toContain('5時間枠')
  expect(out).toContain('41%')
  expect(out).toContain('7日枠')
  expect(out).toContain('22%')
  const running = joined({ run: { state: 'running', tool: 'Bash', elapsedMs: 42_000 } })
  expect(running).toContain('⚡ 実行中 Bash')
  expect(running).toContain('0m42s')
  expect(joined({ run: { state: 'stopped', tool: null, elapsedMs: null } })).toContain('💤 停止中')
})

test('unreadable items are left out', async () => {
  const out = joined({ cwd: 'D:/p' })
  expect(out).toContain('D:/p')
  for (const word of ['未 commit', '%', '5時間枠', '7日枠', '実行中', '停止中', 'Sonnet']) {
    expect(out).not.toContain(word)
  }
})

test('control characters in the branch and the directory are removed', async () => {
  const out = joined({ cwd: `D:/${ESC}[31mp`, git: { branch: `a${ESC}[31mb`, dirtyCount: 0 } })
  expect(out).not.toContain(ESC)
})

test('effort max is bold; the other efforts are not', async () => {
  const bold = (effort: string) => {
    const tree = renderStatusLine(ui, { ...BASE, model: 'claude-sonnet-5-5', effort }) as any
    const found: any[] = []
    const walk = (n: any) => {
      if (n?.type === 'Text' && n.children?.includes(effort)) found.push(n)
      for (const c of n?.children ?? []) if (typeof c === 'object' && c !== null) walk(c)
    }
    walk(tree)

    return found[0]?.props?.bold === true
  }
  expect(bold('max')).toBe(true)
  expect(bold('high')).toBe(false)
}) 

test('row 1 starts with the model and effort, then the directory and the branch', async () => {
  const out = joined({ cwd: 'D:/p', git: { branch: 'main', dirtyCount: 3 }, model: 'claude-sonnet-5-5', effort: 'high' })
  expect(out.indexOf('Sonnet 5.5')).toBeLessThan(out.indexOf('D:/p'))
  expect(out.indexOf('D:/p')).toBeLessThan(out.indexOf('main'))
})

test('the context bar is drawn with the thin ▬ like the limit bars, not the full-height █', async () => {
  const json = JSON.stringify(renderStatusLine(ui, { ...BASE, context: { percent: 58, tokens: 116_000, window: 200_000 } }))
  expect(json).toContain('▬')
  expect(json).not.toContain('█')
})
