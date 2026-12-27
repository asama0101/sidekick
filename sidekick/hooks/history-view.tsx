// 「履歴」タブの表示。受け取った値を描くだけで、`$` も atom も触らない。
import { preview } from './lib'
import { bracket, COLORS } from './theme'

type Ui = { Box: any; Text: any; Button: any }

export type HistoryArgs = {
  // 送ったプロンプト（送信順）。
  sent: readonly string[]
  onAddQuick(text: string): void
}

export function renderHistoryTab(ui: Ui, a: HistoryArgs) {
  const { Box, Text, Button } = ui

  return (
    <Box flexDirection="column" gap={1}>
      {a.sent.length === 0 && <Text dimColor>なし</Text>}
      {a.sent
        .map((text, i) => ({ text, n: i + 1 }))
        .reverse()
        .map(({ text, n }) => (
          <Box flexDirection="column">
            <Text>{`${n}. ${preview(text)}`}</Text>
            <Button key={`history-add-${n}`} plain label="＋ 定型文に追加" onPress={() => a.onAddQuick(text)}>
              <Text color={COLORS.button}>{bracket('＋ 定型文に追加')}</Text>
            </Button>
          </Box>
        ))}
    </Box>
  )
}
