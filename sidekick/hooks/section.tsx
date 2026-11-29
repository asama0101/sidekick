// セクションの見出し線。受け取った値を描くだけで、`$` も atom も触らない。
type Ui = { Text: any }

const TAIL = '━━━━━━━━━━━━━━'

// 「━━ 見出し ━━━━」の、色つきの太い線。
export function renderHeading(ui: Ui, title: string) {
  const { Text } = ui

  return (
    <Text bold color="suggestion">
      {`━━ ${title} ${TAIL}`}
    </Text>
  )
}

// タブの行の、前後の線。タブのボタンを、この間に置く。
export function headingHead(ui: Ui) {
  const { Text } = ui

  return (
    <Text bold color="suggestion">
      {'━━ '}
    </Text>
  )
}

export function headingTail(ui: Ui) {
  const { Text } = ui

  return (
    <Text bold color="suggestion">
      {` ${TAIL}`}
    </Text>
  )
}
