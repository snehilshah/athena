import { useState } from 'react'
import type { MoveReview } from '@/api'
import { JUDGEMENT } from '@/judgement'
import { Fig } from '@/components/San'

interface Props {
  curve: number[] // White's winning chance after each ply (index 0 = start)
  moves: MoveReview[]
  ply: number
  perspective: 'white' | 'black'
  onSelect: (ply: number) => void
}

const W = 600
const H = 100

/** Your winning chances across the game. Click anywhere to jump to that move. */
export function WinGraph({ curve, moves, ply, perspective, onSelect }: Props) {
  const [hover, setHover] = useState<number | null>(null)
  const n = Math.max(1, curve.length - 1)
  const val = (i: number) => (perspective === 'white' ? curve[i] : 100 - curve[i])
  const x = (i: number) => (i / n) * W
  const y = (v: number) => H - (v / 100) * H
  const pts = curve.map((_, i) => `${x(i).toFixed(1)},${y(val(i)).toFixed(1)}`).join(' ')
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n)))
  }
  const hm = hover && hover > 0 ? moves[hover - 1] : null

  return (
    <div className="relative h-full overflow-hidden rounded-md" title="Your winning chances">
      {hm && (
        <span className="pointer-events-none absolute top-1 right-2 rounded bg-background/80 px-1 font-mono text-xs">
          {hm.label}<Fig san={hm.san} side={hm.color} /> · {val(hover!).toFixed(0)}%
        </span>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full cursor-pointer"
        onMouseMove={(e) => setHover(pick(e))} onMouseLeave={() => setHover(null)} onClick={(e) => onSelect(pick(e))}>
        <rect width={W} height={H} className="fill-muted" />
        <polygon points={`0,${H} ${pts} ${W},${H}`} className="fill-chart-2/35" />
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="stroke-border" strokeDasharray="4 4" />
        <polyline points={pts} fill="none" className="stroke-chart-2" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        {moves.map((m) => {
          if (m.color !== perspective || !['inaccuracy', 'mistake', 'blunder'].includes(m.judgement)) return null
          return <circle key={m.ply} cx={x(m.ply)} cy={y(val(m.ply))} r={m.judgement === 'inaccuracy' ? 2.5 : 4}
            fill={JUDGEMENT[m.judgement].color} />
        })}
        <line x1={x(ply)} x2={x(ply)} y1="0" y2={H} className="stroke-primary" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}
