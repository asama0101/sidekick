import { expect, test } from 'claude-code/testing'

import { addHistory, createClearGuard, moveQuickInGroup, parseSlash, splitPhrases } from './lib'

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

test('splitPhrases puts the / phrases in commands and the others in texts, keeping the order', async () => {
  expect(splitPhrases(['a', '/compact', 'b', '/clear'])).toEqual({ commands: ['/compact', '/clear'], texts: ['a', 'b'] })
  expect(splitPhrases([])).toEqual({ commands: [], texts: [] })
})

test('moveQuickInGroup swaps a phrase with the nearest neighbour of the same group, skipping the other group', async () => {
  const list = ['a', '/x', 'b', '/y', 'c']
  expect(moveQuickInGroup(list, 'b', -1)).toEqual(['b', '/x', 'a', '/y', 'c'])
  expect(moveQuickInGroup(list, 'a', 1)).toEqual(['b', '/x', 'a', '/y', 'c'])
  expect(moveQuickInGroup(list, '/y', -1)).toEqual(['a', '/y', 'b', '/x', 'c'])
  // 端と、ない文は、そのまま。
  expect(moveQuickInGroup(list, 'a', -1)).toEqual(list)
  expect(moveQuickInGroup(list, 'c', 1)).toEqual(list)
  expect(moveQuickInGroup(list, 'zzz', 1)).toEqual(list)
})

test('splitPhrases puts the / phrases in commands and the others in texts, keeping the order', async () => {
  expect(splitPhrases(['a', '/compact', 'b', '/clear'])).toEqual({ commands: ['/compact', '/clear'], texts: ['a', 'b'] })
  expect(splitPhrases([])).toEqual({ commands: [], texts: [] })
})

test('moveQuickInGroup swaps a phrase with the nearest neighbour of the same group, skipping the other group', async () => {
  const list = ['a', '/x', 'b', '/y', 'c']
  expect(moveQuickInGroup(list, 'b', -1)).toEqual(['b', '/x', 'a', '/y', 'c'])
  expect(moveQuickInGroup(list, 'a', 1)).toEqual(['b', '/x', 'a', '/y', 'c'])
  expect(moveQuickInGroup(list, '/y', -1)).toEqual(['a', '/y', 'b', '/x', 'c'])
  // 端と、ない文は、そのまま。
  expect(moveQuickInGroup(list, 'a', -1)).toEqual(list)
  expect(moveQuickInGroup(list, 'c', 1)).toEqual(list)
  expect(moveQuickInGroup(list, 'zzz', 1)).toEqual(list)
})

test('addHistory appends, and drops the oldest once past 200', async () => {
  expect(addHistory(['a'], 'b')).toEqual(['a', 'b'])
  const full = Array.from({ length: 200 }, (_, i) => `p${i}`)
  const next = addHistory(full, 'new')
  expect(next).toHaveLength(200)
  expect(next[0]).toBe('p1')
  expect(next[199]).toBe('new')
})
