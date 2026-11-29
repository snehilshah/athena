import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { Key } from '@lichess-org/chessground/types'
import type { DrawShape } from '@lichess-org/chessground/draw'
import { ChevronLeft, FlipVertical2, History, Lightbulb, Loader2, Play, RotateCcw, Square, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, type MoveExplanation, type OpeningNode, type Side } from '@/api'
import { inCheck, isPromotion, legalDests, playLine, sideToMove, START_FEN, uciKeys } from '@/chess'
import { Board } from '@/components/Board'
import { Explanation } from '@/components/Explanation'
import { RepertoireTable } from '@/components/RepertoireTable'
import { MoveStrip } from '@/components/SidePanel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { JUDGEMENT } from '@/judgement'
import { cn, replaceQuery } from '@/lib/utils'
import { useScreen } from '@/lib/ai'

interface Graded { ply: number; san: string; label: string; exp: MoveExplanation }
interface Practice { startLen: number; rating: number; graded: Graded[]; done: boolean; ackPly?: number }

const PRACTICE_MOVES = 10 // your moves per practice run
const RATINGS = [1100, 1300, 1500]

/** Pick a reply the way a human at that rating would: weighted by Maia's probabilities (ignores <3% moves). */
function sample(moves: { uci: string; p: number }[]): string | null {
  const pool = moves.filter((m) => m.p >= 0.03)
  const list = pool.length ? pool : moves.slice(0, 1)
  const total = list.reduce((a, m) => a + m.p, 0)
  let r = Math.random() * total
  for (const m of list) {
    r -= m.p
    if (r <= 0) return m.uci
  }
  return list[0]?.uci ?? null
}

/**
 * Openings: your repertoire built from your games (what you play, how you score, what masters and the engine say),
 * plus practice against a human-like opponent (Maia) that throws realistic deviations at you.
 * URL: /openings?color=black&moves=e2e4,c7c6
 */
export function OpeningsPage() {
  const [params] = useSearchParams()
  const [color, setColor] = useState<Side>(() => (params.get('color') === 'black' ? 'black' : 'white'))
  const [path, setPath] = useState<string[]>(() => (params.get('moves') ?? '').split(',').filter(Boolean))
  const [node, setNode] = useState<OpeningNode | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState('repertoire')
  const [orientation, setOrientation] = useState<Side>(color)
  const [rating, setRating] = useState(1100)
  const [practice, setPractice] = useState<Practice | null>(null)
  const [thinking, setThinking] = useState(false)
  const [grading, setGrading] = useState(false)
  const [syncing, setSyncing] = useState(false)

  const steps = useMemo(() => playLine(START_FEN, path), [path])
  const fen = path.length ? steps[path.length - 1]?.fen ?? START_FEN : START_FEN

  useScreen({ page: 'openings', title: `My ${color} repertoire${node?.opening ? `: ${node.opening.name}` : ''}`, fen,
    moves: path, you: color, notes: node?.insights.slice(0, 4) ?? [], spoiler_free: !!practice })
  const turn = sideToMove(fen)

  useEffect(() => {
    replaceQuery({ color, ...(path.length ? { moves: path.join(',') } : {}) })
  }, [color, path])

  useEffect(() => setOrientation(color), [color])

  // load repertoire data for the position (not during practice: no need to fetch on every move)
  useEffect(() => {
    if (practice && !practice.done) return
    const ctl = new AbortController()
    const t = setTimeout(() => {
      setLoading(true)
      api.openingNode(color, path, ctl.signal)
        .then(setNode)
        .catch((e) => { if (e.name !== 'AbortError') toast.error(e.message) })
        .finally(() => setLoading(false))
    }, 200)
    return () => { clearTimeout(t); ctl.abort() }
  }, [color, path, practice])

  const play = useCallback((uci: string) => setPath((p) => [...p, uci]), [])

  // ---- practice: grade your moves, let Maia answer
  const yourTurn = turn === color
  const inPractice = !!practice && !practice.done

  const onMove = useCallback(async (from: Key, to: Key) => {
    const uci = `${from}${to}${isPromotion(fen, from, to) ? 'q' : ''}`
    if (!inPractice) {
      play(uci)
      return
    }
    const before = fen
    const plyIndex = path.length
    setPath((p) => [...p, uci])
    setGrading(true)
    try {
      const exp = await api.explain(before, uci)
      setPractice((pr) => {
        if (!pr) return pr
        const graded = [...pr.graded, { ply: plyIndex + 1, san: exp.san, label: exp.label, exp }]
        return { ...pr, graded, done: graded.length >= PRACTICE_MOVES }
      })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setGrading(false)
    }
  }, [fen, inPractice, path.length, play])

  const last = practice?.graded[practice.graded.length - 1]
  const lastIsError = !!last && ['inaccuracy', 'mistake', 'blunder'].includes(last.exp.judgement)
  const waitingForChoice = inPractice && lastIsError && last.ply === path.length && practice?.ackPly !== last.ply

  useEffect(() => {
    if (!inPractice || yourTurn || grading || waitingForChoice) return
    let cancelled = false
    setThinking(true)
    const t = setTimeout(async () => {
      try {
        const reply = sample(await api.maia(path, practice!.rating))
        if (!cancelled && reply) setPath((p) => [...p, reply])
        if (!reply) setPractice((pr) => (pr ? { ...pr, done: true } : pr))
      } catch (e) {
        toast.error((e as Error).message)
      } finally {
        if (!cancelled) setThinking(false)
      }
    }, 450)
    return () => { cancelled = true; clearTimeout(t); setThinking(false) }
  }, [inPractice, yourTurn, grading, waitingForChoice, path, practice])

  const startPractice = () => {
    setPractice({ startLen: path.length, rating, graded: [], done: false })
    setTab('practice')
  }
  const retry = () => {
    if (!practice || !last) return
    setPath((p) => p.slice(0, last.ply - 1))
    setPractice({ ...practice, graded: practice.graded.slice(0, -1) })
  }

  const dests = useMemo(() => legalDests(fen), [fen])
  const canMove = !inPractice || (yourTurn && !grading && !thinking && !waitingForChoice)
  const movable = useMemo(
    () => (canMove ? { color: inPractice ? color : turn, dests, onMove } : undefined),
    [canMove, inPractice, color, turn, dests, onMove],
  )

  const shapes: DrawShape[] = useMemo(() => {
    if (inPractice || !node || node.fen !== fen) return []
    const usual = node.moves.find((m) => m.tags.includes('you usually play'))
    const best = node.moves.find((m) => m.engine?.rank === 1)
    const out: DrawShape[] = []
    if (best) { const [o, d] = uciKeys(best.uci); out.push({ orig: o, dest: d, brush: 'paleBlue' }) }
    if (usual && usual.uci !== best?.uci) { const [o, d] = uciKeys(usual.uci); out.push({ orig: o, dest: d, brush: 'paleGrey', modifiers: { lineWidth: 8 } }) }
    return out
  }, [inPractice, node, fen])

  const summary = practice?.graded.reduce<Record<string, number>>((acc, g) => {
    acc[g.exp.judgement] = (acc[g.exp.judgement] ?? 0) + 1
    return acc
  }, {})

  return (
    <div className="flex min-h-0 flex-1 gap-4 p-4">
      {/* board column */}
      <div className="flex min-w-0 flex-1 flex-col items-center gap-3">
        <div className="w-full max-w-[min(100%,calc(100vh-11rem))]">
          <Board fen={fen} orientation={orientation} lastMove={path.length ? uciKeys(path[path.length - 1]) : undefined}
            shapes={shapes} check={inCheck(fen)} movable={movable} />
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" disabled={inPractice || !path.length} onClick={() => setPath((p) => p.slice(0, -1))}><ChevronLeft /> Back</Button>
          <Button variant="outline" size="sm" disabled={inPractice} onClick={() => setPath([])}><RotateCcw /> Start</Button>
          <Button variant="outline" size="icon" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip"><FlipVertical2 /></Button>
        </div>
      </div>

      {/* side panel */}
      <div className="flex w-[30rem] shrink-0 flex-col gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Repertoire as</span>
          <ToggleGroup value={[color]} onValueChange={(v) => { if (v[0] && !inPractice) { setColor(v[0] as Side); setPath([]) } }}
            variant="outline" size="sm">
            <ToggleGroupItem value="white">White</ToggleGroupItem>
            <ToggleGroupItem value="black">Black</ToggleGroupItem>
          </ToggleGroup>
          {loading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </div>

        {/* line from the start */}
        <div className="shrink-0">
          <MoveStrip rows={3} className="bg-card">
            <button className="shrink-0 rounded px-1 text-xs text-muted-foreground hover:bg-accent" disabled={inPractice} onClick={() => setPath([])}>start</button>
            {steps.map((s, i) => (
              <button key={i} disabled={inPractice} onClick={() => setPath((p) => p.slice(0, i + 1))}
                ref={i === steps.length - 1 ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                className={cn('shrink-0 rounded px-1 hover:bg-accent', i === steps.length - 1 && 'bg-primary/20 font-semibold')}>
                {s.label && <span className="text-muted-foreground">{s.label}</span>}{s.san}
              </button>
            ))}
          </MoveStrip>
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="flex min-h-0 flex-1 flex-col">
          <TabsList className="w-full">
            <TabsTrigger value="repertoire">Your repertoire</TabsTrigger>
            <TabsTrigger value="practice">Practice</TabsTrigger>
          </TabsList>

          <TabsContent value="repertoire" className="min-h-0 flex-1">
            <ScrollArea className="h-full rounded-lg border bg-card">
              {node ? (
                <div className="space-y-3 p-3">
                  <div>
                    <div className="font-medium">{node.opening ? node.opening.name : path.length ? 'Unnamed position' : 'Starting position'}
                      {node.opening && <span className="ml-1 text-xs text-muted-foreground">{node.opening.eco}</span>}</div>
                    <div className="text-xs text-muted-foreground">
                      {node.reached ? <>You reached this in <b className="text-foreground">{node.reached.games}</b> of your {node.total_games} games and scored <b className="text-foreground">{node.reached.score}%</b>.</>
                        : <>You haven't reached this position in your games.</>}
                      {node.eval && <> Engine: <span className="font-mono">{node.eval}</span>.</>}
                    </div>
                  </div>

                  {node.insights.map((t, i) => (
                    <div key={i} className="flex gap-2 rounded-md bg-primary/10 p-2.5 text-sm leading-relaxed">
                      <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" /> <span>{t}</span>
                    </div>
                  ))}

                  <div className="text-xs font-medium text-muted-foreground">
                    {node.your_turn ? 'Your options here' : "Your opponent's options here"} — click a move to follow it
                  </div>
                  <RepertoireTable node={node} onPlay={play} />
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Blue arrow = engine's choice, grey = what you usually play. Masters = over-the-board games of 2200+
                    players. {!node.band_available && 'To also see what players at your rating play, add a free Lichess token (ask me how).'}
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={startPractice}><Play /> Practice from here</Button>
                    <Button size="sm" variant="outline" disabled={syncing}
                      title="Import older chess.com games so the repertoire covers more of your history"
                      onClick={async () => {
                        setSyncing(true)
                        try {
                          const r = await api.syncMonths(36)
                          toast.success(r.added ? `${r.added} older game(s) imported` : 'All games already imported')
                          setPath((p) => [...p])
                        } finally { setSyncing(false) }
                      }}>
                      <History /> Import 3 years of games
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="p-4 text-sm text-muted-foreground">Loading…</p>
              )}
            </ScrollArea>
          </TabsContent>

          <TabsContent value="practice" className="flex min-h-0 flex-1 flex-col gap-3">
            {!practice ? (
              <div className="space-y-3 rounded-lg border bg-card p-4 text-sm">
                <p>
                  You play <b>{color}</b> from the position on the board. Your opponent is <b>Maia</b>, an engine trained
                  to move like a human of the chosen rating, so you face the deviations real opponents play, not just
                  the main line. Each of your moves is graded: anything within 5% of the best move counts as good.
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Opponent rating</span>
                  <ToggleGroup value={[String(rating)]} onValueChange={(v) => v[0] && setRating(Number(v[0]))} variant="outline" size="sm">
                    {RATINGS.map((r) => <ToggleGroupItem key={r} value={String(r)}>{r}</ToggleGroupItem>)}
                  </ToggleGroup>
                </div>
                <Button onClick={startPractice}><Play /> Start practice ({PRACTICE_MOVES} moves)</Button>
              </div>
            ) : (
              <>
                <div className="shrink-0 space-y-2 rounded-lg border bg-card p-3">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-medium">vs Maia {practice.rating}</span>
                    <span className="text-muted-foreground">· {practice.graded.length}/{PRACTICE_MOVES} moves</span>
                    {(thinking || grading) && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {practice.done ? 'Finished' : waitingForChoice ? 'Retry or continue' : yourTurn ? 'Your move' : 'Opponent thinking…'}
                    </span>
                  </div>
                  {/* single fixed row: your graded moves (scrolls sideways) */}
                  <MoveStrip rows={2}>
                    {practice.graded.length === 0 && <span className="font-sans text-xs text-muted-foreground">Your graded moves appear here.</span>}
                    {practice.graded.map((g, i) => (
                      <Badge key={i} variant="outline" className="shrink-0 font-mono" style={{ color: JUDGEMENT[g.exp.judgement].color }}
                        ref={i === practice.graded.length - 1 ? (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' }) : undefined}>
                        {g.label}{g.san}
                      </Badge>
                    ))}
                  </MoveStrip>
                  {/* fixed action row: buttons are disabled, never added or removed */}
                  <div className="flex h-8 items-center gap-2">
                    {practice.done ? (
                      <>
                        <Button size="sm" onClick={() => { setPath((p) => p.slice(0, practice.startLen)); setPractice({ ...practice, graded: [], done: false }) }}>
                          <RotateCcw /> Again
                        </Button>
                        <span className="min-w-0 flex-1 truncate text-xs">
                          {summary && Object.entries(summary).map(([j, n]) => `${n} ${JUDGEMENT[j as keyof typeof JUDGEMENT].label.toLowerCase()}`).join(' · ')}
                        </span>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant={waitingForChoice ? 'default' : 'outline'} disabled={!waitingForChoice} onClick={retry}>
                          <Undo2 /> Retry
                        </Button>
                        <Button size="sm" variant="outline" disabled={!waitingForChoice}
                          onClick={() => setPractice({ ...practice, ackPly: last!.ply })}>
                          Continue anyway
                        </Button>
                      </>
                    )}
                    <Button size="sm" variant="outline" className="ml-auto" onClick={() => { setPractice(null); setTab('repertoire') }}><Square /> Stop</Button>
                  </div>
                </div>
                <ScrollArea className="min-h-0 flex-1 rounded-lg border bg-card">
                  <Explanation m={last?.exp ?? null} you={null} preview={null} onPreview={() => {}}
                    emptyText="Make your move on the board. Athena grades it here." />
                </ScrollArea>
              </>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
