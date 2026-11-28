// statusline の表示（2 行）。受け取った値を描くだけで、`$` も atom も触らない。
import { BRANCH_COLOR, EFFORT_COLORS, formatDuration, formatTokens, ICONS, modelColor, prettyModel, usageColor } from './band'
import type { LimitRow } from './band'
import { stripControl } from './lib'

type Ui = { Box: any; Text: any }

export type StatusArgs = {
  cwd: string | null
  git: { branch: string | null; dirtyCount: number | null } | null
  model: string | null
  effort: string | null
  context: { percent: number; tokens: number | null; window: number | null } | null
  limits: LimitRow[]
  run: { state: 'running' | 'stopped' | null; tool: string | null; elapsedMs: number | null }
}

// コンテキストのバーの幅（桁）。端末の幅に合わせては伸ばさない（右が切れるのは許容）。
const BAR_WIDTH = 12

export function renderStatusLine(ui: Ui, a: StatusArgs) {
  const { Box, Text } = ui
  const clean = stripControl
  const levelColor = (percent: number) => {
    const level = usageColor(percent)

    return level === 'normal' ? 'success' : level
  }
  const pct = (percent: number) => <Text color={levelColor(percent)}>{`${percent}%`}</Text>
  const bar = (percent: number) => {
    const filled = Math.min(BAR_WIDTH, Math.max(0, Math.round((percent / 100) * BAR_WIDTH)))

    return (
      <Box>
        <Text color={levelColor(percent)}>{'▬'.repeat(filled)}</Text>
        <Text dimColor>{'▬'.repeat(BAR_WIDTH - filled)}</Text>
      </Box>
    )
  }
  const ctx = a.context

  return (
    <Box flexDirection="column">
      <Box gap={2}>
        {a.model !== null && (
          <Box gap={1}>
            <Text>{ICONS.model}</Text>
            <Text bold color={modelColor(a.model)}>
              {clean(prettyModel(a.model))}
            </Text>
            {a.effort !== null && <Text dimColor>/</Text>}
            {a.effort !== null && <Text bold={a.effort.toLowerCase() === 'max'} color={EFFORT_COLORS[a.effort.toLowerCase()] ?? undefined}>{clean(a.effort)}</Text>}
          </Box>
        )}
        {a.cwd !== null && <Text dimColor>{`${ICONS.dir} ${clean(a.cwd)}`}</Text>}
        {a.git !== null && <Text color={BRANCH_COLOR}>{`${ICONS.branch} ${a.git.branch === null ? '(detached)' : clean(a.git.branch)}`}</Text>}
        {a.git !== null && a.git.dirtyCount !== null && <Text>{`未 commit ${a.git.dirtyCount}`}</Text>}
      </Box>
      <Box gap={2}>
        {ctx !== null && (
          <Box gap={1}>
            <Text dimColor>{ICONS.context}</Text>
            {bar(ctx.percent)}
            {pct(ctx.percent)}
            {ctx.tokens !== null && ctx.window !== null && ctx.tokens > 0 && ctx.window > 0 && <Text dimColor>{`${formatTokens(ctx.tokens)} / ${formatTokens(ctx.window)}`}</Text>}
          </Box>
        )}
        {a.limits.map(l => (
          <Box key={`limit-${l.label}`} gap={1}>
            <Text dimColor>{`${l.label === '5時間枠' ? ICONS.fiveHour : ICONS.sevenDay} ${l.label}`}</Text>
            {pct(l.percent)}
            {l.remaining !== null && <Text dimColor>{l.remaining}</Text>}
          </Box>
        ))}
        {a.run.state === 'running' && (
          <Box gap={1}>
            <Text color="suggestion">{a.run.tool === null ? `${ICONS.running} 実行中` : clean(`${ICONS.running} 実行中 ${a.run.tool}`)}</Text>
            {a.run.elapsedMs !== null && <Text>{formatDuration(a.run.elapsedMs)}</Text>}
          </Box>
        )}
        {a.run.state === 'stopped' && <Text dimColor>{`${ICONS.stopped} 停止中`}</Text>}
      </Box>
    </Box>
  )
}
