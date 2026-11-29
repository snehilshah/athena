import { useEffect, useRef } from 'react'
import type { GameMove, MoveReview } from '@/api'
import { moveColor, moveSymbol } from '@/judgement'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { Fig, moverAfter } from '@/components/San'

interface Props {
  moves: GameMove[]
  review: MoveReview[] | null
  ply: number
  onSelect: (ply: number) => void
}

// Same column widths for the fixed header and the scrolling body.
function Cols() {
  return (
    <colgroup>
      <col className="w-10" />
      <col />
      <col className="w-14" />
      <col />
      <col className="w-14" />
    </colgroup>
  )
}

/** Moves as a table: number | White | eval | Black | eval. Fixed height; scrolls to the current move. */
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

  const cells = (m?: GameMove) => {
    if (!m) return [<TableCell key="m" />, <TableCell key="e" />]
    const r = review?.[m.ply - 1]
    const current = m.ply === ply
    return [
      <TableCell key="m" className="p-0">
        <button data-current={current} onClick={() => onSelect(m.ply)} title={r?.headline}
          style={r ? { color: moveColor(r) } : undefined}
          className={cn('w-full px-2 py-1 text-left font-mono text-sm hover:bg-accent',
            current && 'bg-primary/20 font-semibold')}>
          <Fig san={m.san} side={moverAfter(m.fen_after)} /><span className="ml-0.5 font-bold">{r ? moveSymbol(r) : ''}</span>
        </button>
      </TableCell>,
      <TableCell key="e" className={cn('px-2 py-1 text-right font-mono text-xs text-muted-foreground', current && 'bg-primary/20')}>
        {r?.white_eval_after ?? ''}
      </TableCell>,
    ]
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pr-2.5">
      <Table className="table-fixed">
        <Cols />
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-8 px-2 text-xs">#</TableHead>
            <TableHead className="h-8 px-2 text-xs">White</TableHead>
            <TableHead className="h-8 px-2 text-right text-xs" title="Eval after the move, from White's side">eval</TableHead>
            <TableHead className="h-8 px-2 text-xs">Black</TableHead>
            <TableHead className="h-8 px-2 text-right text-xs" title="Eval after the move, from White's side">eval</TableHead>
          </TableRow>
        </TableHeader>
      </Table>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div ref={box} className="pr-2.5">
          <Table className="table-fixed">
            <Cols />
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.num} className="border-0 even:bg-muted/40 hover:bg-transparent">
                  <TableCell className="px-2 py-1 font-mono text-xs text-muted-foreground">{r.num}</TableCell>
                  {cells(r.w)}
                  {cells(r.b)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </ScrollArea>
    </div>
  )
}
