// 「提案」の表示。黄色の枠で囲む。受け取った値を描くだけで、`$` も atom も触らない。
import { ICONS } from './band'
import { renderFrame } from './frame'
import { stripControl } from './lib'
import { bracket, COLORS } from './theme'

type Ui = { Box: any; Text: any; Button: any }

export type StepsArgs = {
  steps: { items: string[]; reason: string; recommended: number | null } | null
  onPick(i: number): void
  // 提案の下に足す行（/compact の提案）。items が空なら、足さない。
  compact?: { items: string[]; onPick(i: number): void }
}

export function renderSteps(ui: Ui, a: StepsArgs) {
  const { Box, Text, Button } = ui
  const st = a.steps
  const compact = a.compact?.items ?? []
  if (st === null && compact.length === 0) {
    return null
  }
  const clean = stripControl

  return renderFrame(
    { Box, Text },
    {
      title: `${ICONS.suggest} 提案`,
      accent: true,
      children: (
        <Box flexDirection="column">
          {st !== null && <Text color={COLORS.muted}>{clean(st.reason)}</Text>}
          {st?.recommended != null && st.items[st.recommended] !== undefined && (
            <Text bold color={COLORS.head}>{`おすすめは ${st.recommended + 1}`}</Text>
          )}
          {(st?.items ?? []).map((item, i) => {
            const best = st?.recommended === i
            const text = clean(item)

            return (
              <Button key={`band-step-${i}`} plain label={text} onPress={() => a.onPick(i)}>
                <Text bold={best} color={COLORS.button}>
                  {`[${i + 1}  ${text}`}
                  {best && <Text bold color={COLORS.head}>{' (推奨)'}</Text>}
                  {']'}
                </Text>
              </Button>
            )
          })}
          {compact.map((item, i) => {
            const text = clean(item)

            return (
              <Button key={`compact-step-${i}`} plain label={text} onPress={() => a.compact?.onPick(i)}>
                <Text color={COLORS.button}>{bracket(`${(st?.items.length ?? 0) + i + 1}  ${text}`)}</Text>
              </Button>
            )
          })}
        </Box>
      ),
    },
  )
}
