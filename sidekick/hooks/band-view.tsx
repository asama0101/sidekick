// 「提案」の表示。受け取った値を描くだけで、`$` も atom も触らない。
import { ICONS } from './band'
import { stripControl } from './lib'

type Ui = { Box: any; Text: any; Button: any }

export type StepsArgs = {
  steps: { items: string[]; reason: string; recommended: number | null } | null
  onPick(i: number): void
  // 端末の幅（列）。区切り線の長さに使う。
  columns?: number
}

// 区切り線の既定の長さ（columns が分からないとき）と色。
const RULE_WIDTH = 36
const LINE_COLOR = '#6b7080'

export function renderSteps(ui: Ui, a: StepsArgs) {
  const { Box, Text, Button } = ui
  const st = a.steps
  if (st === null) {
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
        <Text>{clean(st.reason)}</Text>
      </Box>
      {st.items.map((item, i) => {
        const text = clean(item)
        const best = st.recommended === i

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
    </Box>
  )
}
