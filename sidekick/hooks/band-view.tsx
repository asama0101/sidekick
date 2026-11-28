// 「提案」の表示。受け取った値を描くだけで、`$` も atom も触らない。
import { ICONS } from './band'
import { stripControl } from './lib'

type Ui = { Box: any; Text: any; Button: any }

export type StepsArgs = {
  steps: { items: string[]; reason: string; recommended: number | null } | null
  onPick(i: number): void
  // 提案の下に足す行（/compact の提案）。items が空なら、足さない。
  compact?: { items: string[]; onPick(i: number): void }
  // 端末の幅（列）。区切り線の長さに使う。
  columns?: number
}

// 区切り線の既定の長さ（columns が分からないとき）と色。
const RULE_WIDTH = 36
const LINE_COLOR = '#6b7080'

export function renderSteps(ui: Ui, a: StepsArgs) {
  const { Box, Text, Button } = ui
  const st = a.steps
  const compact = a.compact?.items ?? []
  if (st === null && compact.length === 0) {
    return null
  }
  const clean = stripControl
  const width = Math.max(8, (a.columns ?? RULE_WIDTH + 2) - 2)

  return (
    <Box flexDirection="column">
      <Box marginY={1}>
        <Text color={LINE_COLOR}>{'═'.repeat(width)}</Text>
      </Box>
      <Box gap={2} flexWrap="wrap">
        <Text bold>{`${ICONS.suggest} 提案`}</Text>
        {st !== null && <Text>{clean(st.reason)}</Text>}
      </Box>
      {(st?.items ?? []).map((item, i) => {
        const best = st?.recommended === i
        const text = clean(item)

        return (
          <Button key={`band-step-${i}`} plain label={text} onPress={() => a.onPick(i)}>
            <Text dimColor>{`${i + 1}  `}</Text>
            <Text bold={best} color="suggestion">
              {text}
            </Text>
            {best && (
              <Text bold color="success">
                {' (推奨)'}
              </Text>
            )}
          </Button>
        )
      })}
      {compact.map((item, i) => {
        const text = clean(item)

        return (
          <Button key={`compact-step-${i}`} plain label={text} onPress={() => a.compact?.onPick(i)}>
            <Text dimColor>{`${(st?.items.length ?? 0) + i + 1}  `}</Text>
            <Text color="suggestion">{text}</Text>
          </Button>
        )
      })}
    </Box>
  )
}
