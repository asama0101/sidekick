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

// エンジンの代わり。store は Map。fork は、提案を 1 つ返す。
function engine(on: any, initial: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(initial))
  const seen = { commands: [] as string[], store }
  on('store.get', (_: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_: any, e: any) => {
    store.set(e.key, e.value)

    return { value: undefined }
  })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.cwd', () => ({ value: 'D:/p' }))
  on('clock.every', () => ({ deny: 'test: no timers' }))
  on('clock.sleep', (_: any, e: any) => (e.ms === 30_000 ? new Promise(() => {}) : { value: undefined }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('model.fork', () => ({ value: { isAnswered: true, text: JSON.stringify({ reason: 'R', steps: ['案 A で進めて'] }), usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }))
  on('command.run', (_: any, e: any) => {
    seen.commands.push(e.command)

    return { text: '' }
  })
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))

  return seen
}

const start = ($: any) => $.session.start({ cwd: 'D:/p', surface: 'terminal', interactive: true })
const mount = ($: any) => $.ui.mount({ ...PANE, surface: 'terminal' })
const done = (over: object = {}): any => ({ answer: 'a', durationMs: 5, isAborted: false, turnId: 't1', reason: 'answer', ...over })

test('the first start adds /compact and /clear to the saved phrases once; deleting them keeps them gone', async ($, on) => {
  const seen = engine(on, { quick: ['普通の文'] })
  await start($)
  await settle()
  expect(seen.store.get('quick')).toEqual(['/compact', '/clear', '普通の文'])
  expect(seen.store.get('cmdSeeded')).toBe(true)
  const ui = await mount($)
  expect(labelsOf(await ui.drawn())).toEqual(expect.arrayContaining(['/compact', '/clear']))
  await ui.press({ key: 'cmd-del-0' })
  await ui.press({ key: 'cmd-del-0' })
  await settle()
  expect(seen.store.get('quick')).toEqual(['普通の文'])
  await ui.unmount()
  // 次のセッションでは、足し直さない。
  await start($)
  await settle()
  expect(seen.store.get('quick')).toEqual(['普通の文'])
})

test('with nothing saved the first start leaves just the two commands', async ($, on) => {
  const seen = engine(on)
  await start($)
  await settle()
  expect(seen.store.get('quick')).toEqual(['/compact', '/clear'])
})

test('the sections run top to bottom: commands, 提案, 定型文, the tab row, the tab body', async ($, on) => {
  engine(on, { quick: ['/compact', '普通の文'], cmdSeeded: true })
  await start($)
  const ui = await mount($)
  await ui.press({ key: 'tab-quick' })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.turn.complete(done())
  await settle()
  const flat = JSON.stringify(await ui.drawn())
  const at = (w: string) => flat.indexOf(w)
  expect(at('"key":"cmd-0"')).toBeGreaterThan(-1)
  expect(at('"key":"cmd-0"')).toBeLessThan(at('"key":"band-step-0"'))
  expect(at('"key":"band-step-0"')).toBeLessThan(at('"key":"quick-0"'))
  expect(at('"key":"quick-0"')).toBeLessThan(at('"key":"tab-quick"'))
  expect(at('"key":"tab-quick"')).toBeLessThan(at('quick-new-'))
})

test('every section is a framed box with a heading: コマンド, 提案, 定型文', async ($, on) => {
  engine(on, { quick: ['/compact', '普通の文'], cmdSeeded: true })
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.turn.complete(done())
  await settle()
  const t = textsOf(await ui.drawn())
  for (const heading of ['コマンド', '💡 提案', '定型文']) {
    expect(t).toContain(heading)
  }
  expect(t.some(x => x.startsWith('━━ 💡') || x.startsWith('━━ 定型文'))).toBe(false)
  await ui.unmount()
})

test('the 定型文 list and the command row stay on screen when the Git tab is open', async ($, on) => {
  engine(on, { quick: ['/compact', '普通の文'], cmdSeeded: true })
  await start($)
  const ui = await mount($)
  await ui.press({ key: 'tab-git' })
  const flat = JSON.stringify(await ui.drawn())
  expect(flat).toContain('"key":"cmd-0"')
  expect(flat).toContain('"key":"quick-0"')
  expect(flat).not.toContain('quick-new-')
  await ui.unmount()
})

test('a running subagent shows its type and disappears when its turn completes', async ($, on) => {
  engine(on, { quick: [], cmdSeeded: true })
  on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }))
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.agent.spawn({ tool_use_id: 'u1', prompt: 'p', description: 'd', subagentType: 'Explore' } as any)
  await $.turn.start({ text: 'p', turnId: 's1', agentId: 'a1' })
  await settle()
  expect(textsOf(await ui.drawn())).toContain('⚡ サブエージェント Explore')
  await $.turn.complete(done({ turnId: 's1', agentId: 'a1' }))
  await settle()
  expect(textsOf(await ui.drawn()).join(' ')).not.toContain('サブエージェント')
  await ui.unmount()
})

test('the subagent type comes from the agent list by id, not from the order of spawns', async ($, on) => {
  engine(on, { quick: [], cmdSeeded: true })
  on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }))
  on('agent.list', () => ({ value: [{ id: 'a1', type: 'Plan' }] }))
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.agent.spawn({ tool_use_id: 'u1', prompt: 'p', description: 'd', subagentType: 'Explore' } as any)
  await $.turn.start({ text: 'p', turnId: 's1', agentId: 'a1' })
  await settle()
  expect(textsOf(await ui.drawn())).toContain('⚡ サブエージェント Plan')
  await ui.unmount()
})

test('the tabs sit inside the last frame: the open tab is a dark teal band with yellow text, the other a teal [bracketed] button', async ($, on) => {
  engine(on, { quick: ['普通の文'], cmdSeeded: true })
  await start($)
  const ui = await mount($)
  await ui.press({ key: 'tab-quick' })
  const open = JSON.stringify(await ui.find({ key: 'tab-quick' }))
  // 暗い青緑の帯に、黄色の太字（明るい黄色の帯は、まぶしいため使わない）。
  expect(open).toContain('"backgroundColor":"#2f4d47"')
  expect(open).toContain('"color":"#f4c95d"')
  expect(open).not.toContain('"backgroundColor":"#f4c95d"')
  const other = JSON.stringify(await ui.find({ key: 'tab-git' }))
  expect(other).toContain('"color":"suggestion"')
  expect(other).toContain('[🔀 Git]')
  await ui.press({ key: 'tab-git' })
  expect(JSON.stringify(await ui.find({ key: 'tab-git' }))).toContain('"backgroundColor":"#2f4d47"')
  expect(JSON.stringify(await ui.find({ key: 'tab-quick' }))).toContain('[💬 プロンプト]')
  await ui.unmount()
})

test('no line of the pane is a ━ rule any more', async ($, on) => {
  engine(on, { quick: ['/compact', '普通の文'], cmdSeeded: true })
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.turn.complete(done())
  await settle()
  expect(textsOf(await ui.drawn()).some(x => x.includes('━'))).toBe(false)
  await ui.unmount()
})

test('the pane draws in a very narrow terminal (20 columns) without failing', async ($, on) => {
  engine(on, { quick: ['/compact', '普通の文'], cmdSeeded: true })
  await start($)
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 20 }, surface: 'terminal' })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.turn.complete(done())
  await settle()
  expect(textsOf(await ui.drawn()).length).toBeGreaterThan(0)
  await ui.unmount()
})

test('five framed boxes run top to bottom: the top one, commands, 提案, 定型文, the tabs', async ($, on) => {
  engine(on, { quick: ['/compact', '普通の文'], cmdSeeded: true })
  await start($)
  const ui = await mount($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.turn.complete(done())
  await settle()
  const tree = await ui.drawn()
  const frames: any[] = []
  const walk = (n: any) => {
    if (typeof n !== 'object' || n === null) return
    if (n.props?.borderStyle === 'round') frames.push(n)
    for (const c of n.children ?? []) walk(c)
  }
  walk(tree)
  expect(frames).toHaveLength(5)
  const heading = (f: any) => textsOf(f)[0]
  expect(heading(frames[0])?.startsWith('💤 停止中')).toBe(true)
  expect(heading(frames[1])).toBe('コマンド')
  expect(heading(frames[2])).toBe('💡 提案')
  expect(heading(frames[3])).toBe('定型文')
  expect(JSON.stringify(frames[4])).toContain('tab-quick')
  await ui.unmount()
})
