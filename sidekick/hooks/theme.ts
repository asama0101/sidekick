// パネルの色と、ボタンの見た目の規則。
export const COLORS = {
  // 見出し・開いているタブの帯・強調する枠線。
  head: '#f4c95d',
  // 実行するボタン。
  button: '#4fd1b8',
  // 消す・止めるボタン。
  danger: '#ff8a80',
  // 押せないもの・補足。
  muted: '#8d9d99',
  // 通常の枠線。
  frame: '#4a6b64',
  // 黄色の帯の上の文字。
  ink: '#12201d',
} as const

// ボタンの見た目。`[▶ 送信]` のように、角かっこで囲む。
export function bracket(label: string): string {
  return `[${label}]`
}
