import { expect, test } from 'claude-code/testing'

import { createClearGuard, parseSlash } from './lib'

test('parseSlash splits /command and its arguments; anything else is null', async () => {
  expect(parseSlash('/compact')).toEqual({ command: 'compact', args: '' })
  expect(parseSlash('/foo bar baz')).toEqual({ command: 'foo', args: 'bar baz' })
  expect(parseSlash('/plugin:skill  x')).toEqual({ command: 'plugin:skill', args: 'x' })
  expect(parseSlash('hello')).toBeNull()
  expect(parseSlash('/ x')).toBeNull()
  expect(parseSlash('/')).toBeNull()
  expect(parseSlash(' /compact')).toBeNull()
})

test('the clear guard runs on the second press of the same key within 3 seconds', async () => {
  let now = 1000
  const guard = createClearGuard(() => now)
  expect(guard.press('/clear')).toBe('armed')
  now += 2000
  expect(guard.press('/clear')).toBe('run')
  // 実行したら、また 1 回目から。
  expect(guard.press('/clear')).toBe('armed')
})

test('the clear guard lets go after 3 seconds, after another key, and after reset', async () => {
  let now = 1000
  const guard = createClearGuard(() => now)
  guard.press('/clear')
  now += 3001
  expect(guard.press('/clear')).toBe('armed')
  expect(guard.press('/clear x')).toBe('armed')
  expect(guard.press('/clear')).toBe('armed')
  guard.reset()
  expect(guard.press('/clear')).toBe('armed')
  now += 3000
  expect(guard.press('/clear')).toBe('run')
})
