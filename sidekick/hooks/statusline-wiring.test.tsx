import { expect, test } from 'claude-code/testing'

import { textsOf } from './test-kit'

const STATUS = {
  plugin: 'sidekick',
  component: 'StatusLine',
  surface: 'terminal',
  props: { text: null as string | null, isManaged: false, isWorking: false },
} as const

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))
const settle = async () => {
  for (let i = 0; i < 20; i++) await flush()
}

// エンジンの代わり。ticks: clock.every の周期を、その回数だけ通す。placed: パネルが置かれているか。
function engine(on: any, opts: { ticks?: number; placed?: boolean; status?: string | null; usage?: 'ok' | 'throw' } = {}) {
  const calls = { usage: 0 }
  let ticks = opts.ticks ?? 0
  const status = opts.status === undefined ? '?? a\0?? b\0' : opts.status
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [{ id: 'sidekick', isPlaced: opts.placed ?? true }] }))
  on('session.cwd', () => ({ value: 'D:/p' }))
  on('clock.every', () => (ticks-- > 0 ? { value: undefined } : { deny: 'test: no timers' }))
  on('clock.sleep', () => ({ value: undefined }))
  on('process.run', (_: any, e: any) => {
    const key = e.argv.slice(2).join(' ')
    const ok = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    if (status !== null && key === 'symbolic-ref -q HEAD') return ok('refs/heads/feat-x\n')
    if (status !== null && key === 'status --porcelain=v1 -z') return ok(status)

    return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('session.usage', () => {
    calls.usage++
    if (opts.usage === 'throw') throw new Error('usage failed')

    return { value: { startedAt: 0, context: { window: 200000, tokens: 116000, percent: 58 }, rateLimits: [{ kind: 'five_hour', percentUsed: 41 }] } }
  })
  on('session.model', () => ({ value: 'claude-test-model' }))
  on('tool.call', () => ({ result: {} }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))

  return calls
}

const start = ($: any) => $.session.start({ cwd: 'D:/p', surface: 'terminal', interactive: true })
const draw = async (ui: any) => textsOf(await ui.drawn())
const done = (over: object = {}): any => ({ answer: 'a', durationMs: 5, isAborted: false, turnId: 't1', reason: 'answer', ...over })

test('the status line draws the usage, the branch and the run state', async ($, on) => {
  engine(on)
  await start($)
  const ui = await $.ui.mount(STATUS)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await settle()
  const running = await draw(ui)
  expect(running).toContain('⚡ 実行中')
  expect(running).toContain('58%')
  expect(running.join(' ')).toContain('5時間枠')
  expect(running).toContain('🌿 feat-x')
  expect(running).toContain('未 commit 2')
  await $.turn.complete(done())
  await settle()
  expect(await draw(ui)).toContain('💤 停止中')
  await ui.unmount()
})

test("a statusLine command's output stays above our rows", async ($, on) => {
  engine(on)
  await start($)
  await settle()
  const ui = await $.ui.mount({ ...STATUS, props: { ...STATUS.props, text: 'cmd out' } })
  await settle()
  // 設定のコマンドの出力は、エンジンが描く（木の中では engine 要素）。その下に、こちらの行が続く。
  const flat = JSON.stringify(await ui.drawn())
  expect(flat).toContain('"type":"engine"')
  expect(flat.indexOf('"type":"engine"')).toBeLessThan(flat.indexOf('📁 D:/p'))
  await ui.unmount()
})

test('the 10 s timer refreshes the usage and the branch while the pane is not placed', async ($, on) => {
  const calls = engine(on, { ticks: 1, placed: false })
  await start($)
  await settle()
  // session.start の取得 1 回と、10 秒ごとの取得 1 回。10 秒ごとの更新がなければ、1 回のまま。
  expect(calls.usage).toBe(2)
  const ui = await $.ui.mount(STATUS)
  expect(await draw(ui)).toContain('🌿 feat-x')
  await ui.unmount()
})

test('a throwing usage leaves the directory and the branch', async ($, on) => {
  engine(on, { ticks: 1, usage: 'throw' })
  await start($)
  await settle()
  const ui = await $.ui.mount(STATUS)
  const t = await draw(ui)
  expect(t).toContain('📁 D:/p')
  expect(t).toContain('🌿 feat-x')
  expect(t.join(' ')).not.toContain('%')
  await ui.unmount()
})

test('without a repository the directory stays and the branch is gone', async ($, on) => {
  engine(on, { ticks: 1, status: null })
  await start($)
  await settle()
  const ui = await $.ui.mount(STATUS)
  const t = await draw(ui)
  expect(t).toContain('📁 D:/p')
  expect(t.join(' ')).not.toContain('🌿')
  await ui.unmount()
})
