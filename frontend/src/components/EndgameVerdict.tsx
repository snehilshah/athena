import { CheckCircle2, ChevronDown, CircleX, Eye } from 'lucide-react'
import type { ReactNode } from 'react'
import type { EgGrade } from '@/api'
import { playLine } from '@/chess'
import { LineChips, type Preview } from '@/components/LineChips'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

const WORD: Record<string, string> = { win: 'a win', draw: 'a draw', loss: 'a loss' }

/** A spoiler: closed until you choose to look. Remounts (and closes) when `id` changes. */
export function Spoiler({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <Collapsible key={id} className="rounded-md border border-dashed">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group w-full justify-start text-muted-foreground" />}>
        <Eye /> {label}
        <ChevronDown className="ml-auto transition-transform group-data-[panel-open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2.5 px-3 pb-3 text-sm">{children}</CollapsibleContent>
    </Collapsible>
  )
}

interface Props {
  grade: EgGrade
  who?: string // "White's" etc. in free analysis; omitted in drills (it's you)
  opponent: string // "White" / "Black": the side that punishes
  preview: Preview | null
  onPreview: (p: Preview | null) => void
  actions?: ReactNode
}

/** Verdict on one move: how it's punished first, the right answer hidden behind a spoiler. */
export function EndgameVerdict({ grade, who, opponent, preview, onPreview, actions }: Props) {
  const id = `${grade.fen_before}|${grade.uci}`
  const afterFen = playLine(grade.fen_before, [grade.uci])[0]?.fen
  const name = <>{who ? `${who} ` : ''}<b className="font-mono">{grade.san}</b></>

  if (grade.kept) {
    return (
      <div className="space-y-2 text-sm">
        <div className="flex gap-2">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-judge-best" />
          <span>
            {grade.before === 'loss' ? <>The position was already lost; {name} doesn't change that.</>
              : <>{name} keeps {WORD[grade.before]}.</>}
            {grade.only_move && <> <b className="text-judge-only">The only move that does!</b></>}
            {grade.answer_reasons.map((r, i) => <span key={i} className="mt-1 block text-muted-foreground">{r}</span>)}
          </span>
        </div>
        {!grade.only_move && grade.best_san && grade.best_san !== grade.san && grade.before === 'win' && (
          <Spoiler id={id} label="Was there a faster way?">
            <p><span className="font-mono">{grade.best_san}</span> wins fastest against perfect defence.</p>
          </Spoiler>
        )}
        {actions}
      </div>
    )
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex gap-2">
        <CircleX className="mt-0.5 size-4 shrink-0 text-judge-blunder" />
        <span>{name} turns {WORD[grade.before]} into {WORD[grade.after ?? 'loss']}.</span>
      </div>

      {/* 1. how it gets punished */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-muted-foreground">How {opponent} makes you pay</div>
        {grade.punish_reasons.length > 0 && (
          <ul className="space-y-1.5 leading-relaxed">
            {grade.punish_reasons.map((r, i) => (
              <li key={i} className="flex gap-2"><span className="text-judge-blunder">•</span><span>{r}</span></li>
            ))}
          </ul>
        )}
        {afterFen && (
          <LineChips title="Step through it (perfect play)" base={afterFen}
            ucis={grade.line_after.map((x) => x.uci)} preview={preview} onPreview={onPreview} />
        )}
      </div>

      {actions}

      {/* 2. the answer, only if you want it */}
      <Spoiler id={id} label="Show the answer">
        <p>
          {grade.keepers.length === 1 ? 'The only move that kept it: ' : 'Moves that kept it: '}
          <span className="font-mono font-semibold text-judge-best">{grade.keepers.join(', ')}</span>
        </p>
        {grade.answer_reasons.map((r, i) => <p key={i} className="leading-relaxed text-muted-foreground">{r}</p>)}
        {grade.keeper && (
          <Button variant="outline" size="sm" className="h-auto w-full justify-start py-1.5 whitespace-normal"
            onClick={() => onPreview({ title: 'Before the move', base: grade.fen_before, ucis: [], idx: -1,
              compare: { played: grade.uci, best: grade.keeper! } })}>
            Show on the board: <span className="text-judge-blunder">{grade.san}</span> vs{' '}
            <span className="text-judge-best">{grade.keepers[0]}</span>
          </Button>
        )}
        <LineChips title={`With ${grade.keepers[0]} instead`} base={grade.fen_before}
          ucis={grade.line_keeper.map((x) => x.uci)} preview={preview} onPreview={onPreview} />
      </Spoiler>
    </div>
  )
}
