import { useSyncExternalStore } from 'react'

/** Board look: square colours, a soft brushed texture, and the piece set. Remembered in localStorage. */
export type BoardColors = 'wood' | 'aqua' | 'olive' | 'slate'
export interface BoardStyle { colors: BoardColors; texture: boolean; pieces: string; verdicts: boolean; figurine: boolean }

export const BOARD_COLORS: { id: BoardColors; name: string; light: string; dark: string }[] = [
  { id: 'wood', name: 'Wood', light: '#ebdbb2', dark: '#b5936a' },
  { id: 'aqua', name: 'Aqua', light: '#f2e5bc', dark: '#6f9a92' },
  { id: 'olive', name: 'Olive', light: '#ebdbb2', dark: '#8f9a5b' },
  { id: 'slate', name: 'Slate', light: '#e5ddcb', dark: '#7c8a99' },
]

const NAMES = ['K', 'Q', 'R', 'B', 'N', 'P'] as const
const ROLE: Record<(typeof NAMES)[number], string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' }

// Piece sets: drop 12 SVGs (wK.svg … bP.svg) into src/assets/pieces/<name>/ and the set shows up here.
const files = import.meta.glob('../assets/pieces/*/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const sets: Record<string, Record<string, string>> = {}
for (const [path, url] of Object.entries(files)) {
  const [, set, file] = path.match(/pieces\/([^/]+)\/(\w+)\.svg$/) ?? []
  if (set) (sets[set] ??= {})[file] = url
}
/** Only complete sets (all 12 pieces). 'classic' is the built-in Lichess set. */
export const PIECE_SETS = ['classic', ...Object.keys(sets).filter((s) =>
  ['w', 'b'].every((c) => NAMES.every((n) => sets[s][c + n])))]

export function pieceUrl(set: string, code: string): string | undefined {
  return sets[set]?.[code]
}

function pieceCss(set: string): string {
  if (set === 'classic' || !sets[set]) return ''
  return ['w', 'b'].flatMap((c) => NAMES.map((n) =>
    `html .cg-wrap cg-board piece.${ROLE[n]}.${c === 'w' ? 'white' : 'black'}{background-image:url("${sets[set][c + n]}")}`)).join('\n')
}

const KEY = 'board-style'
const listeners = new Set<() => void>()
let style: BoardStyle = { colors: 'wood', texture: true, pieces: 'classic', verdicts: true, figurine: true, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
if (!PIECE_SETS.includes(style.pieces)) style.pieces = 'classic'

const sheet = document.createElement('style')
document.head.appendChild(sheet)

function apply() {
  const root = document.documentElement
  root.dataset.board = style.colors
  root.toggleAttribute('data-board-texture', style.texture)
  sheet.textContent = pieceCss(style.pieces)
}
apply()

export function setBoardStyle(patch: Partial<BoardStyle>) {
  style = { ...style, ...patch }
  localStorage.setItem(KEY, JSON.stringify(style))
  apply()
  listeners.forEach((l) => l())
}

export function useBoardStyle(): BoardStyle {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => style)
}
