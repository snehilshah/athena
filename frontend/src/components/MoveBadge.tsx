import type { Key } from '@lichess-org/chessground/types'
import { Check, Eye, Loader2, Minus, Star, X, Zap } from 'lucide-react'
import type { ReactNode } from 'react'
import type { EgGrade, Judgement, MoveReview } from '@/api'
import { markOf } from '@/components/MoveMark'

/** The verdict on a move, shown as a small coloured badge on the moved piece (like chess.com). */
export type BadgeKind =
  | 'only' | 'fastest' | 'holds' | 'best' | 'good' | 'ok' | 'inaccuracy' | 'mistake' | 'blunder'
  | 'slip' | 'loses' | 'lost' | 'right' | 'wrong' | 'alt' | 'shown' | 'loading'

export interface BoardBadge { square: Key; kind: BadgeKind }

const G = (s: string) => <span className="font-mono text-[11px] leading-none font-bold tracking-tighter">{s}</span>

// Gruvbox colours: blue = only move, green = best/fastest, aqua = good, yellow/orange/red = errors.
export const BADGE: Record<BadgeKind, { bg: string; icon: ReactNode; title: string }> = {
  only: { bg: '#458588', icon: <Zap className="size-3.5" />, title: 'The only move that works' },
  fastest: { bg: '#98971a', icon: <Zap className="size-3.5" />, title: 'Best: fastest win' },
  holds: { bg: '#98971a', icon: <Zap className="size-3.5" />, title: 'Best: keeps the draw' },
  best: { bg: '#98971a', icon: <Star className="size-3.5" />, title: 'Best move' },
  good: { bg: '#689d6a', icon: <Check className="size-3.5" />, title: 'Good' },
  ok: { bg: '#7c6f64', icon: <Check className="size-3.5" />, title: 'OK' },
  inaccuracy: { bg: '#d79921', icon: G('?!'), title: 'Inaccuracy' },
  mistake: { bg: '#d65d0e', icon: G('?'), title: 'Mistake' },
  blunder: { bg: '#cc241d', icon: G('??'), title: 'Blunder' },
  slip: { bg: '#d65d0e', icon: G('?'), title: 'Throws the win away' },
  loses: { bg: '#cc241d', icon: <X className="size-3.5" />, title: 'Loses' },
  lost: { bg: '#7c6f64', icon: <Minus className="size-3.5" />, title: 'Already lost' },
  right: { bg: '#98971a', icon: <Check className="size-3.5" />, title: 'Correct' },
  wrong: { bg: '#cc241d', icon: <X className="size-3.5" />, title: 'Not the move' },
  alt: { bg: '#d79921', icon: G('!?'), title: 'Good, but there is better' },
  shown: { bg: '#458588', icon: <Eye className="size-3.5" />, title: 'Solution' },
  loading: { bg: '#665c54', icon: <Loader2 className="size-3.5 animate-spin" />, title: 'Checking the move…' },
}

/** The badge for an endgame move (tablebase verdict). */
export function egBadge(g: EgGrade): BadgeKind {
  return markOf(g)
}

/** The badge for a judged move (engine verdict). */
export function judgeBadge(j: Judgement, foundOnly = false): BadgeKind {
  return foundOnly ? 'only' : j
}

export function reviewBadge(m: Pick<MoveReview, 'judgement' | 'found_only_move'>): BadgeKind {
  return judgeBadge(m.judgement, m.found_only_move)
}

/** Badge drawn over the board, at the top-right corner of `square`. */
export function BadgeOverlay({ badge, orientation, title }: { badge: BoardBadge; orientation: 'white' | 'black'; title?: string }) {
  const f = badge.square.charCodeAt(0) - 97
  const r = Number(badge.square[1]) - 1
  const col = orientation === 'white' ? f : 7 - f
  const row = orientation === 'white' ? 7 - r : r
  const s = BADGE[badge.kind]
  return (
    <div key={`${badge.square}-${badge.kind}`} title={title ?? s.title}
      className="move-badge absolute z-10 flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-white shadow-md ring-2 ring-black/25"
      style={{ left: `calc(${(col + 1) * 12.5}% - 5px)`, top: `calc(${row * 12.5}% + 5px)`, background: s.bg }}>
      {s.icon}
    </div>
  )
}
