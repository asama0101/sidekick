const CSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
const OSC = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g

// ゼロ幅文字と双方向制御文字（U+200B〜200F、202A〜202E、2066〜2069）と、BOM・行/段落区切り・ソフトハイフン・ALM（FEFF、2028〜2029、00AD、061C）。見た目を偽装できるので除く。
const RANGES: readonly (readonly [number, number])[] = [
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
  [0x2028, 0x2029],
  [0x00ad, 0x00ad],
  [0x061c, 0x061c],
]
const INVISIBLE = new RegExp(`[${RANGES.map(([a, b]) => `${String.fromCharCode(a)}-${String.fromCharCode(b)}`).join('')}]`, 'g')

export function stripControl(text: string): string {
  return text.replace(OSC, '').replace(CSI, '').replace(CONTROL, '').replace(INVISIBLE, '')
}

const PREVIEW_CHARS = 60

// 一覧に出す 1 行。制御コードを除き、空白を 1 つにまとめ、60 字で切る。
export function preview(text: string): string {
  const flat = stripControl(text).replace(/\s+/g, ' ').trim()

  return flat.length <= PREVIEW_CHARS ? flat : `${flat.slice(0, PREVIEW_CHARS)}…`
}

// 定型文の初期値（なし）。保存した値が読めないときも、これに戻す。
export const DEFAULT_QUICK: readonly string[] = []

// ストアから読んだ値が、空でない文字列の配列のときだけ返す。外から来る値なので検証する。
export function parseQuick(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || !raw.every(item => typeof item === 'string' && item !== '')) {
    return null
  }

  return [...raw]
}

// 送ったプロンプトの履歴に残す数。超えたら古いほうから捨てる（増え続けて、描画が重くならないように）。
const HISTORY_KEEP = 200

export function addHistory(list: readonly string[], text: string): string[] {
  return [...list, text].slice(-HISTORY_KEEP)
}

// 「今はしない」の目印を残す数。古い状態の目印は二度と一致しないので、新しいほうだけ残す。
const SKIP_KEEP = 20

// ストアから読んだ値が、文字列の配列のときだけ、新しいほう SKIP_KEEP 件を返す。外から来る値なので検証する。
export function parseSkips(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return []
  }

  return raw.filter((item): item is string => typeof item === 'string' && item !== '').slice(-SKIP_KEEP)
}

// 目印を足す（同じものは足さない）。SKIP_KEEP 件を超えたら古いほうから捨てる。
export function addSkip(list: readonly string[], key: string): string[] {
  return list.includes(key) ? [...list] : [...list, key].slice(-SKIP_KEEP)
}

export function addQuick(list: readonly string[], text: string): string[] {
  const clean = stripControl(text).trim()

  return clean === '' || list.includes(clean) ? [...list] : [...list, clean]
}

export function removeQuick(list: readonly string[], index: number): string[] {
  return list.filter((_, i) => i !== index)
}

// index の文を、delta（-1 で上、1 で下）だけ動かす。範囲の外へは動かさない。
export function moveQuick(list: readonly string[], index: number, delta: number): string[] {
  const to = index + delta
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) {
    return [...list]
  }
  const next = [...list]
  next[index] = list[to] as string
  next[to] = list[index] as string

  return next
}

// ---- 定型文の /コマンド ----

// `/` で始まる文を、コマンド名と引数に分ける。`/` の直後が空白のとき、先頭が `/` でないときは null。
export function parseSlash(text: string): { command: string; args: string } | null {
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text)
  if (match === null) {
    return null
  }

  return { command: match[1] as string, args: (match[2] ?? '').trim() }
}

const CLEAR_WINDOW_MS = 3000

// `/clear` の 2 度押し。同じ key を、1 回目から 3 秒以内にもう一度押すと 'run'。ほかの key・3 秒超・reset のあとは、'armed'（1 回目）。
export function createClearGuard(now: () => number): { press(key: string): 'armed' | 'run'; reset(): void } {
  let armed: { key: string; at: number } | null = null

  return {
    press(key) {
      const at = now()
      if (armed !== null && armed.key === key && at - armed.at <= CLEAR_WINDOW_MS) {
        armed = null

        return 'run'
      }
      armed = { key, at }

      return 'armed'
    },
    reset() {
      armed = null
    },
  }
}

// ---- 定型文の分け方 ----

const isCommand = (text: string) => text.startsWith('/')

// 定型文を、`/` で始まるもの（コマンドの行）と、それ以外（定型文の一覧）に分ける。順は保つ。
export function splitPhrases(list: readonly string[]): { commands: string[]; texts: string[] } {
  return { commands: list.filter(isCommand), texts: list.filter(t => !isCommand(t)) }
}

// 同じ種類（コマンドどうし、文どうし）のなかで、いちばん近い隣と入れ替える。端や、ない文は、そのまま。
export function moveQuickInGroup(list: readonly string[], text: string, delta: number): string[] {
  const from = list.indexOf(text)
  if (from < 0 || (delta !== 1 && delta !== -1)) {
    return [...list]
  }
  let to = from + delta
  while (to >= 0 && to < list.length && isCommand(list[to] as string) !== isCommand(text)) {
    to += delta
  }
  if (to < 0 || to >= list.length) {
    return [...list]
  }
  const next = [...list]
  next[from] = list[to] as string
  next[to] = text

  return next
}
