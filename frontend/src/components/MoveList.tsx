import { useEffect, useRef } from 'react'
import type { GameMove, MoveReview } from '@/api'
import { moveColor, moveSymbol } from '@/judgement'
import { cn } from '@/lib/utils'

interface Props {
  moves: GameMove[]
  review: MoveReview[] | null
  ply: number
  onSelect: (ply: number) => void
}

export function MoveList({ moves, review, ply, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [ply])

  const rows: { num: number; w?: GameMove; b?: GameMove }[] = []
  for (const m of moves) {
    const num = Math.ceil(m.ply / 2)
    if (m.ply % 2 === 1) rows.push({ num, w: m })
    else if (rows.length && rows[rows.length - 1].num === num) rows[rows.length - 1].b = m
    else rows.push({ num, b: m })
  }

  const cell = (m?: GameMove) => {
    if (!m) return <span />
    const r = review?.[m.ply - 1]
    return (
      <button data-current={m.ply === ply} onClick={() => onSelect(m.ply)} title={r?.headline}
        style={r ? { color: moveColor(r) } : undefined}
        className={cn('rounded px-1.5 py-0.5 text-left font-mono text-sm hover:bg-accent',
          m.ply === ply && 'bg-primary/20 ring-1 ring-primary/50')}>
        {m.san}<span className="ml-0.5 font-bold">{r ? moveSymbol(r) : ''}</span>
      </button>
    )
  }

  return (
    <div ref={box} className="grid grid-cols-[2.5rem_1fr_1fr] gap-x-1 gap-y-0.5 p-2">
      {rows.map((r) => (
        <div key={r.num} className="contents">
          <span className="py-0.5 text-right font-mono text-xs leading-6 text-muted-foreground">{r.num}.</span>
          {cell(r.w)}
          {cell(r.b)}
        </div>
      ))}
    </div>
  )
}
