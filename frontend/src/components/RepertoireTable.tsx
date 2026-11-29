import type { OpeningNode } from '@/api'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

const pct = (v: number | null | undefined) => (v === null || v === undefined ? null : `${Math.round(v)}%`)
const dash = <span className="text-muted-foreground">—</span>

/** Your score in plain colours: red needs work, green is going well. */
export function ScoreText({ score }: { score: number }) {
  return <span className={cn(score <= 40 ? 'text-judge-blunder' : score >= 55 ? 'text-judge-best' : '')}>{score}%</span>
}

/** How good the engine thinks a move is, in words (compared with its best move here). */
function quality(node: OpeningNode, m: OpeningNode['moves'][number]): { word: string; cls: string } | null {
  if (!m.engine) return null
  const best = node.moves.find((x) => x.engine?.rank === 1)?.engine?.win ?? m.engine.win
  const drop = best - m.engine.win
  if (m.engine.rank === 1) return { word: 'best', cls: 'text-judge-best' }
  if (drop <= 3) return { word: 'good', cls: 'text-judge-best' }
  if (drop <= 8) return { word: 'OK', cls: 'text-muted-foreground' }
  return { word: 'weak', cls: 'text-judge-mistake' }
}

/** Moves here: your games, masters (or players at your level on their turn), and the engine's word for it. */
export function RepertoireTable({ node, onPlay }: { node: OpeningNode; onPlay: (uci: string) => void }) {
  const yours = node.your_turn
  return (
    <Table className="table-fixed">
      <colgroup>
        <col className="w-[22%]" />
        <col className="w-[30%]" />
        <col className="w-[24%]" />
        <col />
      </colgroup>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="h-8 px-2 text-xs">Move</TableHead>
          <TableHead className="h-8 px-2 text-xs" title="Games with this move · your score">Your games</TableHead>
          <TableHead className="h-8 px-2 text-xs" title={yours ? 'How often masters play it' : 'How often players at your level play it'}>
            {yours ? 'Masters' : 'Your level'}
          </TableHead>
          <TableHead className="h-8 px-2 text-right text-xs">Engine</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {node.moves.filter((m) => (m.you?.games ?? 0) >= 3 || m.engine || (m.masters?.share ?? 0) >= 5 || (m.band?.share ?? 0) >= 5)
          .slice(0, 8).map((m) => {
          const q = quality(node, m)
          const usual = m.tags.includes('you usually play')
          const other = yours ? m.masters : m.band ?? m.masters
          return (
            <TableRow key={m.uci} onClick={() => onPlay(m.uci)} className={cn('cursor-pointer', usual && 'bg-muted/50')}
              title={`Follow ${m.san}`}>
              <TableCell className="px-2 py-1.5 font-mono text-sm font-semibold">{m.san}</TableCell>
              <TableCell className="px-2 py-1.5 text-xs">
                {m.you ? <><b>{m.you.games}</b> <span className="text-muted-foreground">·</span> <ScoreText score={m.you.score} /></> : dash}
              </TableCell>
              <TableCell className="px-2 py-1.5 text-xs">{pct(other?.share) ?? dash}</TableCell>
              <TableCell className="px-2 py-1.5 text-right text-xs" title={m.engine ? `Eval ${m.engine.eval} (White's point of view)` : undefined}>
                {q ? <span className={q.cls}>{q.word}</span> : dash}
              </TableCell>
            </TableRow>
          )
        })}
        {node.moves.length === 0 && (
          <TableRow><TableCell colSpan={4} className="py-4 text-center text-xs text-muted-foreground">No data for this position yet.</TableCell></TableRow>
        )}
      </TableBody>
    </Table>
  )
}
