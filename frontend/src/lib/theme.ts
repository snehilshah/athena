import { useSyncExternalStore } from 'react'

/** Light / dark theme (cosmic-gleam-parchment / cosmic-gleam-new), shared app-wide and remembered in localStorage. */
const listeners = new Set<() => void>()
let dark = localStorage.getItem('theme') !== 'light'
document.documentElement.classList.toggle('dark', dark)

function set(v: boolean) {
  dark = v
  document.documentElement.classList.toggle('dark', v)
  localStorage.setItem('theme', v ? 'dark' : 'light')
  listeners.forEach((l) => l())
}

export function useTheme() {
  const value = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => dark)
  return { dark: value, toggle: () => set(!dark) }
}
