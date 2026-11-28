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

// Outcome is shown as a word + a faint wash of colour fading in from the right edge (no coloured borders).
const OUTCOME = {
  win: { word: 'Won', color: 'var(--judge-best)' },
  loss: { word: 'Lost', color: 'var(--judge-blunder)' },
  draw: { word: 'Draw', color: 'var(--judge-inaccuracy)' },
} as const

const wash = (color: string) =>
  `linear-gradient(90deg, transparent 35%, color-mix(in oklab, ${color} 13%, transparent))`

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
                  style={g.outcome ? { backgroundImage: wash(OUTCOME[g.outcome].color) } : undefined}
                  className={cn(
                    'w-full rounded-md px-3 py-2 text-left transition-colors hover:bg-sidebar-accent',
                    selected === g.id && 'bg-sidebar-accent ring-1 ring-sidebar-primary/40',
                  )}>
                  <div className="flex items-center gap-2">
                    {g.you && (
                      <span title={`You played ${g.you}`}
                        className={cn('size-2.5 shrink-0 rounded-[3px] border border-foreground/30',
                          g.you === 'white' ? 'bg-[#ebdbb2]' : 'bg-[#1d2021]')} />
                    )}
                    <span className="truncate text-sm font-medium">{g.you ? opp : `${g.white} – ${g.black}`}</span>
                    {oppElo && <span className="ml-auto font-mono text-xs text-muted-foreground">{oppElo}</span>}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 pl-[18px] text-xs text-muted-foreground">
                    <span>{g.time_class ?? g.source}</span>
                    <span>·</span>
                    <span>{date}</span>
                    {g.reviewed && <CheckCircle2 className="size-3.5" aria-label="reviewed" />}
                    {g.outcome && (
                      <span className="ml-auto font-medium" style={{ color: OUTCOME[g.outcome].color }}>
                        {OUTCOME[g.outcome].word}
                      </span>
                    )}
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
