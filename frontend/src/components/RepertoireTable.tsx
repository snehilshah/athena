import type { OpeningNode } from '@/api'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v)}%`)

/** Candidate moves at a repertoire position: your games, masters, players at your rating, engine. */
export function RepertoireTable({ node, onPlay }: { node: OpeningNode; onPlay: (uci: string) => void }) {
  return (
    <Table className="table-fixed">
      <colgroup>
        <col className="w-[34%]" />
        <col />
        <col />
        {node.band_available && <col />}
        <col className="w-14" />
      </colgroup>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="h-8 px-2 text-xs">Move</TableHead>
          <TableHead className="h-8 px-2 text-xs" title={node.your_turn ? 'How often you played it, and your score' : 'How often your opponents played it, and your score'}>
            {node.your_turn ? 'You' : 'vs you'}
          </TableHead>
          <TableHead className="h-8 px-2 text-xs" title="Share of master games (2200+ over the board) and the mover's score">Masters</TableHead>
          {node.band_available && <TableHead className="h-8 px-2 text-xs" title="Lichess players rated 1000–1400, rapid and blitz">Your level</TableHead>}
          <TableHead className="h-8 px-2 text-right text-xs" title="Engine eval after the move, from White's side">Eval</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {node.moves.map((m) => (
          <TableRow key={m.uci} onClick={() => onPlay(m.uci)} className="cursor-pointer">
            <TableCell className="px-2 py-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <span className={cn('font-mono text-sm font-semibold', m.engine?.rank === 1 && 'text-judge-best')}>{m.san}</span>
                {m.tags.map((t) => (
                  <Badge key={t} variant="secondary" className="h-4 px-1 text-[10px] font-normal">{t}</Badge>
                ))}
              </div>
            </TableCell>
            <TableCell className="px-2 py-1.5 text-xs">
              {m.you ? <><b>{m.you.games}</b> <span className="text-muted-foreground">· {m.you.score}%</span></> : <span className="text-muted-foreground">—</span>}
            </TableCell>
            <TableCell className="px-2 py-1.5 text-xs">
              {m.masters ? <><b>{pct(m.masters.share)}</b> <span className="text-muted-foreground">· {pct(m.masters.score)}</span></> : <span className="text-muted-foreground">—</span>}
            </TableCell>
            {node.band_available && (
              <TableCell className="px-2 py-1.5 text-xs">
                {m.band ? <><b>{pct(m.band.share)}</b> <span className="text-muted-foreground">· {pct(m.band.score)}</span></> : <span className="text-muted-foreground">—</span>}
              </TableCell>
            )}
            <TableCell className="px-2 py-1.5 text-right font-mono text-xs">{m.engine?.eval ?? ''}</TableCell>
          </TableRow>
        ))}
        {node.moves.length === 0 && (
          <TableRow><TableCell colSpan={5} className="py-4 text-center text-xs text-muted-foreground">No data for this position yet.</TableCell></TableRow>
        )}
      </TableBody>
    </Table>
  )
}
