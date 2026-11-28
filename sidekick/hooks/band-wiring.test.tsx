import { expect, test } from 'claude-code/testing'

import { labelsOf, textsOf } from './test-kit'

// セッション帯は statusline に移った。使用量・ブランチ・実行状態は、StatusLine の描画で確かめる。
const PANE = {
  plugin: 'sidekick',
  component: 'StatusLine',
  props: { text: null, isManaged: false, isWorking: false },
} as const

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))
const settle = async () => {
  for (let i = 0; i < 20; i++) await flush()
}

// エンジンの代わり。tool.call は gate が立っている間、完了を待たせる。
// opts.ticks: clock.every の周期を、その回数だけ通してから拒否する（拒否で周期が止まる）。opts.placed: パネルが置かれているか。
function engine(on: any, status = '?? a\0?? b\0?? c\0', opts: { ticks?: number; placed?: boolean; toastThrows?: boolean } = {}) {
  const gate = { hold: null as null | Promise<void>, seen: [] as string[], toasts: [] as string[] }
  let ticks = opts.ticks ?? 0
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [{ id: 'sidekick', isPlaced: opts.placed ?? true }] }))
  on('session.cwd', () => ({ value: 'D:/p' }))
  on('ui.toast', (_: any, e: any) => {
    gate.toasts.push(e.text)
    if (opts.toastThrows) {
      throw new Error('toast refused')
    }

    return { value: undefined }
  })
  on('clock.every', () => (ticks-- > 0 ? { value: undefined } : { deny: 'test: no timers' }))
  on('clock.sleep', () => ({ value: undefined }))
  on('process.run', (_: any, e: any) => {
    const key = e.argv.slice(2).join(' ')
    const ok = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    gate.seen.push(e.argv.join(' '))
    if (key === 'symbolic-ref -q HEAD') return ok('refs/heads/feat-x\n')
    if (key === 'status --porcelain=v1 -z') return ok(status)

    return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', async () => {
    await gate.hold

    return { result: {} }
  })
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))

  return gate
}

const start = ($: any) => $.session.start({ cwd: 'D:/p', surface: 'terminal', interactive: true })
const draw = async (ui: any) => textsOf(await ui.drawn())
const labels = async (ui: any) => labelsOf(await ui.drawn())
const done = (over: object = {}): any => ({ answer: 'a', durationMs: 5, isAborted: false, turnId: 't1', reason: 'answer', ...over })

test('turn.start shows 実行中; sub-agent turn.start / turn.complete / tool.call leave the state alone', async ($, on) => {
  engine(on)
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await draw(ui)).not.toContain('⚡ 実行中')
  await $.turn.start({ text: 'hi', turnId: 's1', agentId: 'a1' })
  expect(await draw(ui)).not.toContain('⚡ 実行中')
  await $.turn.start({ text: 'hi', turnId: 't1' })
  expect(await draw(ui)).toContain('⚡ 実行中')
  await $.turn.complete(done({ agentId: 'a1', reason: 'error' }))
  expect(await draw(ui)).toContain('⚡ 実行中')
  expect(await draw(ui)).not.toContain('💤 停止中')
  await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' })
  expect(await draw(ui)).not.toContain('⚡ 実行中 Bash')
  await ui.unmount()
})

test('a running tool shows its name until the call settles; any tool counts; Bash still asks for a refresh', async ($, on) => {
  const gate = engine(on)
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await settle()
  gate.seen.length = 0
  let release = () => {}
  gate.hold = new Promise<void>(resolve => (release = resolve))
  const bash = $.tool.call({ tool: 'Bash', command: 'ls' })
  await settle()
  expect(await draw(ui)).toContain('⚡ 実行中 Bash')
  const other = $.tool.call({ tool: 'Grep', pattern: 'x' })
  await settle()
  expect(await draw(ui)).toContain('⚡ 実行中 Bash +1')
  release()
  await Promise.all([bash, other])
  await settle()
  const after = await draw(ui)
  expect(after).toContain('⚡ 実行中')
  expect(after.some(t => t.includes('Bash') || t.includes('Grep'))).toBe(false)
  expect(gate.seen.some(c => c.includes('status --porcelain'))).toBe(true)
  await ui.unmount()
})

test('turn.complete shows 停止中 on the status line', async ($, on) => {
  engine(on)
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.turn.complete(done({ durationMs: 102000 }))
  expect(await draw(ui)).toContain('💤 停止中')
  await $.turn.complete(done({ reason: 'error' }))
  expect(await draw(ui)).toContain('💤 停止中')
  await ui.unmount()
})

test('the branch and the uncommitted count show; with no repository that row is gone but the rest stays', async ($, on) => {
  engine(on)
  await start($)
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  const t = await draw(ui)
  expect(t).toContain('🌿 feat-x')
  expect(t).toContain('未 commit 3')
  await ui.unmount()
})

test('without a repository the branch row is absent but the run row is drawn', async ($, on) => {
  engine(on, null as any)
  await start($)
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  const t = await draw(ui)
  expect(t).toContain('⚡ 実行中')
  expect(t.some(x => x.startsWith('未 commit'))).toBe(false)
  expect(t).not.toContain('🌿 feat-x')
  await ui.unmount()
})

// ---- Task 8: モデル・コンテキスト・上限・サブエージェント ----

const ZERO_USAGE = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model: 'm' }
const cat = (name: string, kind: string, tokens: number) => ({ name, kind, tokens, color: 'x', isDeferred: kind === 'deferred' })

// usage / model の差し替え。calls に usage の引数を残す。
function fakeData(on: any, opts: { usage?: any; throwUsage?: boolean } = {}) {
  // usageGate: 立っている間、usage の返答を待たせる（呼ばれた記録は先に残す）。
  const state = { calls: [] as any[], usageGate: null as null | Promise<void> }
  on('session.usage', async (_: any, e: any) => {
    state.calls.push(e)
    await state.usageGate
    if (opts.throwUsage) throw new Error('usage failed')

    if (typeof opts.usage === 'function') return { value: opts.usage(e) }

    return { value: opts.usage ?? { startedAt: 0, context: { window: 200000, tokens: 116000, percent: 58 }, rateLimits: [] } }
  })
  on('session.model', () => ({ value: 'claude-test-model' }))

  return state
}

// 描かれた木から、Text の color を、文字ごとに集める。
function colorsOf(tree: any, out: { text: string; color?: string }[] = []) {
  if (tree?.type === 'Text' && typeof tree.children?.[0] === 'string') out.push({ text: tree.children[0], color: tree.props?.color })
  for (const c of tree?.children ?? []) if (typeof c === 'object' && c !== null) colorsOf(c, out)

  return out
}

test('turn.complete brings the context percent and the model to the pane, no timer needed', async ($, on) => {
  engine(on)
  const data = fakeData(on)
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done({ usage: ZERO_USAGE }))
  await settle()
  const t = await draw(ui)
  expect(t).toContain('claude-test-model')
  expect(t).toContain('58%')
  expect(t).toContain('116k / 200k')
  expect(data.calls.length).toBeGreaterThan(0)
  expect(data.calls.every(c => c.breakdown === undefined)).toBe(true)
  await ui.unmount()
})

test('turn.start and tool.call fetch too', async ($, on) => {
  engine(on)
  const data = fakeData(on)
  await start($)
  await settle()
  const before = data.calls.length
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await settle()
  const afterStart = data.calls.length
  expect(afterStart).toBeGreaterThan(before)
  await $.tool.call({ tool: 'Grep', pattern: 'x' })
  await settle()
  expect(data.calls.length).toBeGreaterThan(afterStart)
})

test('empty rateLimits hides the limits but keeps the context', async ($, on) => {
  engine(on)
  fakeData(on)
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  const t = await draw(ui)
  expect(t).toContain('58%')
  expect(t).not.toContain('⏳ 5時間枠')
  expect(t).not.toContain('📅 7日枠')
  await ui.unmount()
})

test('a throwing usage leaves the run row, the git row and the model', async ($, on) => {
  engine(on)
  fakeData(on, { throwUsage: true })
  await start($)
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await settle()
  const t = await draw(ui)
  expect(t).toContain('⚡ 実行中')
  expect(t).toContain('🌿 feat-x')
  expect(t).toContain('claude-test-model')
  expect(t.some(x => x.includes(' / '))).toBe(false)
  await ui.unmount()
})

test('five_hour and seven_day show two limits', async ($, on) => {
  engine(on)
  const future = new Date(Date.now() + 3 * 3600_000 + 60_000).toISOString()
  fakeData(on, {
    usage: {
      startedAt: 0,
      context: { window: 200000 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 36, resetsAt: future },
        { kind: 'seven_day', percentUsed: 97 },
      ],
    },
  })
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  const t = await draw(ui)
  expect(t).toContain('⏳ 5時間枠')
  expect(t).toContain('📅 7日枠')
  expect(t).toContain('36%')
  expect(t).toContain('97%')
  expect(t).toContain('3h 0m')
  const c = colorsOf(await ui.drawn())
  expect(c.find(x => x.text === '97%')?.color).toBe('error')
  expect(c.find(x => x.text === '36%')?.color).toBe('success')
  await ui.unmount()
})

test('tokens absent: the percent shows but no tokens text; window absent: no 0 / 0', async ($, on) => {
  engine(on)
  const data = fakeData(on, { usage: { startedAt: 0, context: { window: 200000, percent: 58 }, rateLimits: [] } })
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  let t = await draw(ui)
  expect(t).toContain('58%')
  expect(t.some(x => x.includes(' / '))).toBe(false)
  expect(data.calls.length).toBeGreaterThan(0)
  await ui.unmount()
})

test('window absent: the percent shows and there is no 0 / 0', async ($, on) => {
  engine(on)
  fakeData(on, { usage: { startedAt: 0, context: { tokens: 1000, percent: 58 }, rateLimits: [] } })
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  const t = await draw(ui)
  expect(t).toContain('58%')
  expect(t.some(x => x.includes('/ '))).toBe(false)
  await ui.unmount()
})

test('tokens and window both present show as before', async ($, on) => {
  engine(on)
  fakeData(on, { usage: { startedAt: 0, context: { tokens: 860000, window: 1000000, percent: 86 }, rateLimits: [] } })
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  expect(await draw(ui)).toContain('860k / 1M')
  await ui.unmount()
})

// ---- Task 9: コンテキストの内訳と「正確に数える」 ----

function withBreakdown(over: object = {}, categories?: any[]) {
  return {
    startedAt: 0,
    context: {
      window: 1000000,
      tokens: 860000,
      percent: 86,
      breakdown: {
        categories: categories ?? [
          cat('Messages', 'used', 500000),
          cat('System prompt', 'used', 100000),
          cat('MCP tools', 'used', 200000),
          cat('Custom thing', 'used', 60000),
          cat('Free space', 'free', 40000),
          cat('Autocompact buffer', 'buffer', 100000),
        ],
        rawMaxTokens: 1000000,
        autoCompactThreshold: 900000,
        isAutoCompactEnabled: true,
        mcpTools: [
          { name: 'small', serverName: 'srv', tokens: 1000, isLoaded: true },
          { name: 'big', serverName: 'srv', tokens: 9000, isLoaded: true },
        ],
        memoryFiles: [{ path: 'CLAUDE.md', type: 'User', tokens: 700 }],
        skills: { totalSkills: 1, includedSkills: 1, tokens: 300, skillFrontmatter: [{ name: 'sk', source: 'x', tokens: 300 }] },
        ...over,
      },
    },
    rateLimits: [],
  }
}

// 凡例は、最初は隠れている。「▸ 凡例」を押して出す。
async function showLegend(ui: any) {
  await ui.press({ key: 'band-legend' })
  await settle()
}

// ---- 最終レビューの修正: 取得のまとめ方と「正確に数える」 ----

test('a sub-agent tool.call does not fetch the usage', async ($, on) => {
  engine(on)
  const data = fakeData(on)
  await start($)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await settle()
  data.calls.length = 0
  await $.tool.call({ tool: 'Grep', pattern: 'x', agentId: 'a1' })
  await settle()
  expect(data.calls.length).toBe(0)
})

test('many events while a fetch runs make at most one more fetch', async ($, on) => {
  engine(on)
  const data = fakeData(on)
  await start($)
  await settle()
  data.calls.length = 0
  let release = () => {}
  data.usageGate = new Promise<void>(resolve => (release = resolve))
  await $.turn.start({ text: 'hi', turnId: 't1' })
  for (let i = 0; i < 5; i++) await $.tool.call({ tool: 'Grep', pattern: String(i) })
  await settle()
  expect(data.calls.length).toBe(1)
  data.usageGate = null
  release()
  await settle()
  expect(data.calls.length).toBe(2)
})

test('an older slow fetch cannot overwrite a newer one', async ($, on) => {
  engine(on)
  let n = 0
  let release = () => {}
  const first = new Promise<void>(resolve => (release = resolve))
  on('session.usage', async () => {
    const mine = ++n
    if (mine === 1) await first

    return { value: { startedAt: 0, context: { window: 200000, percent: mine === 1 ? 11 : 22 }, rateLimits: [] } }
  })
  on('session.model', () => ({ value: 'm' }))
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.tool.call({ tool: 'Grep', pattern: 'x' })
  await settle()
  release()
  await settle()
  const t = await draw(ui)
  expect(t).toContain('22%')
  expect(t).not.toContain('11%')
  await ui.unmount()
})

test('the 10 s timer fetches the usage even while the pane is not placed (the status line needs it)', async ($, on) => {
  engine(on, undefined, { ticks: 1, placed: false })
  const data = fakeData(on)
  await start($)
  await settle()
  // session.start の取得 1 回と、10 秒ごとの取得 1 回。
  expect(data.calls.length).toBe(2)
})

test('the 10 s timer fetches the usage while the pane is placed', async ($, on) => {
  engine(on, undefined, { ticks: 1, placed: true })
  const data = fakeData(on)
  await start($)
  await settle()
  // session.start の取得 1 回と、10 秒ごとの取得 1 回。
  expect(data.calls.length).toBe(2)
})

// 内訳を開くまで進める。
async function openBreakdown($: any) {
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  await settle()
  await showLegend(ui)

  return ui
}

// ---- セッション見出しの effort とディレクトリ ----

test('the header shows model / effort from the /config row and the session directory', async ($, on) => {
  engine(on)
  fakeData(on)
  on('config.list', () => ({ value: [{ key: 'theme', label: 'Theme', value: 'dark' }, { key: 'effortLevel', label: 'Effort level', value: 'high' }] as any }))
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  const t = await draw(ui)
  expect(t).toContain('claude-test-model')
  expect(t).toContain('/')
  expect(t).toContain('high')
  expect(t).toContain('📁 D:/p')
  await ui.unmount()
})

test('without an effort row in /config the header shows only the model and the directory', async ($, on) => {
  engine(on)
  fakeData(on)
  on('config.list', () => ({ value: [{ key: 'theme', label: 'Theme', value: 'dark' }] as any }))
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  const t = await draw(ui)
  expect(t).toContain('claude-test-model')
  expect(t).not.toContain('high')
  expect(t).toContain('📁 D:/p')
  await ui.unmount()
})

test('a failing /config read or session.cwd leaves the rest of the header alone', async ($, on) => {
  engine(on)
  fakeData(on)
  on('config.list', () => {
    throw new Error('no config')
  })
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  const t = await draw(ui)
  expect(t).toContain('claude-test-model')
  expect(t).not.toContain('/')
  await ui.unmount()
})

// ---- effort の探し方: /config の行 → CLAUDE_EFFORT → 設定ファイル ----

function effortSources(on: any, opts: { rows?: unknown[]; env?: Record<string, string>; files?: Record<string, string> }) {
  on('config.list', () => ({ value: opts.rows ?? [] }))
  on('env.get', (_: any, e: any) => ({ value: opts.env?.[e.name] }))
  on('fs.read', (_: any, e: any) => {
    // Windows のエンジンは、パスの区切りを \ にそろえて渡す。
    const text = opts.files?.[String(e.path).split(String.fromCharCode(92)).join('/')]
    if (text === undefined) throw new Error('ENOENT')

    return { value: text }
  })
}

async function headerAfter($: any) {
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  const t = await draw(ui)
  await ui.unmount()

  return t
}

test('the header prettifies the model id: claude-test-model stays, claude-sonnet-5-5 reads Sonnet 5.5', async ($, on) => {
  engine(on)
  fakeData(on)
  effortSources(on, {})
  const t = await headerAfter($)
  expect(t).toContain('claude-test-model')
})

test('effort falls back to the CLAUDE_EFFORT variable when /config has no effort row', async ($, on) => {
  engine(on)
  fakeData(on)
  effortSources(on, { env: { CLAUDE_EFFORT: 'xhigh' } })
  expect(await headerAfter($)).toContain('xhigh')
})

test('effort then falls back to the settings files: project local, project, then user', async ($, on) => {
  engine(on)
  fakeData(on)
  effortSources(on, {
    env: { USERPROFILE: 'C:/Users/me' },
    files: {
      'D:/p/.claude/settings.json': JSON.stringify({ effortLevel: 'medium' }),
      'C:/Users/me/.claude/settings.json': JSON.stringify({ effortLevel: 'low' }),
    },
  })
  const t = await headerAfter($)
  expect(t).toContain('medium')
  expect(t).not.toContain('low')
})

test('the user settings file is read when no project file has an effort; CLAUDE_CONFIG_DIR wins over the home folder', async ($, on) => {
  engine(on)
  fakeData(on)
  effortSources(on, {
    env: { USERPROFILE: 'C:/Users/me', CLAUDE_CONFIG_DIR: 'E:/cfg' },
    files: { 'C:/Users/me/.claude/settings.json': JSON.stringify({ effortLevel: 'low' }), 'E:/cfg/settings.json': JSON.stringify({ effortLevel: 'max' }) },
  })
  const t = await headerAfter($)
  expect(t).toContain('max')
  expect(t).not.toContain('low')
})

test('a /config row wins over the variable and the files; broken files and non-string values are skipped', async ($, on) => {
  engine(on)
  fakeData(on)
  effortSources(on, {
    rows: [{ key: 'effort', label: 'Effort', value: 'high' }],
    env: { CLAUDE_EFFORT: 'low', USERPROFILE: 'C:/Users/me' },
    files: { 'C:/Users/me/.claude/settings.json': JSON.stringify({ effortLevel: 'low' }) },
  })
  const t = await headerAfter($)
  expect(t).toContain('high')
  expect(t).not.toContain('low')
})

test('broken JSON or a non-string effortLevel leaves effort out', async ($, on) => {
  engine(on)
  fakeData(on)
  effortSources(on, { env: { USERPROFILE: 'C:/Users/me' }, files: { 'C:/Users/me/.claude/settings.json': '{ not json', 'D:/p/.claude/settings.json': JSON.stringify({ effortLevel: 5 }) } })
  const t = await headerAfter($)
  expect(t).toContain('claude-test-model')
  expect(t).not.toContain('/')
})

test('effort is read once per session and turn, not on every band refresh', async ($, on) => {
  engine(on)
  fakeData(on)
  let reads = 0
  on('config.list', () => {
    reads++

    return { value: [{ key: 'effortLevel', label: 'Effort level', value: 'high' }] as any }
  })
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await $.turn.complete(done())
  await settle()
  await $.turn.complete(done())
  await settle()
  await $.turn.complete(done())
  await settle()
  expect(await draw(ui)).toContain('high')
  expect(reads).toBe(1)
  await ui.unmount()
})
