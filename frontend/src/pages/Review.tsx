import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, CircleHelp, FlipVertical2, Microscope } from 'lucide-react'
import type { DrawShape } from '@lichess-org/chessground/draw'
import { toast } from 'sonner'
import { api, type GameDetail, type GameSummary, type Job } from '@/api'
import { inCheck, playLine, uciKeys } from '@/chess'
import type { Key } from '@lichess-org/chessground/types'
import { Board } from '@/components/Board'
import { reviewBadge } from '@/components/MoveBadge'
import { EvalBar } from '@/components/EvalBar'
import { Explanation, type Preview } from '@/components/Explanation'
import { GameList } from '@/components/GameList'
import { Help } from '@/components/Help'
import { MoveList } from '@/components/MoveList'
import { Summary } from '@/components/Summary'
import { WinGraph } from '@/components/WinGraph'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { replaceQuery } from '@/lib/utils'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useScreen } from '@/lib/ai'
import { BoardStage, PreviewNotice } from '@/components/BoardStage'
import { WhatNow } from '@/components/WhatNow'
import { useBoardStyle } from '@/lib/boardStyle'
import { PanelBody, PanelSection, SidePanel } from '@/components/SidePanel'

const JUDGE_BRUSH: Record<string, string> = { inaccuracy: 'yellow', mistake: 'orange', blunder: 'red' }

/** Game review: /review/:gameId?ply=17 */
export function ReviewPage() {
  const { gameId } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { verdicts } = useBoardStyle()

  const [games, setGames] = useState<GameSummary[]>([])
  const [game, setGame] = useState<GameDetail | null>(null)
  const [ply, setPly] = useState(0)
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [tab, setTab] = useState('move')

  const loadGames = useCallback(() => api.games().then(setGames), [])
  useEffect(() => {
    loadGames().catch((e) => toast.error(`Can't reach the Athena server: ${e.message}`))
  }, [loadGames])

  // ---- load the game named in the URL
  useEffect(() => {
    if (!gameId) {
      setGame(null)
      return
    }
    let cancelled = false
    api.game(gameId).then((g) => {
      if (cancelled) return
      const startPly = Math.min(Number(params.get('ply') ?? 0), g.moves.length)
      setGame(g)
      setPreview(null)
      setPly(startPly)
      // keep a flipped board on refresh (URL ?side=; read live, the router's copy can be stale), else your side at the bottom
      const side = new URLSearchParams(window.location.search).get('side')
      setOrientation(side === 'white' || side === 'black' ? side : g.you ?? 'white')
      setTab(g.review && !startPly ? 'summary' : 'move')
    }).catch(() => toast.error('Game not found'))
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the game changes, not on every ply
  }, [gameId])

  // keep ?ply= in the URL so any move can be linked to
  useEffect(() => {
    if (game) replaceQuery({ ...(ply ? { ply: String(ply) } : {}), ...(orientation !== (game.you ?? 'white') ? { side: orientation } : {}) })
  }, [game, ply, orientation])

  const openGame = (id: string) => navigate(`/review/${encodeURIComponent(id)}`)

  // ---- review job polling
  useEffect(() => {
    if (!job || job.status === 'done' || job.status === 'error') return
    const t = setInterval(async () => {
      const j = await api.job(job.id)
      setJob(j)
      if (j.status === 'done') {
        toast.success('Review ready')
        if (gameId === j.game_id) {
          setGame(await api.game(j.game_id))
          setTab('summary')
        }
        loadGames()
      } else if (j.status === 'error') {
        toast.error(`Review failed: ${j.error}`)
      }
    }, 1000)
    return () => clearInterval(t)
  }, [job, gameId, loadGames])

  // ---- what the board shows
  const n = game?.moves.length ?? 0
  const review = game?.review ?? null
  const current = review && ply > 0 ? review.moves[ply - 1] : null

  useScreen(!game ? null : {
    page: 'review', title: `${game.white} vs ${game.black} (${game.result}), move ${ply}`,
    fen: ply === 0 ? game.start_fen : game.moves[ply - 1].fen_after, start_fen: game.start_fen,
    moves: game.moves.slice(0, ply).map((m) => m.uci), you: game.you,
    notes: (review?.moments ?? []).map((m) => `Key moment at ply ${m.ply}: ${m.kind.replace(/_/g, ' ')}: ${m.note}`).slice(0, 8),
    link: `/review/${game.id}?ply=${ply}`,
  })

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
      if ((e.target as HTMLElement).closest('textarea, input, [role="dialog"]')) return
      if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'Home') { setPreview(null); setPly(0) }
      else if (e.key === 'End') { setPreview(null); setPly(n) }
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      else if (e.key === 'Escape') setPreview(null)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true) // capture: before tabs/switches grab the arrows
    return () => window.removeEventListener('keydown', onKey, true)
  }, [step, n])

  const goto = (p: number) => {
    setPreview(null)
    setPly(p)
    setTab('move')
  }

  const reviewing = job && job.game_id === game?.id && (job.status === 'queued' || job.status === 'running')

  return (
    <div className="flex min-h-0 flex-1">
      <GameList games={games} selected={gameId ?? null} onSelect={openGame}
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
          openGame(id)
        }} />

      {!game || !view ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          Pick a game, or press Sync.
        </div>
      ) : (
        <>
          <BoardStage
            bar={<EvalBar whiteWin={whiteWin} label={evalLabel} orientation={orientation} />}
            board={<Board fen={view.fen} orientation={orientation} lastMove={view.lastMove} shapes={view.shapes}
              check={inCheck(view.fen)}
              badge={verdicts && !preview && current && game ? { square: game.moves[ply - 1].uci.slice(2, 4) as Key, kind: reviewBadge(current) } : null} />}
            nav={<>
              <Button variant="ghost" size="icon-sm" onClick={() => { setPreview(null); setPly(0) }} title="Start (Home)"><ChevronFirst /></Button>
              <Button variant="ghost" size="icon-sm" onClick={() => step(-1)} title="Back (←)"><ChevronLeft /></Button>
              <Button variant="ghost" size="icon-sm" onClick={() => step(1)} title="Forward (→)"><ChevronRight /></Button>
              <Button variant="ghost" size="icon-sm" onClick={() => { setPreview(null); setPly(n) }} title="End (End)"><ChevronLast /></Button>
            </>}
            notice={preview && <PreviewNotice title={preview.title} onBack={() => setPreview(null)} />}
            actions={<Button variant="ghost" size="icon-sm" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip (F)"><FlipVertical2 /></Button>}
            below={review && <WinGraph curve={review.white_curve} moves={review.moves} ply={ply}
              perspective={review.user_color ?? 'white'} onSelect={goto} />}
          />

          {/* side panel: fixed header, tabs, fixed move table, one scrolling body */}
          <div className="flex min-h-0 shrink-0 p-4 pl-0">
            <SidePanel>
              <PanelSection>
                <div className="flex h-6 items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {game.white}{game.white_elo ? ` (${game.white_elo})` : ''} – {game.black}{game.black_elo ? ` (${game.black_elo})` : ''}
                  </span>
                  <Button variant="ghost" size="icon-xs" title="How to read this" onClick={() => setHelpOpen(true)}><CircleHelp /></Button>
                </div>
                <div className="text-xs text-muted-foreground">{game.result} · {game.time_class ?? game.source}</div>
              </PanelSection>
              {!review ? (
                <PanelBody>
                  <div className="font-medium">Not analysed yet</div>
                  <p className="text-sm text-muted-foreground">Takes about a minute. Saved after that.</p>
                  {reviewing ? (
                    <div className="space-y-1">
                      <Progress value={job!.total ? (100 * job!.done) / job!.total : 0} />
                      <div className="text-xs text-muted-foreground">
                        {job!.status === 'queued' ? 'Waiting for the engine…' : `Position ${job!.done} of ${job!.total}`}
                      </div>
                    </div>
                  ) : (
                    <Button onClick={async () => setJob(await api.startReview(game.id))}><Microscope /> Analyse this game</Button>
                  )}
                </PanelBody>
              ) : (
                <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="flex min-h-0 flex-1 flex-col gap-0">
                  <PanelSection className="py-1.5">
                    <TabsList className="w-full">
                      <TabsTrigger value="move">This move</TabsTrigger>
                      <TabsTrigger value="summary">Summary</TabsTrigger>
                    </TabsList>
                  </PanelSection>
                  <TabsContent value="move" className="flex min-h-0 flex-1 flex-col">
                    {/* fixed-height move table so it never jumps; the explanation fills the rest and scrolls */}
                    <div className="h-[40%] min-h-48 shrink-0 overflow-hidden border-b">
                      <MoveList moves={game.moves} review={review.moves} ply={ply} onSelect={goto} />
                    </div>
                    <PanelBody className="p-0">
                      <Explanation m={current} you={review.user_color} preview={preview} onPreview={setPreview}
                        onTryInstead={current ? () => navigate(`/explore?fen=${encodeURIComponent(current.fen_before)}`) : undefined} />
                      {/* what now, from the game position on the board (the best move is shown as a preview) */}
                      <WhatNow fen={ply === 0 ? game.start_fen : game.moves[ply - 1].fen_after} onPreview={setPreview}
                        onPlay={(uci) => setPreview({ title: 'Best move', base: ply === 0 ? game.start_fen : game.moves[ply - 1].fen_after, ucis: [uci], idx: 0 })} />
                    </PanelBody>
                  </TabsContent>
                  <TabsContent value="summary" className="flex min-h-0 flex-1 flex-col">
                    <PanelBody className="p-0"><Summary game={game} review={review} onSelect={goto} /></PanelBody>
                  </TabsContent>
                </Tabs>
              )}
            </SidePanel>
          </div>
        </>
      )}
      <Help open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  )
}
