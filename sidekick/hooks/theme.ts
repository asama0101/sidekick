// パネルの色と、ボタンの見た目の規則。
// 色はテーマの色名で指定する（明るいテーマでも暗いテーマでも読める）。固定の色は、背景と組にするタブの帯だけ。
export const COLORS = {
  // 見出し・開いているタブの帯・強調する枠線。
  head: 'warning',
  // 実行するボタン。
  button: 'suggestion',
  // 消す・止めるボタン。
  danger: 'error',
  // 押せないもの・補足。
  muted: 'inactive',
  // 通常の枠線。
  frame: 'promptBorder',
  // 開いているタブの帯（暗い青緑）。明るい黄色の帯は、まぶしいため使わない。
  tabBand: '#2f4d47',
  // 帯の上の字。帯の色は固定なので、字も固定にする。
  tabText: '#f4c95d',
} as const

// ボタンの見た目。`[▶ 送信]` のように、角かっこで囲む。
export function bracket(label: string): string {
  return `[${label}]`
}
