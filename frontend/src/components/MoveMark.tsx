import { Check, CircleAlert, CircleX, Minus, Zap } from 'lucide-react'
import type { EgGrade } from '@/api'
import { cn } from '@/lib/utils'

export type Mark = 'only' | 'fastest' | 'good' | 'slip' | 'loses' | 'lost'

/** One symbol per endgame move: how good it was, judged exactly by the tablebase. */
export function markOf(g: EgGrade): Mark {
  if (g.kept) {
    if (g.before === 'loss') return 'lost'
    if (g.only_move) return 'only'
    if (g.before === 'draw' || g.san === g.best_san) return g.before === 'draw' ? 'good' : 'fastest'
    return 'good'
  }
  return g.after === 'draw' ? 'slip' : 'loses'
}

const STYLE: Record<Mark, { icon: typeof Zap; cls: string; text: string }> = {
  only: { icon: Zap, cls: 'text-judge-only', text: 'The only move that works' },
  fastest: { icon: Zap, cls: 'text-judge-best', text: 'Fastest win' },
  good: { icon: Check, cls: 'text-judge-best', text: 'Good' },
  slip: { icon: CircleAlert, cls: 'text-judge-mistake', text: 'Lets the win slip to a draw' },
  loses: { icon: CircleX, cls: 'text-judge-blunder', text: 'Loses' },
  lost: { icon: Minus, cls: 'text-muted-foreground', text: 'Already lost' },
}

export function MoveMark({ grade, className }: { grade: EgGrade; className?: string }) {
  const m = markOf(grade)
  const s = STYLE[m]
  const title = m === 'good' && grade.before === 'win' && grade.best_san ? `Good, but ${grade.best_san} wins faster` : s.text
  return <s.icon className={cn('inline size-3.5 shrink-0', s.cls, className)} aria-label={title}><title>{title}</title></s.icon>
}

/** The symbols, explained in one line. */
export function MarkLegend() {
  const item = (m: Mark, label: string) => {
    const s = STYLE[m]
    return <span className="inline-flex items-center gap-1"><s.icon className={cn('size-3', s.cls)} />{label}</span>
  }
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {item('fastest', 'fastest')}{item('only', 'only move')}{item('good', 'good')}{item('slip', 'throws the win')}{item('loses', 'loses')}
    </div>
  )
}
