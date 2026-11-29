import { useEffect, useRef } from 'react'
import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { BadgeOverlay, type BoardBadge } from '@/components/MoveBadge'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'

interface Props {
  fen: string
  orientation: 'white' | 'black'
  lastMove?: [Key, Key]
  shapes: DrawShape[]
  check: boolean
  /** Make the board playable: whose pieces can move, their legal targets, and what to do after a move. */
  movable?: { color: 'white' | 'black'; dests: Map<Key, Key[]>; onMove: (orig: Key, dest: Key) => void }
  /** Verdict badge on a piece (top-right of its square), like chess.com. */
  badge?: BoardBadge | null
  badgeTitle?: string
}

// Arrow colours: the Gruvbox accents (same in both themes so arrows read the same way).
const BRUSHES = {
  green: { key: 'g', color: '#98971a', opacity: 0.85, lineWidth: 10 },
  red: { key: 'r', color: '#cc241d', opacity: 0.85, lineWidth: 10 },
  blue: { key: 'b', color: '#458588', opacity: 0.85, lineWidth: 10 },
  yellow: { key: 'y', color: '#d79921', opacity: 0.85, lineWidth: 10 },
  orange: { key: 'o', color: '#d65d0e', opacity: 0.85, lineWidth: 10 },
  paleBlue: { key: 'pb', color: '#458588', opacity: 0.45, lineWidth: 15 },
  paleGrey: { key: 'pgr', color: '#928374', opacity: 0.45, lineWidth: 15 },
}

/** Lichess's chessground board. Read-only unless `movable` is given. Right-click drag draws your own arrows. */
export function Board({ fen, orientation, lastMove, shapes, check, movable, badge, badgeTitle }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const cg = useRef<Api | null>(null)

  useEffect(() => {
    if (!el.current) return
    cg.current = Chessground(el.current, {
      coordinates: true,
      animation: { enabled: true, duration: 180 },
      drawable: { enabled: true, visible: true, brushes: BRUSHES },
      movable: { free: false, color: undefined, showDests: true },
      premovable: { enabled: false },
    })
    // Chessground caches where the board is on screen and only refreshes it on resize/scroll. If the board
    // moves without resizing (sidebar toggled, layout settling), clicks land on the wrong square. Refresh the
    // cached position right before every click or drag (capture phase: before chessground handles it).
    const wrap = el.current
    const fresh = () => cg.current?.state.dom.bounds.clear()
    wrap.addEventListener('mousedown', fresh, true)
    wrap.addEventListener('touchstart', fresh, { capture: true, passive: true })
    return () => {
      wrap.removeEventListener('mousedown', fresh, true)
      wrap.removeEventListener('touchstart', fresh, true)
      cg.current?.destroy()
    }
  }, [])

  useEffect(() => {
    cg.current?.set({
      fen, orientation, lastMove, check,
      turnColor: fen.split(' ')[1] === 'b' ? 'black' : 'white',
      movable: movable
        ? { color: movable.color, dests: movable.dests, events: { after: (o, d) => movable.onMove(o, d) } }
        : { color: undefined, dests: new Map() },
    })
    cg.current?.setAutoShapes(shapes)
  }, [fen, orientation, lastMove, shapes, check, movable])

  return (
    <div className="relative aspect-square w-full">
      <div ref={el} className="size-full" />
      {badge && <BadgeOverlay badge={badge} orientation={orientation} title={badgeTitle} />}
    </div>
  )
}
