export { cn } from "cn"

/** Update the page's query string in place (no navigation, no re-render), so links always match the screen. */
export function replaceQuery(params: Record<string, string>) {
  const q = new URLSearchParams(params).toString()
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${q ? `?${q}` : ''}`)
}
