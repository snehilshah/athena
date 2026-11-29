// Tells Athena's backend what's on screen, so AI assistants (MCP `current_view`) and "Copy for AI" can see it.
import { useEffect } from 'react'
import { api, type ScreenCtx } from '@/api'

let latest: ScreenCtx | null = null

/** Report the current view (debounced; only when it changes). Pass null when there's nothing to show. */
export function useScreen(ctx: ScreenCtx | null) {
  const key = ctx ? JSON.stringify(ctx) : ''
  useEffect(() => {
    if (!key) return
    const c = JSON.parse(key) as ScreenCtx
    latest = c
    const t = setTimeout(() => api.setScreen(c).catch(() => {}), 400)
    return () => clearTimeout(t)
  }, [key])
}

/** The current view plus engine facts, as markdown for any AI chat. */
export async function briefForAI(): Promise<string> {
  if (!latest) throw new Error('Open a position first.')
  await api.setScreen(latest)
  return (await api.aiBrief()).markdown
}
