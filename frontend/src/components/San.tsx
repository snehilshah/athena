import { Fragment } from 'react'
import { useBoardStyle } from '@/lib/boardStyle'
import B from '@/assets/figurines/B.svg'
import K from '@/assets/figurines/K.svg'
import N from '@/assets/figurines/N.svg'
import Q from '@/assets/figurines/Q.svg'
import R from '@/assets/figurines/R.svg'
import bB from '@/assets/figurines/bB.svg'
import bK from '@/assets/figurines/bK.svg'
import bN from '@/assets/figurines/bN.svg'
import bQ from '@/assets/figurines/bQ.svg'
import bR from '@/assets/figurines/bR.svg'

/*
 * Figurine notation: "Bf3" is shown as [bishop icon]f3. Only capital K Q R B N are pieces in a move
 * (files are lowercase), so they can be swapped safely. Turned off in Board settings → plain letters.
 */
// the same piece drawings as the board (cburnett), so a move's icon looks like the piece you see
const ICON = { K, Q, R, B, N } as const
const BLACK = { K: bK, Q: bQ, R: bR, B: bB, N: bN } as const

export type Side = 'white' | 'black'
/** Who made a move, from the FEN after it (the side to move there is the other one). */
export const moverAfter = (fenAfter: string): Side => (fenAfter.split(' ')[1] === 'w' ? 'black' : 'white')
/** Who is to move in a FEN. */
export const toMove = (fen: string): Side => (fen.split(' ')[1] === 'b' ? 'black' : 'white')
export const otherSide = (s: Side): Side => (s === 'white' ? 'black' : 'white')
const NAME = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' } as const
type P = keyof typeof ICON

/** One move in SAN, with piece icons in the colour of the side that plays it. */
export function Fig({ san, side = 'white' }: { san: string; side?: Side }) {
  const { figurine } = useBoardStyle()
  if (!figurine) return <>{san}</>
  return (
    <span className="whitespace-nowrap">
      {san.split(/([KQRBN])/).map((part, i) => {
        if (!(part in ICON)) return <Fragment key={i}>{part}</Fragment>
        return <img key={i} src={(side === 'black' ? BLACK : ICON)[part as P]} alt={NAME[part as P]} draggable={false}
          className="-mx-[0.12em] -my-[0.3em] inline-block size-[1.5em] -translate-y-[0.06em] align-middle" />
      })}
    </span>
  )
}

/** Several moves: "Ke2, Ra5+". */
export function FigList({ sans, side }: { sans: string[]; side?: Side }) {
  return <>{sans.map((s, i) => <Fragment key={i}>{i > 0 && ', '}<Fig san={s} side={side} /></Fragment>)}</>
}

// a move inside a sentence: Nf3, Bxe8, Qxf6+, Rd1#, e8=Q, and (to keep count in a line) pawn moves and castling
const MOVE = /\b([KQRBN][a-h1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|[a-h](?:x[a-h])?[1-8](?:=[QRBN])?[+#]?|O-O(?:-O)?[+#]?)(?![\w-])/g

/**
 * A sentence that may mention moves ("Instead, Bxe8 wins a rook: 25.Bxe8 h4"): the moves get piece icons.
 * Colours: inside a numbered line ("9...g6 10.Qe2 Qxh4") they alternate from the move number; a move on its
 * own is played by `side` (usually the side the sentence is about).
 */
export function FigText({ text, side = 'white' }: { text: string; side?: Side }) {
  const parts = text.split(MOVE)
  let inLine = false
  let cur: Side = side
  return <>{parts.map((p, i) => {
    if (i % 2 === 0) {
      const num = p.match(/\d+\.(\.\.)?\s*$/)
      if (num) { inLine = true; cur = num[1] ? 'black' : 'white' }
      else if (/[A-Za-z]{2,}/.test(p)) inLine = false
      return <Fragment key={i}>{p}</Fragment>
    }
    const who = inLine ? cur : side
    if (inLine) cur = otherSide(cur)
    return <Fig key={i} san={p} side={who} />
  })}</>
}
