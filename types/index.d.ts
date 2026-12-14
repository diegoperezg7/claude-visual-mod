// One chart call kept for the history pane: when it was shown and what was drawn.
export type Shown = { at: string; input: { title?: string; lang?: 'es' | 'en'; blocks: unknown[] } }

declare module 'claude-code' {
  interface PluginState {
    visual: { history: Shaped<Shown[]> }
  }
}
