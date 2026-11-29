export type Tab = 'quick' | 'git'

declare module 'claude-code' {
  interface PluginState {
    'sidekick': {
      history: Shaped<string[]>
      quick: Shaped<string[]>
      tab: Tab
      selected: number | null
      // 形は hooks/git.ts の Snapshot。契約は自己完結（import 不可）でなければならないので unknown とし、使う側で型を付ける。
      snapshot: unknown
      bandGit: { branch: string | null; dirtyCount: number | null } | null
      band: {
        run: { startedAt: number | null; tools: { id: number; name: string }[] }
        state: 'running' | 'stopped' | null
        reason: string
        steps: string[]
        recommended: number | null
        turnId: string | null
        lastTool: string | null
        lastTurn: { durationMs: number; tokens: number } | null
        agents: { id: string; label: string; startedAt: number }[]
        lastError: { tool: string; kind: 'error' | 'refusal' } | null
      }
      usageView: {
        model: string | null
        effort: string | null
        cwd: string | null
        context: { percent: number; tokens: number | null; window: number | null } | null
        rateLimits: { kind: string; percentUsed: number; resetsAt?: string }[]
      }
      recentOpen: boolean
      more: { quick: boolean; history: boolean; git: boolean }
      releaseSkip: string[]
      branchSel: string | null
    }
  }
}
