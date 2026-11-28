import type { GameDetail, MoveReview, Review } from '@/api'
import { MOMENT_TITLES, moveColor } from '@/judgement'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

interface Props {
  game: GameDetail
  review: Review
  onSelect: (ply: number) => void
}

function stats(moves: MoveReview[], color: 'white' | 'black') {
  const mine = moves.filter((m) => m.color === color)
  const count = (j: string) => mine.filter((m) => m.judgement === j).length
  const phase = (p: string) => {
    const ms = mine.filter((m) => m.phase === p)
    return ms.length ? ms.reduce((a, m) => a + m.loss, 0) / ms.length : null
  }
  return { inaccuracy: count('inaccuracy'), mistake: count('mistake'), blunder: count('blunder'),
    opening: phase('opening'), middlegame: phase('middlegame'), endgame: phase('endgame') }
}

const fmt = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)}%`)

export function Summary({ game, review, onSelect }: Props) {
  const you = review.user_color ?? 'white'
  const opp: 'white' | 'black' = you === 'white' ? 'black' : 'white'
  const rows = ([you, opp] as const).map((c) => ({ c, s: stats(review.moves, c) }))
  return (
    <div className="space-y-5 p-4">
      {review.opening && (
        <div>
          <div className="font-medium">{review.opening} <span className="text-muted-foreground">({review.eco})</span></div>
          <div className="text-xs text-muted-foreground">Named opening theory ends around move {Math.ceil(review.left_book_ply / 2)}.</div>
        </div>
      )}

      <div>
        <div className="mb-2 text-sm font-medium">Key moments</div>
        {review.moments.length === 0 && <p className="text-sm text-muted-foreground">No big turning points.</p>}
        <div className="space-y-1">
          {review.moments.map((mo) => {
            const m = review.moves[mo.ply - 1]
            return (
              <button key={mo.ply} onClick={() => onSelect(mo.ply)}
                className="flex w-full flex-col rounded-md border px-3 py-2 text-left transition-colors hover:bg-accent">
                <span className="flex items-baseline gap-2">
                  <span className="font-mono font-semibold" style={{ color: moveColor(m) }}>{m.label}{m.san}</span>
                  <span className="text-sm">{MOMENT_TITLES[mo.kind] ?? mo.kind}</span>
                </span>
                <span className="text-xs text-muted-foreground">{mo.note}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead />
              <TableHead title="inaccuracies">?!</TableHead>
              <TableHead title="mistakes">?</TableHead>
              <TableHead title="blunders">??</TableHead>
              <TableHead>opening</TableHead>
              <TableHead>middle</TableHead>
              <TableHead>endgame</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ c, s }) => (
              <TableRow key={c}>
                <TableCell className="font-medium">{c === you && review.user_color ? 'You' : c === 'white' ? game.white : game.black}</TableCell>
                <TableCell>{s.inaccuracy}</TableCell><TableCell>{s.mistake}</TableCell><TableCell>{s.blunder}</TableCell>
                <TableCell>{fmt(s.opening)}</TableCell><TableCell>{fmt(s.middlegame)}</TableCell><TableCell>{fmt(s.endgame)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="mt-1 text-xs text-muted-foreground">Phase columns: average winning chance given away per move (lower is better).</p>
      </div>
    </div>
  )
}
