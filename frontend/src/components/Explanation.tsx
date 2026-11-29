import type { MoveExplanation } from '@/api'
import { LineChips as Line, type Preview } from '@/components/LineChips'
import { FlaskConical } from 'lucide-react'
import { JUDGEMENT } from '@/judgement'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Fig, FigList, FigText } from '@/components/San'

export type { Preview } from '@/components/LineChips'

interface Props {
  m: MoveExplanation | null
  you: 'white' | 'black' | null
  preview: Preview | null
  onPreview: (p: Preview | null) => void
  /** Offer "try a different move here" (opens the position before this move in Explore). */
  onTryInstead?: () => void
  emptyText?: string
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
        <span className="font-mono text-lg font-semibold">{m.label}<Fig san={m.san} /></span>
        {you && <span className="text-xs text-muted-foreground">{mine ? 'your move' : "opponent's move"}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm"
        title="Winning chances of the player who moved: before (with best play) → after this move">
        <WinBar v={m.win_before} /> <span className="text-muted-foreground">→</span> <WinBar v={m.win_after} />
        <span className="text-xs text-muted-foreground">eval {m.eval_before} → {m.eval_after}</span>
      </div>

      <ul className="space-y-2 text-sm leading-relaxed">
        {m.reasons.map((r, i) => (
          <li key={i} className="flex gap-2"><span className="text-primary">•</span><span><FigText text={r} /></span></li>
        ))}
      </ul>

      {m.best && m.best !== m.san && (
        <Button variant="outline" size="sm" className="h-auto w-full justify-start py-1.5 whitespace-normal"
          onClick={() => onPreview({ title: 'Before the move', base: m.fen_before, ucis: [], idx: -1,
            compare: { played: m.uci, best: m.best_pv[0] } })}>
          Show the position before — <span className="text-judge-blunder"><Fig san={m.san} /></span> vs best{' '}
          <span className="text-judge-best"><Fig san={m.best} /></span>
        </Button>
      )}

      {(isError || m.only_move) && (
        <Line title={`Best was ${m.best} — the engine's line`} base={m.fen_before} ucis={m.best_pv}
          preview={preview} onPreview={onPreview} />
      )}
      <Line title={isError ? `What happens after ${m.san}` : `Likely continuation after ${m.san}`}
        base={m.fen_after} ucis={m.refutation_pv} preview={preview} onPreview={onPreview} />
      {m.alternatives.length > 0 && (
        <p className="text-xs text-muted-foreground">Also good here: <FigList sans={m.alternatives} /></p>
      )}
      {onTryInstead && (
        <Button variant="secondary" size="sm" onClick={onTryInstead}>
          <FlaskConical /> Try a different move here
        </Button>
      )}
    </div>
  )
}
