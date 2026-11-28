import type { MoveExplanation } from '@/api'
import { playLine } from '@/chess'
import { FlaskConical } from 'lucide-react'
import { JUDGEMENT } from '@/judgement'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface Preview {
  title: string
  base: string // FEN the line starts from
  ucis: string[]
  idx: number // -1 = base position, else index of the last shown move in the line
  compare?: { played: string; best: string } // arrows drawn on the base position
}

interface Props {
  m: MoveExplanation | null
  you: 'white' | 'black' | null
  preview: Preview | null
  onPreview: (p: Preview | null) => void
  /** Offer "try a different move here" (opens the position before this move in Explore). */
  onTryInstead?: () => void
  emptyText?: string
}

function Line({ title, base, ucis, preview, onPreview }: {
  title: string; base: string; ucis: string[]; preview: Preview | null; onPreview: Props['onPreview']
}) {
  const steps = playLine(base, ucis)
  if (!steps.length) return null
  const active = preview?.base === base && preview.title === title
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      <div className="flex flex-wrap gap-1">
        {steps.map((s, i) => (
          <button key={i} onClick={() => onPreview({ title, base, ucis, idx: i })}
            className={cn('rounded-md border px-1.5 py-0.5 font-mono text-xs transition-colors hover:bg-accent',
              active && preview!.idx === i && 'border-primary bg-primary/20')}>
            {s.label && <span className="mr-0.5 text-muted-foreground">{s.label}</span>}{s.san}
          </button>
        ))}
      </div>
    </div>
  )
}

function WinBar({ v }: { v: number }) {
  return (
    <span className="relative inline-flex h-5 w-20 items-center justify-center overflow-hidden rounded bg-muted"
      title={`${v.toFixed(0)}% winning chances`}>
      <span className="absolute inset-y-0 left-0 bg-chart-2/50" style={{ width: `${v}%` }} />
      <span className="relative font-mono text-xs font-semibold">{v.toFixed(0)}%</span>
    </span>
  )
}

/** Why the eval changed on the selected move. Every sentence comes from engine lines + code-checked facts. */
export function Explanation({ m, you, preview, onPreview, onTryInstead, emptyText }: Props) {
  if (!m) {
    return <p className="p-4 text-sm text-muted-foreground">{emptyText ?? 'Step to a move (→) to see why it was good or bad.'}</p>
  }
  const j = JUDGEMENT[m.judgement]
  const mine = you === null || m.color === you
  const isError = ['inaccuracy', 'mistake', 'blunder'].includes(m.judgement)
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-2">
        <Badge style={{ background: m.found_only_move ? 'var(--judge-only)' : j.color }} className="text-background">
          {m.found_only_move ? 'Only move!' : j.label}
        </Badge>
        <span className="font-mono text-lg font-semibold">{m.label}{m.san}</span>
        {you && <span className="text-xs text-muted-foreground">{mine ? 'your move' : "opponent's move"}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm"
        title="Winning chances of the player who moved: before (with best play) → after this move">
        <WinBar v={m.win_before} /> <span className="text-muted-foreground">→</span> <WinBar v={m.win_after} />
        <span className="text-xs text-muted-foreground">eval {m.eval_before} → {m.eval_after}</span>
      </div>

      <ul className="space-y-2 text-sm leading-relaxed">
        {m.reasons.map((r, i) => (
          <li key={i} className="flex gap-2"><span className="text-primary">•</span><span>{r}</span></li>
        ))}
      </ul>

      {m.best && m.best !== m.san && (
        <Button variant="outline" size="sm" className="h-auto w-full justify-start py-1.5 whitespace-normal"
          onClick={() => onPreview({ title: 'Before the move', base: m.fen_before, ucis: [], idx: -1,
            compare: { played: m.uci, best: m.best_pv[0] } })}>
          Show the position before — <span className="text-judge-blunder">{m.san}</span> vs best{' '}
          <span className="text-judge-best">{m.best}</span>
        </Button>
      )}

      {(isError || m.only_move) && (
        <Line title={`Best was ${m.best} — the engine's line`} base={m.fen_before} ucis={m.best_pv}
          preview={preview} onPreview={onPreview} />
      )}
      <Line title={isError ? `What happens after ${m.san}` : `Likely continuation after ${m.san}`}
        base={m.fen_after} ucis={m.refutation_pv} preview={preview} onPreview={onPreview} />
      {m.alternatives.length > 0 && (
        <p className="text-xs text-muted-foreground">Also good here: {m.alternatives.join(', ')}</p>
      )}
      {onTryInstead && (
        <Button variant="secondary" size="sm" onClick={onTryInstead}>
          <FlaskConical /> Try a different move here
        </Button>
      )}
    </div>
  )
}
