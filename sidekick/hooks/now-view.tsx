// パネル上部の欄の表示。動いている間と、直近の停止がエラー・拒否のときだけ出る。受け取った値を描くだけで、`$` も atom も触らない。
import { formatDuration, ICONS } from './band'
import { stripControl } from './lib'

type Ui = { Box: any; Text: any; Button: any }

export type StopKind = 'error' | 'refusal'

export type NowArgs = {
  // 動いているとき。label は、動いているツールの名前（なければ null）。
  running: { label: string | null; elapsedMs: number | null } | null
  // 直近の停止がエラー・拒否のとき。tool は、そのとき動いていたツール。
  error: { tool: string; kind: StopKind } | null
  // 動いているサブエージェント。label は種類名、elapsedMs は経過時間。
  agents: { label: string; elapsedMs: number }[]
  // 渡したときだけ、「止める」ボタンを出す。
  onStop?(): void
  onInvestigate(prompt: string): void
}

const STOP_TEXT: Record<StopKind, string> = { error: 'エラーで停止', refusal: '拒否で停止' }
const KIND_WORD: Record<StopKind, string> = { error: 'エラー', refusal: '拒否' }

// 「原因を調べて」で Claude に送る文。
export function investigatePrompt(e: { tool: string; kind: StopKind }): string {
  return `直近の ${stripControl(e.tool)} の${KIND_WORD[e.kind]}の原因を調べて`
}

export function renderNow(ui: Ui, a: NowArgs) {
  const { Box, Text, Button } = ui
  // 古い版の atom には lastError がなく、undefined で届くことがある。null と同じに扱う。
  if (a.running == null && a.error == null && a.agents.length === 0) {
    return null
  }
  const clean = stripControl

  return (
    <Box flexDirection="column" marginBottom={1}>
      {a.running != null && (
        <Box gap={2} flexWrap="wrap">
          <Text color="suggestion">{a.running.label === null ? `${ICONS.running} 実行中` : clean(`${ICONS.running} 実行中 ${a.running.label}`)}</Text>
          {a.running.elapsedMs !== null && <Text>{formatDuration(a.running.elapsedMs)}</Text>}
          {a.onStop !== undefined && (
            <Button key="now-stop" plain label="■ 止める" onPress={() => a.onStop?.()}>
              <Text color="error">■ 止める</Text>
            </Button>
          )}
        </Box>
      )}
      {a.agents.map((agent, i) => (
        <Box key={`agent-${i}`} gap={2} flexWrap="wrap">
          <Text color="suggestion">{clean(`${ICONS.running} サブエージェント ${agent.label}`)}</Text>
          <Text>{formatDuration(agent.elapsedMs)}</Text>
        </Box>
      ))}
      {a.error != null && (
        <Box gap={2} flexWrap="wrap">
          <Text color="warning">{clean(`⚠ ${a.error.tool} ${STOP_TEXT[a.error.kind]}`)}</Text>
          <Button key="now-investigate" plain label="▶ 原因を調べて" onPress={() => a.onInvestigate(investigatePrompt(a.error as { tool: string; kind: StopKind }))}>
            <Text color="suggestion">▶ 原因を調べて</Text>
          </Button>
        </Box>
      )}
    </Box>
  )
}
