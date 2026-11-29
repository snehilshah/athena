import { Fragment } from 'react'
import { useBoardStyle } from '@/lib/boardStyle'
import B from '@/assets/figurines/B.svg'
import K from '@/assets/figurines/K.svg'
import N from '@/assets/figurines/N.svg'
import Q from '@/assets/figurines/Q.svg'
import R from '@/assets/figurines/R.svg'

/*
 * Figurine notation: "Bf3" is shown as [bishop icon]f3. Only capital K Q R B N are pieces in a move
 * (files are lowercase), so they can be swapped safely. Turned off in Board settings → plain letters.
 */
// the same piece drawings as the board (cburnett), so a move's icon looks like the piece you see
const ICON = { K, Q, R, B, N } as const
const NAME = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' } as const
type P = keyof typeof ICON

/** One move in SAN, with piece icons. */
export function Fig({ san }: { san: string }) {
  const { figurine } = useBoardStyle()
  if (!figurine) return <>{san}</>
  return (
    <span className="whitespace-nowrap">
      {san.split(/([KQRBN])/).map((part, i) => {
        if (!(part in ICON)) return <Fragment key={i}>{part}</Fragment>
        return <img key={i} src={ICON[part as P]} alt={NAME[part as P]} draggable={false}
          className="-mx-[0.12em] -my-[0.3em] inline-block size-[1.5em] -translate-y-[0.06em] align-middle" />
      })}
    </span>
  )
}

/** Several moves: "Ke2, Ra5+". */
export function FigList({ sans }: { sans: string[] }) {
  return <>{sans.map((s, i) => <Fragment key={i}>{i > 0 && ', '}<Fig san={s} /></Fragment>)}</>
}

// a move inside a sentence: Nf3, Bxe8, Qxf6+, Rd1#, e8=Q
const MOVE = /\b([KQRBN][a-h1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|[a-h](?:x[a-h])?[1-8]=[QRBN][+#]?)/g

/** A sentence that may mention moves ("Instead, Bxe8 wins a rook"): the moves get piece icons. */
export function FigText({ text }: { text: string }) {
  const parts = text.split(MOVE)
  return <>{parts.map((p, i) => (i % 2 === 1 ? <Fig key={i} san={p} /> : <Fragment key={i}>{p}</Fragment>))}</>
}
