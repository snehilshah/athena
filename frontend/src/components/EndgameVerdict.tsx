import { ChevronDown, Eye } from 'lucide-react'
import type { ReactNode } from 'react'
import type { EgGrade } from '@/api'
import { playLine } from '@/chess'
import { LineChips, type Preview } from '@/components/LineChips'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { MoveMark } from '@/components/MoveMark'
import { Fig, FigList, FigText, toMove } from '@/components/San'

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
  const mover = toMove(grade.fen_before)
  const afterFen = playLine(grade.fen_before, [grade.uci])[0]?.fen
  const name = <>{who ? `${who} ` : ''}<b className="font-mono"><Fig san={grade.san} side={mover} /></b></>

  // a kept result speaks through the badge on the board; only extra reasons get words
  if (grade.kept) {
    // still wins, but slower: say which move is faster and by how much, and let them see it
    if (grade.before === 'win' && !grade.fastest && grade.best_san) {
      const best = grade.line_fastest[0]?.uci
      return (
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <MoveMark grade={grade} className="size-4" />
            <span>Still wins. <b className="font-mono text-judge-best"><FigList sans={grade.fastest_sans} side={mover} /></b> {grade.fastest_sans.length > 1 ? 'are' : 'is'} faster.</span>
          </div>
          {grade.mate_in && grade.best_mate_in && (
            <p className="text-muted-foreground">Mate in {grade.best_mate_in} instead of {grade.mate_in}.</p>
          )}
          {best && (
            <Button variant="outline" size="sm" className="w-full justify-start"
              onClick={() => onPreview({ title: 'Before the move', base: grade.fen_before, ucis: [], idx: -1,
                compare: { played: grade.uci, best } })}>
              Show: <span className="font-mono"><Fig san={grade.san} side={mover} /></span> vs <span className="font-mono text-judge-best"><Fig san={grade.best_san} /></span>
            </Button>
          )}
          <LineChips title={`With ${grade.best_san}`} base={grade.fen_before}
            ucis={grade.line_fastest.map((x) => x.uci)} preview={preview} onPreview={onPreview} />
          {actions}
        </div>
      )
    }
    if (!grade.answer_reasons.length && !actions) return null
    return (
      <div className="space-y-2 text-sm">
        {grade.answer_reasons.map((r, i) => <p key={i} className="text-muted-foreground"><FigText text={r} side={mover} /></p>)}
        {actions}
      </div>
    )
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex gap-2">
        <MoveMark grade={grade} className="mt-0.5 size-4" />
        <span>{name} turns {WORD[grade.before]} into {WORD[grade.after ?? 'loss']}.</span>
      </div>

      {/* 1. how it gets punished */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-muted-foreground">How {opponent} makes you pay</div>
        {grade.punish_reasons.length > 0 && (
          <ul className="space-y-1.5 leading-relaxed">
            {grade.punish_reasons.map((r, i) => (
              <li key={i} className="flex gap-2"><span className="text-judge-blunder">•</span><span><FigText text={r} side={mover} /></span></li>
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
          <span className="font-mono font-semibold text-judge-best"><FigList sans={grade.keepers} side={mover} /></span>
        </p>
        {grade.answer_reasons.map((r, i) => <p key={i} className="leading-relaxed text-muted-foreground"><FigText text={r} side={mover} /></p>)}
        {grade.keeper && (
          <Button variant="outline" size="sm" className="h-auto w-full justify-start py-1.5 whitespace-normal"
            onClick={() => onPreview({ title: 'Before the move', base: grade.fen_before, ucis: [], idx: -1,
              compare: { played: grade.uci, best: grade.keeper! } })}>
            Show on the board: <span className="text-judge-blunder"><Fig san={grade.san} side={mover} /></span> vs{' '}
            <span className="text-judge-best">{grade.keepers[0]}</span>
          </Button>
        )}
        <LineChips title={`With ${grade.keepers[0]} instead`} base={grade.fen_before}
          ucis={grade.line_keeper.map((x) => x.uci)} preview={preview} onPreview={onPreview} />
      </Spoiler>
    </div>
  )
}
