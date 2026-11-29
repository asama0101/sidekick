// セクションを囲む枠。受け取った値を描くだけで、`$` も atom も触らない。
import { COLORS } from './theme'

type Ui = { Box: any; Text: any }

// 見出し（あれば）を 1 行目に、黄色の太字で置く。accent の枠は、枠線も黄色。
export function renderFrame(ui: Ui, a: { title?: string; accent?: boolean; children: any }) {
  const { Box, Text } = ui

  return (
    <Box flexDirection="column" paddingX={1} borderStyle="round" borderColor={a.accent === true ? COLORS.head : COLORS.frame}>
      {a.title !== undefined && (
        <Text bold color={COLORS.head}>
          {a.title}
        </Text>
      )}
      {a.children}
    </Box>
  )
}
