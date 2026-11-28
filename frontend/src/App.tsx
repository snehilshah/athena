import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, CircleHelp, FlipVertical2, Moon, Sun, X, Microscope } from 'lucide-react'
import type { DrawShape } from '@lichess-org/chessground/draw'
import { toast } from 'sonner'
import { api, type GameDetail, type GameSummary, type Job } from '@/api'
import { inCheck, playLine, uciKeys } from '@/chess'
import { Board } from '@/components/Board'
import { EvalBar } from '@/components/EvalBar'
import { Explanation, type Preview } from '@/components/Explanation'
import { GameList } from '@/components/GameList'
import { Help } from '@/components/Help'
import { MoveList } from '@/components/MoveList'
import { Summary } from '@/components/Summary'
import { WinGraph } from '@/components/WinGraph'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Toaster } from '@/components/ui/sonner'

const JUDGE_BRUSH: Record<string, string> = { inaccuracy: 'yellow', mistake: 'orange', blunder: 'red' }

export default function App() {
  const [games, setGames] = useState<GameSummary[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [game, setGame] = useState<GameDetail | null>(null)
  const [ply, setPly] = useState(0)
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [tab, setTab] = useState('move')
  const [dark, setDark] = useState(() => localStorage.getItem('theme') !== 'light')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, [dark])

  const loadGames = useCallback(() => api.games().then(setGames), [])
  const pendingPly = useRef<number | null>(null) // ply from a shared link, applied once the game loads
  useEffect(() => {
    loadGames().catch((e) => toast.error(`Can't reach the Athena server: ${e.message}`))
  }, [loadGames])

  const openGame = useCallback(async (id: string) => {
    setSelected(id)
    setPreview(null)
    const g = await api.game(id)
    setGame(g)
    const startPly = Math.min(pendingPly.current ?? 0, g.moves.length)
    setPly(startPly)
    pendingPly.current = null
    setOrientation(g.you ?? 'white')
    setTab(g.review && !startPly ? 'summary' : 'move')
  }, [])

  // ---- shareable links: #game=<id>&ply=<n>
  useEffect(() => {
    const h = new URLSearchParams(location.hash.slice(1))
    const id = h.get('game')
    if (id) {
      pendingPly.current = Number(h.get('ply') ?? 0)
      openGame(id).catch(() => toast.error('Game in link not found'))
    }
  }, [openGame])
  useEffect(() => {
    if (game) history.replaceState(null, '', `#game=${encodeURIComponent(game.id)}&ply=${ply}`)
  }, [game, ply])

  // ---- review job polling
  useEffect(() => {
    if (!job || job.status === 'done' || job.status === 'error') return
    const t = setInterval(async () => {
      const j = await api.job(job.id)
      setJob(j)
      if (j.status === 'done') {
        toast.success('Review ready')
        if (selected === j.game_id) {
          const g = await api.game(j.game_id)
          setGame(g)
          setTab('summary')
        }
        loadGames()
      } else if (j.status === 'error') {
        toast.error(`Review failed: ${j.error}`)
      }
    }, 1000)
    return () => clearInterval(t)
  }, [job, selected, loadGames])

  const startReview = async () => {
    if (!game) return
    setJob(await api.startReview(game.id))
  }

  // ---- what the board shows
  const n = game?.moves.length ?? 0
  const review = game?.review ?? null
  const current = review && ply > 0 ? review.moves[ply - 1] : null

  const view = useMemo(() => {
    if (!game) return null
    if (preview) {
      const steps = playLine(preview.base, preview.ucis)
      const step = preview.idx >= 0 ? steps[preview.idx] : null
      const shapes: DrawShape[] = []
      if (preview.compare) {
        const [po, pd] = uciKeys(preview.compare.played)
        const [bo, bd] = uciKeys(preview.compare.best)
        shapes.push({ orig: po, dest: pd, brush: 'red' }, { orig: bo, dest: bd, brush: 'green' })
      }
      return { fen: step?.fen ?? preview.base, lastMove: step ? uciKeys(step.uci) : undefined, shapes }
    }
    const fen = ply === 0 ? game.start_fen : game.moves[ply - 1].fen_after
    const lastMove = ply > 0 ? uciKeys(game.moves[ply - 1].uci) : undefined
    const shapes: DrawShape[] = []
    if (current && JUDGE_BRUSH[current.judgement] && lastMove) {
      shapes.push({ orig: lastMove[0], dest: lastMove[1], brush: JUDGE_BRUSH[current.judgement] })
    }
    return { fen, lastMove, shapes }
  }, [game, ply, preview, current])

  const whiteWin = review ? review.white_curve[ply] ?? 50 : 50
  const evalLabel = current ? current.white_eval_after.replace(/^\+/, '') : ''

  // ---- keyboard
  const step = useCallback((d: number) => {
    if (preview) {
      const len = playLine(preview.base, preview.ucis).length
      setPreview({ ...preview, idx: Math.max(-1, Math.min(len - 1, preview.idx + d)), compare: undefined })
    } else {
      setPly((p) => Math.max(0, Math.min(n, p + d)))
    }
  }, [preview, n])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('textarea, input')) return
      if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'Home') { setPreview(null); setPly(0) }
      else if (e.key === 'End') { setPreview(null); setPly(n) }
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      else if (e.key === 'Escape') setPreview(null)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step, n])

  const goto = (p: number) => {
    setPreview(null)
    setPly(p)
    setTab('move')
  }

  const reviewing = job && job.game_id === game?.id && (job.status === 'queued' || job.status === 'running')
  const title = game
    ? `${game.white}${game.white_elo ? ` (${game.white_elo})` : ''} – ${game.black}${game.black_elo ? ` (${game.black_elo})` : ''}`
    : 'Athena'

  return (
    <div className="flex h-screen overflow-hidden">
      <GameList games={games} selected={selected} onSelect={(id) => openGame(id)}
        onSync={async () => {
          try {
            const r = await api.sync()
            toast.success(r.added ? `${r.added} new game(s)` : 'Already up to date')
            await loadGames()
          } catch (e) {
            toast.error(`Sync failed: ${(e as Error).message}`)
          }
        }}
        onImport={async (pgn) => {
          const { id } = await api.importPgn(pgn)
          await loadGames()
          await openGame(id)
        }} />

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4">
          <div className="truncate font-medium">{title}</div>
          {game && <div className="text-sm text-muted-foreground">{game.result} · {game.time_class ?? game.source}</div>}
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => setHelpOpen(true)} title="How to read a review"><CircleHelp /></Button>
            <Button variant="ghost" size="icon" onClick={() => setDark(!dark)} title="Toggle light / dark">{dark ? <Sun /> : <Moon />}</Button>
          </div>
        </header>

        {!game || !view ? (
          <div className="flex flex-1 items-center justify-center text-muted-foreground">
            Pick a game on the left, or sync your chess.com games.
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 gap-4 p-4">
            {/* board column */}
            <div className="flex min-w-0 flex-1 flex-col items-center gap-3">
              <div className="flex w-full max-w-[min(100%,calc(100vh-17rem))] gap-2">
                <EvalBar whiteWin={whiteWin} label={evalLabel} orientation={orientation} />
                <div className="min-w-0 flex-1">
                  <Board fen={view.fen} orientation={orientation} lastMove={view.lastMove} shapes={view.shapes}
                    check={inCheck(view.fen)} />
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" onClick={() => { setPreview(null); setPly(0) }} title="Start (Home)"><ChevronFirst /></Button>
                <Button variant="outline" size="icon" onClick={() => step(-1)} title="Back (←)"><ChevronLeft /></Button>
                <Button variant="outline" size="icon" onClick={() => step(1)} title="Forward (→)"><ChevronRight /></Button>
                <Button variant="outline" size="icon" onClick={() => { setPreview(null); setPly(n) }} title="End (End)"><ChevronLast /></Button>
                <Button variant="outline" size="icon" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip (F)"><FlipVertical2 /></Button>
              </div>
              {preview && (
                <div className="flex items-center gap-2 rounded-md border border-primary/50 bg-primary/10 px-3 py-1.5 text-sm">
                  Previewing: <b>{preview.title}</b> — use ← → to step through it
                  <Button variant="ghost" size="xs" onClick={() => setPreview(null)}><X /> Back to game (Esc)</Button>
                </div>
              )}
              {review && (
                <div className="w-full max-w-[min(100%,calc(100vh-17rem+2rem))]">
                  <WinGraph curve={review.white_curve} moves={review.moves} ply={ply}
                    perspective={review.user_color ?? 'white'} onSelect={goto} />
                </div>
              )}
            </div>

            {/* side panel */}
            <div className="flex w-[26rem] shrink-0 flex-col gap-3">
              {!review && (
                <div className="space-y-3 rounded-lg border bg-card p-4">
                  <div className="font-medium">This game hasn't been analysed yet</div>
                  <p className="text-sm text-muted-foreground">
                    Stockfish checks every position, then Athena explains each turning point. Takes about a minute and
                    runs on 4 CPU threads at low priority. Results are saved, so it only happens once per game.
                  </p>
                  {reviewing ? (
                    <div className="space-y-1">
                      <Progress value={job!.total ? (100 * job!.done) / job!.total : 0} />
                      <div className="text-xs text-muted-foreground">
                        {job!.status === 'queued' ? 'Waiting for the engine…' : `Analysing position ${job!.done} of ${job!.total}`}
                      </div>
                    </div>
                  ) : (
                    <Button onClick={startReview}><Microscope /> Analyse this game</Button>
                  )}
                </div>
              )}

              <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="flex min-h-0 flex-1 flex-col">
                <TabsList className="w-full">
                  <TabsTrigger value="move">This move</TabsTrigger>
                  <TabsTrigger value="summary" disabled={!review}>Game summary</TabsTrigger>
                </TabsList>
                <TabsContent value="move" className="flex min-h-0 flex-1 flex-col gap-3">
                  {/* fixed-height move table on top, so it never jumps; the explanation fills the rest and scrolls */}
                  <div className="h-[40%] min-h-48 shrink-0 overflow-hidden rounded-lg border bg-card">
                    <MoveList moves={game.moves} review={review?.moves ?? null} ply={ply} onSelect={goto} />
                  </div>
                  <ScrollArea className="min-h-0 flex-1 rounded-lg border bg-card">
                    {review ? (
                      <Explanation m={current} you={review.user_color} preview={preview} onPreview={setPreview} />
                    ) : (
                      <p className="p-4 text-sm text-muted-foreground">Explanations appear after analysis.</p>
                    )}
                  </ScrollArea>
                </TabsContent>
                <TabsContent value="summary" className="min-h-0 flex-1">
                  <ScrollArea className="h-full rounded-lg border bg-card">
                    {review && <Summary game={game} review={review} onSelect={goto} />}
                  </ScrollArea>
                </TabsContent>
              </Tabs>
            </div>
          </div>
        )}
      </main>
      <Help open={helpOpen} onOpenChange={setHelpOpen} />
      <Toaster position="bottom-right" theme={dark ? 'dark' : 'light'} />
    </div>
  )
}
