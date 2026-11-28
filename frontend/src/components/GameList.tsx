import { useState } from 'react'
import { ClipboardPaste, RefreshCw, CheckCircle2 } from 'lucide-react'
import type { GameSummary } from '@/api'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

interface Props {
  games: GameSummary[]
  selected: string | null
  onSelect: (id: string) => void
  onSync: () => Promise<void>
  onImport: (pgn: string) => Promise<void>
}

const OUTCOME = {
  win: 'border-l-judge-best',
  loss: 'border-l-judge-blunder',
  draw: 'border-l-judge-inaccuracy',
} as const

export function GameList({ games, selected, onSelect, onSync, onImport }: Props) {
  const [syncing, setSyncing] = useState(false)
  const [open, setOpen] = useState(false)
  const [pgn, setPgn] = useState('')
  const [err, setErr] = useState<string | null>(null)

  const sync = async () => {
    setSyncing(true)
    try {
      await onSync()
    } finally {
      setSyncing(false)
    }
  }

  const submit = async () => {
    setErr(null)
    try {
      await onImport(pgn)
      setPgn('')
      setOpen(false)
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className="px-4 pt-4 pb-2 text-lg font-semibold tracking-wide text-sidebar-primary">Athena</div>
      <div className="flex gap-2 px-3 pb-3">
        <Button size="sm" variant="secondary" className="flex-1" disabled={syncing} onClick={sync}
          title="Fetch your latest games from chess.com">
          <RefreshCw className={cn(syncing && 'animate-spin')} /> Sync
        </Button>
        <Button size="sm" variant="secondary" className="flex-1" onClick={() => setOpen(true)}>
          <ClipboardPaste /> Paste PGN
        </Button>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <ul className="space-y-1 px-2 pb-4">
          {games.map((g) => {
            const opp = g.you === 'black' ? g.white : g.black
            const oppElo = g.you === 'black' ? g.white_elo : g.black_elo
            const date = g.end_time
              ? new Date(g.end_time * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
              : ''
            return (
              <li key={g.id}>
                <button onClick={() => onSelect(g.id)}
                  className={cn(
                    'w-full rounded-md border-l-4 border-transparent px-3 py-2 text-left transition-colors hover:bg-sidebar-accent',
                    g.outcome && OUTCOME[g.outcome],
                    selected === g.id && 'bg-sidebar-accent',
                  )}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-medium">{g.you ? `vs ${opp}` : `${g.white} – ${g.black}`}</span>
                    {oppElo && <span className="text-xs text-muted-foreground">{oppElo}</span>}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{g.you === 'white' ? '○ White' : g.you === 'black' ? '● Black' : ''}</span>
                    <span>{g.time_class ?? g.source}</span>
                    <span className="ml-auto">{date}</span>
                    {g.reviewed && <CheckCircle2 className="size-3.5 text-judge-best" aria-label="reviewed" />}
                  </div>
                </button>
              </li>
            )
          })}
          {games.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">No games yet — press Sync.</li>
          )}
        </ul>
      </ScrollArea>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open a game from PGN</DialogTitle>
            <DialogDescription>On chess.com: Share → PGN → Copy, then paste it here.</DialogDescription>
          </DialogHeader>
          <Textarea value={pgn} onChange={(e) => setPgn(e.target.value)} rows={10} className="font-mono text-xs"
            placeholder={'[Event "Live Chess"]\n...\n1. e4 c6 2. d4 d5 ...'} />
          {err && <div className="text-sm text-destructive">{err}</div>}
          <DialogFooter>
            <Button disabled={!pgn.trim()} onClick={submit}>Open game</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  )
}
