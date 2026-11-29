// 定型文まわりの表示（コマンドの行・定型文の一覧・プロンプトタブ）。受け取った値を描くだけで、`$` も atom も触らない。
import { OFF_COLOR } from './band'
import { stripControl } from './lib'
import { renderMore, shownCount } from './more'
import { renderFrame } from './frame'
import { bracket, COLORS } from './theme'

type Ui = { Box: any; Text: any; Button: any; Input: any }

export type CommandRowArgs = {
  // 定型文のうち `/` で始まるもの。
  commands: readonly string[]
  onSend(text: string): void
  // 位置ではなく文で指す。
  onRemove(text: string): void
}

// コマンドの行。枠で囲み、1 つずつ、押すと実行するボタンと、消す「×」を並べる。なければ、何も描かない。
export function renderCommandRow(ui: Pick<Ui, 'Box' | 'Text' | 'Button'>, a: CommandRowArgs) {
  const { Box, Text, Button } = ui
  if (a.commands.length === 0) {
    return null
  }

  return renderFrame(
    { Box, Text },
    {
      title: 'コマンド',
      children: (
        <Box gap={2} flexWrap="wrap">
          {a.commands.map((text, i) => (
            <Box key={`cmd-box-${i}`} gap={1}>
              <Button key={`cmd-${i}`} plain label={text} onPress={() => a.onSend(text)}>
                <Text color={COLORS.button}>{bracket(stripControl(text))}</Text>
              </Button>
              <Button key={`cmd-del-${i}`} plain label={`${text} を削除`} onPress={() => a.onRemove(text)}>
                <Text color={COLORS.danger}>{bracket('×')}</Text>
              </Button>
            </Box>
          ))}
        </Box>
      ),
    },
  )
}

export type PhraseListArgs = {
  // 定型文のうち `/` で始まらないもの。
  phrases: readonly string[]
  // 「もっと見る」を開いているか。
  open: boolean
  onSend(text: string): void
  onRemove(text: string): void
  onMove(text: string, delta: number): void
  onToggleMore(): void
}

// 「定型文」の枠。見出しと一覧。
export function renderPhraseList(ui: Pick<Ui, 'Box' | 'Text' | 'Button'>, a: PhraseListArgs) {
  const { Box, Text, Button } = ui
  const { phrases } = a

  return renderFrame(
    { Box, Text },
    {
      title: '定型文',
      children: (
        <Box flexDirection="column" gap={1}>
          {phrases.length === 0 && <Text color={COLORS.muted}>なし</Text>}
          {phrases.slice(0, shownCount(phrases.length, a.open)).map((text, i) => (
            <Box flexDirection="column">
              <Text>{stripControl(text)}</Text>
              <Box gap={2}>
                <Button key={`quick-${i}`} plain label="▶ 送信" onPress={() => a.onSend(text)}>
                  <Text color={COLORS.button}>{bracket('▶ 送信')}</Text>
                </Button>
                <Button key={`quick-del-${i}`} plain label="× 削除" onPress={() => a.onRemove(text)}>
                  <Text color={COLORS.danger}>{bracket('× 削除')}</Text>
                </Button>
                {/* 順は 送信・削除・上へ・下へ。先頭の「上へ」と末尾の「下へ」は、押せない暗い字で位置を保つ。 */}
                {i > 0 ? (
                  <Button key={`quick-up-${i}`} plain label="▲ 上へ" onPress={() => a.onMove(text, -1)}>
                    <Text color={COLORS.muted}>{bracket('▲ 上へ')}</Text>
                  </Button>
                ) : (
                  <Text color={OFF_COLOR}>{bracket('▲ 上へ')}</Text>
                )}
                {i < phrases.length - 1 ? (
                  <Button key={`quick-down-${i}`} plain label="▼ 下へ" onPress={() => a.onMove(text, 1)}>
                    <Text color={COLORS.muted}>{bracket('▼ 下へ')}</Text>
                  </Button>
                ) : (
                  <Text color={OFF_COLOR}>{bracket('▼ 下へ')}</Text>
                )}
              </Box>
            </Box>
          ))}
          {renderMore({ Text, Button }, { tab: 'quick', total: phrases.length, open: a.open, onToggle: a.onToggleMore })}
        </Box>
      ),
    },
  )
}

export type PromptTabArgs = {
  // 定型文の総数（コマンドを含む）。足すたびに入力欄を作り直すための印。
  total: number
  onAdd(text: string): void
  // 折りたたんだ「最近送った文」。body は、開いているときだけ描く一覧（描画済み）。
  recent: { count: number; open: boolean; onToggleOpen(): void; body: any }
}

// 「プロンプト」タブの中身。新しい定型文の入力欄と、最近送った文。
export function renderPromptTab(ui: Ui, a: PromptTabArgs) {
  const { Box, Text, Button, Input } = ui
  const recentLabel = `${a.recent.open ? '▾' : '▸'} 最近送った文（${a.recent.count}）`

  return (
    <Box flexDirection="column" gap={1}>
      {/* 文を足すと key が変わって作り直され、入力欄が空になる。足せなかったとき（空・重複）は、入力した文が残る。 */}
      <Input key={`quick-new-${a.total}`} placeholder="新しい定型文を入力して Enter（/ で始めると、コマンドの行に出る）" submitLabel="追加" onSubmit={(value: string) => a.onAdd(value)} />
      <Button key="recent-toggle" plain label={recentLabel} onPress={() => a.recent.onToggleOpen()}>
        <Text color={COLORS.button}>{bracket(recentLabel)}</Text>
      </Button>
      {a.recent.open && a.recent.body}
    </Box>
  )
}
