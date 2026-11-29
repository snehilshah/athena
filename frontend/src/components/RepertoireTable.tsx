import type { OpeningNode } from '@/api'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { Fig } from '@/components/San'

/** Where the move list comes from. One source at a time, picked by you. */
export type MoveSource = 'engine' | 'masters' | 'elite' | 'mine'
export const SOURCES: { id: MoveSource; label: string; title: string }[] = [
  { id: 'engine', label: 'Engine', title: 'Stockfish: the best moves' },
  { id: 'masters', label: 'Masters', title: 'Games of top players over the board (online)' },
  { id: 'elite', label: 'Elite', title: 'Lichess games of players rated about 2400+ (offline)' },
  { id: 'mine', label: 'Your games', title: 'What you played in your own games' },
]

const dash = <span className="text-muted-foreground">—</span>
type Row = OpeningNode['moves'][number]

/** Your score in plain colours: red needs work, green is going well. */
export function ScoreText({ score }: { score: number }) {
  return <span className={cn(score <= 40 ? 'text-judge-blunder' : score >= 55 ? 'text-judge-best' : '')}>{score}%</span>
}

/** How good the engine thinks a move is, in words (compared with its best move here). */
function quality(node: OpeningNode, m: Row): { word: string; cls: string } | null {
  if (!m.engine) return null
  const best = node.moves.find((x) => x.engine?.rank === 1)?.engine?.win ?? m.engine.win
  const drop = best - m.engine.win
  if (m.engine.rank === 1) return { word: 'best', cls: 'text-judge-best' }
  if (drop <= 3) return { word: 'good', cls: 'text-judge-best' }
  if (drop <= 8) return { word: 'OK', cls: 'text-muted-foreground' }
  return { word: 'weak', cls: 'text-judge-mistake' }
}

/** The moves in this position from one source: the engine's top moves, master games, or your own games. */
export function RepertoireTable({ node, source, onPlay }: { node: OpeningNode; source: MoveSource; onPlay: (uci: string) => void }) {
  const head = (cls: string, text: string, title?: string) => <TableHead className={cn('h-8 px-2 text-xs', cls)} title={title}>{text}</TableHead>
  let rows: Row[]
  let cols: [string, string, string]
  let cells: (m: Row) => [React.ReactNode, React.ReactNode]
  if (source === 'engine') {
    rows = node.moves.filter((m) => m.engine?.rank).sort((a, b) => a.engine!.rank! - b.engine!.rank!)
    cols = ['Move', 'Eval', '']
    cells = (m) => {
      const q = quality(node, m)
      return [<span className="font-mono">{m.engine!.eval}</span>, q ? <span className={q.cls}>{q.word}</span> : dash]
    }
  } else if (source === 'masters') {
    const theirs = !node.your_turn && node.band_available
    rows = node.moves.filter((m) => (m.masters?.share ?? 0) > 0 || (theirs && (m.band?.share ?? 0) > 0))
      .sort((a, b) => (b.masters?.share ?? 0) - (a.masters?.share ?? 0) || (b.band?.share ?? 0) - (a.band?.share ?? 0)).slice(0, 8)
    cols = ['Move', 'Masters', theirs ? 'Your level' : '']
    cells = (m) => [m.masters ? `${Math.round(m.masters.share)}%` : dash, theirs ? (m.band ? `${Math.round(m.band.share)}%` : dash) : null]
  } else if (source === 'elite') {
    rows = node.moves.filter((m) => m.elite).sort((a, b) => b.elite!.games - a.elite!.games).slice(0, 8)
    cols = ['Move', 'Played', 'Score']
    cells = (m) => [m.elite!.share < 1 ? '<1%' : `${Math.round(m.elite!.share)}%`, m.elite!.score === null ? dash : <span title={`${m.elite!.games.toLocaleString()} games`}>{Math.round(m.elite!.score)}%</span>]
  } else {
    rows = node.moves.filter((m) => m.you).sort((a, b) => b.you!.games - a.you!.games).slice(0, 8)
    cols = ['Move', 'Games', 'Your score']
    cells = (m) => [m.you!.games, <ScoreText score={m.you!.score} />]
  }
  const empty = source === 'engine' ? 'Engine is thinking…' : source === 'masters' ? 'No master games here.'
    : source === 'elite' ? (node.elite_available ? 'No elite games here.' : 'Elite games not indexed yet.') : 'Not in your games.'

  return (
    <Table className="table-fixed">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {head('w-[30%]', cols[0])}{head('', cols[1])}{head('text-right', cols[2])}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((m) => {
          const [a, b] = cells(m)
          return (
            <TableRow key={m.uci} onClick={() => onPlay(m.uci)} className="cursor-pointer" title={`Play ${m.san}`}>
              <TableCell className="px-2 py-1.5 font-mono text-sm font-semibold"><Fig san={m.san} side={node.turn} /></TableCell>
              <TableCell className="px-2 py-1.5 text-xs">{a}</TableCell>
              <TableCell className="px-2 py-1.5 text-right text-xs">{b}</TableCell>
            </TableRow>
          )
        })}
        {rows.length === 0 && (
          <TableRow><TableCell colSpan={3} className="py-4 text-center text-xs text-muted-foreground">{empty}</TableCell></TableRow>
        )}
      </TableBody>
    </Table>
  )
}
