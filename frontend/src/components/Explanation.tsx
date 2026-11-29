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


/** Why the eval changed on the selected move. Every sentence comes from engine lines + code-checked facts. */
export function Explanation({ m, you, preview, onPreview, onTryInstead, emptyText }: Props) {
  if (!m) {
    const text = emptyText ?? 'Step to a move (→) to see why it was good or bad.'
    return text ? <p className="p-4 text-sm text-muted-foreground">{text}</p> : null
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
        <span className="font-mono text-lg font-semibold">{m.label}<Fig san={m.san} side={m.color} /></span>
        <span className="text-xs text-muted-foreground">{you ? (mine ? 'your move' : "opponent's move") : m.color === 'white' ? "White's move" : "Black's move"}</span>
      </div>

      <ul className="space-y-2 text-sm leading-relaxed">
        {m.reasons.map((r, i) => (
          <li key={i} className="flex gap-2"><span className="text-primary">•</span><span><FigText text={r} side={m.color} /></span></li>
        ))}
      </ul>

      {m.best && m.best !== m.san && (
        <Button variant="outline" size="sm" className="h-auto w-full justify-start py-1.5 whitespace-normal"
          onClick={() => onPreview({ title: 'Before the move', base: m.fen_before, ucis: [], idx: -1,
            compare: { played: m.uci, best: m.best_pv[0] } })}>
          Show the position before — <span className="text-judge-blunder"><Fig san={m.san} side={m.color} /></span> vs best{' '}
          <span className="text-judge-best"><Fig san={m.best} side={m.color} /></span>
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
