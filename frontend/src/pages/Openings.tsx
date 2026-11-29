import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { Key } from '@lichess-org/chessground/types'
import type { DrawShape } from '@lichess-org/chessground/draw'
import { CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, CircleX, FlipVertical2, Loader2, Play, RotateCcw, Search, Square, Undo2, X, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { api, type MoveExplanation, type MyOpening, type OpeningNode, type OpeningPlan, type OpeningWhy, type Side } from '@/api'
import { inCheck, isPromotion, legalDests, playLine, sideToMove, START_FEN, uciKeys } from '@/chess'
import { Board } from '@/components/Board'
import { EvalBar } from '@/components/EvalBar'
import { judgeBadge, reviewBadge } from '@/components/MoveBadge'
import { type MoveSource, RepertoireTable, ScoreText, SOURCES } from '@/components/RepertoireTable'
import { MoveStrip, PanelBody, PanelFooter, PanelSection, SidePanel } from '@/components/SidePanel'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { JUDGEMENT } from '@/judgement'
import { useScreen } from '@/lib/ai'
import { cn, replaceQuery } from '@/lib/utils'
import { BoardStage } from '@/components/BoardStage'
import { useBoardStyle } from '@/lib/boardStyle'
import { FAMOUS } from '@/lib/famous'
import { Fig, FigText } from '@/components/San'

interface Graded { ply: number; san: string; label: string; exp: MoveExplanation }
interface Practice { startLen: number; rating: number; graded: Graded[]; done: boolean; ackPly?: number }

const PRACTICE_MOVES = 10
const RATINGS = [1100, 1300, 1500]
const OFTEN = 10 // openings with fewer games go under "Less often"
const GUIDE_KEY = 'athena.openings.guide.hidden'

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

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/**
 * Openings: pick one of your openings, follow your games move by move, practise from any position.
 * URL: /openings?color=black&moves=e2e4,c7c6
 */
export function OpeningsPage() {
  const [params] = useSearchParams()
  const [mine, setMine] = useState<MyOpening[]>([])
  const [color, setColor] = useState<Side>(() => (params.get('color') === 'black' ? 'black' : 'white'))
  const [path, setPath] = useState<string[]>(() => (params.get('moves') ?? '').split(',').filter(Boolean))
  const [node, setNode] = useState<OpeningNode | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState('moves')
  const [orientation, setOrientation] = useState<Side>(() => (params.get('side') === 'black' ? 'black' : params.get('side') === 'white' ? 'white' : null) ?? color)
  const [rating, setRating] = useState(1100)
  const [practice, setPractice] = useState<Practice | null>(null)
  const [thinking, setThinking] = useState(false)
  const [grading, setGrading] = useState(false)
  const [guide, setGuide] = useState(() => localStorage.getItem(GUIDE_KEY) !== '1')
  const [base, setBase] = useState<string[]>(() => (params.get('moves') ?? '').split(',').filter(Boolean)) // where Restart goes

  useEffect(() => { api.myOpenings().then(setMine).catch((e) => toast.error(e.message)) }, [])

  // ← / → step through the line without losing it: `view` is how many moves are shown (null = all)
  const [view, setView] = useState<number | null>(null)
  const cursor = view === null ? path.length : Math.min(view, path.length)
  const atEnd = cursor === path.length
  const shown = useMemo(() => path.slice(0, cursor), [path, cursor])
  const steps = useMemo(() => playLine(START_FEN, path), [path])
  const { verdicts } = useBoardStyle()
  const fen = cursor ? steps[cursor - 1]?.fen ?? START_FEN : START_FEN
  const turn = sideToMove(fen)
  // the opening from the list you're in (deepest entry that the current line starts with)
  const current = useMemo(() => mine.filter((o) => o.color === color && same(shown.slice(0, o.moves.length), o.moves))
    .sort((a, b) => b.moves.length - a.moves.length)[0] ?? null, [mine, color, shown])

  useScreen({ page: 'openings', title: `My ${color} openings${node?.opening ? `: ${node.opening.name}` : ''}`, fen,
    moves: shown, you: color, notes: node?.insights ?? [], spoiler_free: !!practice && !practice.done })

  useEffect(() => {
    replaceQuery({ color, ...(shown.length ? { moves: shown.join(',') } : {}), ...(orientation !== color ? { side: orientation } : {}) })
  }, [color, shown, orientation])

  const choose = (c: Side, moves: string[]) => {
    if (practice && !practice.done) return
    setPractice(null)
    setColor(c)
    setOrientation(c)
    setPath(moves)
    setBase(moves)
    setView(null)
    setTab('moves')
  }

  // repertoire data for the position (not during practice)
  useEffect(() => {
    if (practice && !practice.done) return
    const ctl = new AbortController()
    const t = setTimeout(() => {
      setLoading(true)
      api.openingNode(color, shown, ctl.signal)
        .then(setNode)
        .catch((e) => { if (e.name !== 'AbortError') toast.error(e.message) })
        .finally(() => setLoading(false))
    }, 200)
    return () => { clearTimeout(t); ctl.abort() }
  }, [color, shown, practice])

  // play a move at the shown position: follows the line if it's the next move, else branches off
  // why the best move is best (and what's wrong with your usual one), once the position's data is in
  const [why, setWhy] = useState<OpeningWhy | null>(null)
  useEffect(() => {
    setWhy(null)
    if (!node || node.fen !== fen || (practice && !practice.done)) return
    const usual = node.your_turn ? node.moves.find((m) => m.tags.includes('you usually play'))?.uci ?? null : null
    const ctl = new AbortController()
    api.openingWhy(shown, usual, ctl.signal).then(setWhy).catch(() => {})
    return () => ctl.abort()
  }, [node, fen, shown, practice])

  // the plan for this opening (only while the Plan tab is open)
  const planKey = `${color}|${shown.join(',')}`
  const [planHit, setPlanHit] = useState<{ key: string; plan: OpeningPlan } | null>(null)
  const plan = planHit?.key === planKey ? planHit.plan : null
  useEffect(() => {
    if (tab !== 'plan') return
    const ctl = new AbortController()
    const t = setTimeout(() => api.openingPlan(color, shown, ctl.signal)
      .then((p) => setPlanHit({ key: planKey, plan: p })).catch(() => {}), 200)
    return () => { clearTimeout(t); ctl.abort() }
  }, [tab, planKey, color, shown])

  const play = useCallback((uci: string) => {
    setPath((p) => (p[cursor] === uci ? p : [...p.slice(0, cursor), uci]))
    setView(cursor + 1 >= path.length && path[cursor] !== uci ? null : cursor + 1)
  }, [cursor, path])

  // ---- practice: grade your moves, a human-like opponent (Maia) answers
  const yourTurn = turn === color
  const inPractice = !!practice && !practice.done

  // browsing: check the move you're looking at, for its best/good/mistake mark on the board (cached per move)
  const expKey = cursor ? `${cursor > 1 ? steps[cursor - 2].fen : START_FEN}|${path[cursor - 1]}` : ''
  const [moveExp, setMoveExp] = useState<{ key: string; exp: MoveExplanation } | null>(null)
  const expCache = useRef(new Map<string, MoveExplanation>())
  useEffect(() => {
    if (inPractice || !expKey || !verdicts) return
    const hit = expCache.current.get(expKey)
    if (hit) { setMoveExp({ key: expKey, exp: hit }); return }
    const [before, uci] = expKey.split('|')
    const ctl = new AbortController()
    const t = setTimeout(() => api.explain(before, uci, ctl.signal)
      .then((exp) => { expCache.current.set(expKey, exp); setMoveExp({ key: expKey, exp }) }).catch(() => {}), 250)
    return () => { clearTimeout(t); ctl.abort() }
  }, [inPractice, expKey, verdicts])

  const onMove = useCallback(async (from: Key, to: Key) => {
    const uci = `${from}${to}${isPromotion(fen, from, to) ? 'q' : ''}`
    if (!inPractice) { play(uci); return }
    const before = fen
    const plyIndex = path.length
    setPath((p) => [...p, uci])
    setView(null)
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('textarea, input, [role="dialog"]')) return
      if (e.key === 'ArrowLeft') setView(Math.max(0, cursor - 1))
      else if (e.key === 'ArrowRight') setView(cursor + 1 >= path.length ? null : cursor + 1)
      else if (e.key === 'Home') setView(0)
      else if (e.key === 'End') setView(null)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true) // capture: before tabs/switches grab the arrows
    return () => window.removeEventListener('keydown', onKey, true)
  }, [cursor, path.length])

  const startPractice = () => {
    setPath(shown)
    setView(null)
    setPractice({ startLen: cursor, rating, graded: [], done: false })
    setTab('practice')
  }
  const retry = () => {
    if (!practice || !last) return
    setPath((p) => p.slice(0, last.ply - 1))
    setView(null)
    setPractice({ ...practice, graded: practice.graded.slice(0, -1) })
  }
  const stop = () => { setPractice(null); setTab('moves') }

  const dests = useMemo(() => legalDests(fen), [fen])
  const canMove = !inPractice || (atEnd && yourTurn && !grading && !thinking && !waitingForChoice)
  const movable = useMemo(() => (canMove ? { color: inPractice ? color : turn, dests, onMove } : undefined),
    [canMove, inPractice, color, turn, dests, onMove])

  // which list of moves you want to see; nothing about your own games unless you pick it
  const [source, setSourceState] = useState<MoveSource>(() => (localStorage.getItem('opening-source') as MoveSource | null) ?? 'engine')
  const setSource = (v: MoveSource) => { setSourceState(v); localStorage.setItem('opening-source', v) }

  // arrows: green = engine's best; grey = your usual move (only when looking at your games)
  const shapes: DrawShape[] = useMemo(() => {
    if (inPractice || !node || node.fen !== fen) return []
    const usual = node.moves.find((m) => m.tags.includes('you usually play'))
    const best = node.moves.find((m) => m.engine?.rank === 1)
    const out: DrawShape[] = []
    if (best) { const [o, d] = uciKeys(best.uci); out.push({ orig: o, dest: d, brush: 'green' }) }
    if (source === 'mine' && usual && usual.uci !== best?.uci) { const [o, d] = uciKeys(usual.uci); out.push({ orig: o, dest: d, brush: 'paleGrey', modifiers: { lineWidth: 8 } }) }
    return out
  }, [inPractice, node, fen, source])

  // eval bar: the position's eval while browsing; in practice, the eval after your last graded move
  const lastGraded = practice?.graded.filter((g) => g.ply <= cursor).at(-1)
  const nodeFresh = node && node.fen === fen && !inPractice
  const barWin = nodeFresh && node.white_win !== null ? node.white_win
    : lastGraded ? (lastGraded.exp.color === 'white' ? lastGraded.exp.win_after : 100 - lastGraded.exp.win_after) : null
  // explain's eval is from the mover's side; the bar shows White's
  const flip = (e: string) => (e.startsWith('#-') ? `#${e.slice(2)}` : e.startsWith('#') ? `#-${e.slice(1)}` : e.startsWith('-') ? e.slice(1) : `-${e.replace(/^\+/, '')}`)
  const barLabel = (nodeFresh ? node.eval ?? ''
    : lastGraded ? (lastGraded.exp.color === 'white' ? lastGraded.exp.eval_after : flip(lastGraded.exp.eval_after)) : '').replace(/^\+/, '')
  const hideGuide = () => { setGuide(false); localStorage.setItem(GUIDE_KEY, '1') }
  const title = node?.opening?.name ?? node?.came_from?.name ?? (cursor ? 'Your own line' : 'Starting position')

  return (
    <div className="flex min-h-0 flex-1">
      <OpeningList mine={mine} color={color} current={current} base={base} onChoose={choose} locked={inPractice} />

      <BoardStage
        bar={<EvalBar whiteWin={barWin} label={barLabel} orientation={orientation} />}
        board={
          <Board fen={fen} orientation={orientation} lastMove={cursor ? uciKeys(path[cursor - 1]) : undefined}
            badge={(() => {
              if (!cursor) return null
              const square = path[cursor - 1].slice(2, 4) as Key
              const g = practice?.graded.find((x) => x.ply === cursor)
              if (g) return { square, kind: judgeBadge(g.exp.judgement) }
              if (inPractice) return grading && cursor === path.length ? { square, kind: 'loading' as const } : null
              if (!verdicts) return null
              return { square, kind: moveExp?.key === expKey ? reviewBadge(moveExp.exp) : 'loading' as const }
            })()}
            shapes={shapes} check={inCheck(fen)} movable={movable} />
        }
        nav={<>
          <Button variant="ghost" size="icon-sm" title="Back (←)" disabled={cursor === 0} onClick={() => setView(cursor - 1)}><ChevronLeft /></Button>
          <Button variant="ghost" size="icon-sm" title="Forward (→)" disabled={atEnd} onClick={() => setView(cursor + 1 >= path.length ? null : cursor + 1)}><ChevronRight /></Button>
        </>}
        actions={<>
          <Button variant="ghost" size="sm" disabled={inPractice} onClick={() => { setPath(base); setView(null) }}
            title="Back to where this opening starts"><RotateCcw /> Restart</Button>
          <Button variant="ghost" size="icon-sm" title="Flip the board"
            onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}><FlipVertical2 /></Button>
        </>}
        below={
          <MoveStrip>
            <button className="shrink-0 rounded px-1 font-sans text-xs text-muted-foreground hover:bg-accent" onClick={() => setView(0)}>start</button>
            {steps.map((s, i) => (
              <button key={i} onClick={() => setView(i + 1 >= path.length ? null : i + 1)}
                ref={i === cursor - 1 ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                className={cn('shrink-0 rounded px-1 hover:bg-accent', i === cursor - 1 && 'bg-primary/20 font-semibold', i >= cursor && 'opacity-50')}>
                {s.label && <span className="text-muted-foreground">{s.label}</span>}<Fig san={s.san} side={s.side} />
              </button>
            ))}
          </MoveStrip>
        }
      />

      {/* side panel */}
      <div className="flex min-h-0 shrink-0 p-4 pl-0">
        <SidePanel>
          <PanelSection className="h-[4.25rem]">
            <div className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium" title={title}>{title}</span>
              {loading && <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
              <Button variant="ghost" size="icon-xs" title="How this page works" onClick={() => setGuide((g) => !g)}><CircleHelp /></Button>
            </div>
            <div className="mt-1 truncate text-xs text-muted-foreground">
              You play <button className="font-semibold text-foreground underline decoration-dotted underline-offset-2 hover:text-primary disabled:no-underline"
                disabled={inPractice} title="Switch sides"
                onClick={() => { setColor(color === 'white' ? 'black' : 'white'); setOrientation(color === 'white' ? 'black' : 'white') }}>{color}</button>
              {' '}· {node?.your_turn === false ? 'their move' : 'your move'}
              {!node?.opening && node?.came_from?.left_at && <> · left it at <span className="font-mono">{node.came_from.left_at}</span></>}
            </div>
          </PanelSection>

          <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="flex min-h-0 flex-1 flex-col gap-0">
            <PanelSection className="py-1.5">
              <TabsList className="w-full">
                <TabsTrigger value="moves" disabled={inPractice}>Moves</TabsTrigger>
                <TabsTrigger value="plan" disabled={inPractice}>Plan</TabsTrigger>
                <TabsTrigger value="practice">Practice</TabsTrigger>
              </TabsList>
            </PanelSection>

            <TabsContent value="moves" className="flex min-h-0 flex-1 flex-col">
              <PanelBody>
                {guide && <Guide onClose={hideGuide} />}
                <BestMove why={why} yours={!!node?.your_turn} white={turn === 'white'} showUsual={source === 'mine'} onPlay={play}
                  onShow={(ucis) => { setPath([...path.slice(0, cursor), ...ucis]); setView(cursor + 2) }} />
                <ToggleGroup value={[source]} onValueChange={(v) => v[0] && setSource(v[0] as MoveSource)} variant="outline" size="sm" className="w-full">
                  {SOURCES.map((x) => <ToggleGroupItem key={x.id} value={x.id} title={x.title} className="flex-1">{x.label}</ToggleGroupItem>)}
                </ToggleGroup>
                {node ? <RepertoireTable node={node} source={source} onPlay={play} /> : <p className="text-sm text-muted-foreground">Loading…</p>}
                {node && source === 'mine' && (
                  <p className="text-xs text-muted-foreground">
                    {node.reached ? <>You reached this in {node.reached.games} games · score <ScoreText score={node.reached.score} /></>
                      : 'You haven\'t reached this in your games.'}
                  </p>
                )}
              </PanelBody>
            </TabsContent>

            <TabsContent value="plan" className="flex min-h-0 flex-1 flex-col">
              <PanelBody>
                <PlanView plan={plan} color={color}
                  onShow={(ucis, i) => { setPath([...path.slice(0, cursor), ...ucis]); setView(cursor + i + 1) }} />
              </PanelBody>
            </TabsContent>

            <TabsContent value="practice" className="flex min-h-0 flex-1 flex-col">
              <PanelBody>
                {!practice ? (
                  <div className="space-y-3 text-sm">
                    <p>Play from this position. The opponent moves like a real player. Each of your moves gets graded.</p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Opponent rating</span>
                      <ToggleGroup value={[String(rating)]} onValueChange={(v) => v[0] && setRating(Number(v[0]))} variant="outline" size="sm">
                        {RATINGS.map((r) => <ToggleGroupItem key={r} value={String(r)}>{r}</ToggleGroupItem>)}
                      </ToggleGroup>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-medium">Move {Math.min(practice.graded.length + (practice.done ? 0 : 1), PRACTICE_MOVES)} of {PRACTICE_MOVES}</span>
                      {(thinking || grading) && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {practice.done ? 'Finished' : waitingForChoice ? 'Retry?' : yourTurn ? 'Your move' : 'Opponent…'}
                      </span>
                    </div>
                    <MoveStrip rows={2}>
                      {practice.graded.map((g, i) => (
                        <span key={i} className="shrink-0 rounded px-1" style={{ color: JUDGEMENT[g.exp.judgement].color }}
                          ref={i === practice.graded.length - 1 ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}>
                          {g.label}<Fig san={g.san} side={g.exp.color} />
                        </span>
                      ))}
                    </MoveStrip>
                    {last && <PracticeVerdict g={last} />}
                    {practice.done && <PracticeSummary graded={practice.graded} />}
                  </>
                )}
              </PanelBody>
            </TabsContent>
          </Tabs>

          <PanelFooter className="flex-nowrap">
            {!practice ? (
              <Button size="sm" onClick={startPractice}><Play /> Practise from here</Button>
            ) : practice.done ? (
              <Button size="sm" onClick={() => { setPath((p) => p.slice(0, practice.startLen)); setView(null); setPractice({ ...practice, graded: [], done: false }) }}>
                <RotateCcw /> Again
              </Button>
            ) : (
              <>
                <Button size="sm" variant={waitingForChoice ? 'default' : 'outline'} disabled={!waitingForChoice} onClick={retry}><Undo2 /> Retry</Button>
                <Button size="sm" variant="outline" disabled={!waitingForChoice} onClick={() => setPractice({ ...practice, ackPly: last!.ply })}>Keep going</Button>
              </>
            )}
            <Button size="sm" variant="outline" className="ml-auto" disabled={!practice} onClick={stop}><Square /> Stop</Button>
          </PanelFooter>
        </SidePanel>
      </div>
    </div>
  )
}

/** The move to learn here, and why, in a few words. Your usual move gets one line if it's worse. */
function BestMove({ why, yours, white, showUsual, onPlay, onShow }: {
  why: OpeningWhy | null; yours: boolean; white: boolean; showUsual: boolean; onPlay: (uci: string) => void; onShow: (ucis: string[]) => void
}) {
  const me = white ? 'white' as const : 'black' as const
  const them = white ? 'black' as const : 'white' as const
  if (!why) {
    return <div className="flex h-16 items-center gap-2 rounded-md bg-muted/40 px-3 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Best move…</div>
  }
  if (!why.best) return null
  return (
    <div className="space-y-2 rounded-md bg-muted/40 p-3 text-sm">
      <div className="flex items-center gap-2">
        <Zap className="size-4 text-judge-best" />
        <span>{yours ? 'Best move' : 'Their best move'}:</span>
        <button className="rounded px-1 font-mono font-semibold text-judge-best hover:bg-accent" onClick={() => onPlay(why.best!.uci)}><Fig san={why.best.san} side={me} /></button>
      </div>
      {why.best.why.length > 0 && (
        <ul className="space-y-0.5 pl-6 text-muted-foreground">{why.best.why.map((r, i) => <li key={i}><FigText text={r} side={me} /></li>)}</ul>
      )}
      {why.best.what_if.length > 0 && (
        <div className="space-y-2 border-t pt-2">
          <div className="text-xs font-medium text-muted-foreground">What if they…</div>
          {why.best.what_if.map((w) => {
            const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1)
            return (
              <button key={w.reply_uci} title="Show it on the board"
                onClick={() => onShow([why.best!.uci, w.reply_uci, ...w.line])}
                className="block w-full space-y-0.5 rounded-md px-2 py-1 text-left hover:bg-accent">
                <div>
                  <b className="font-mono">{white ? '…' : ''}<Fig san={w.reply} side={them} /></b>
                  {w.does && <span className="text-muted-foreground"> <FigText text={lower(w.does).replace(/\.$/, '')} side={them} /></span>}
                </div>
                <div className="flex gap-1.5">
                  <span className={w.ok ? 'text-judge-best' : 'text-judge-mistake'}>→</span>
                  <span><b className="font-mono"><Fig san={w.answer} side={me} /></b>{w.why.length > 0 && <span className="text-muted-foreground"> <FigText text={w.why.map((t) => lower(t).replace(/\.$/, '')).join(' and ')} side={me} /></span>}</span>
                </div>
              </button>
            )
          })}
        </div>
      )}
      {showUsual && why.usual && why.usual.loss >= 3 && (
        <div className="flex items-start gap-2 border-t pt-2">
          <CircleX className="mt-0.5 size-4 shrink-0 text-judge-mistake" />
          <span>You usually play <b className="font-mono"><Fig san={why.usual.san} side={me} /></b>{why.usual.why[0] ? <>. {why.usual.why[0]}</> : '. It\'s weaker.'}</span>
        </div>
      )}
      {showUsual && why.usual && why.usual.loss < 3 && (
        <div className="flex items-center gap-2 border-t pt-2">
          <CheckCircle2 className="size-4 text-judge-best" /> <span>Your usual <b className="font-mono"><Fig san={why.usual.san} side={me} /></b> is fine too.</span>
        </div>
      )}
    </div>
  )
}

/** What each side aims for (written per opening), then how strong players usually go on from here. */
function PlanView({ plan, color, onShow }: { plan: OpeningPlan | null; color: Side; onShow: (ucis: string[], i: number) => void }) {
  if (!plan) return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Plan…</div>
  const them: Side = color === 'white' ? 'black' : 'white'
  const ideas = (side: Side) => (side === 'white' ? plan.white : plan.black)
  const yourMoves = plan.line.filter((s) => s.side === color)
  const block = (side: Side, title: string) => ideas(side).length > 0 && (
    <div className="space-y-1">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      <ul className="list-disc space-y-1 pl-5 text-sm">{ideas(side).map((t, i) => <li key={i}><FigText text={t} side={side} /></li>)}</ul>
    </div>
  )
  return (
    <div className="space-y-4">
      {plan.plan_for ? (
        <>
          {plan.plan_for !== plan.opening && <div className="text-sm font-medium">{plan.plan_for}</div>}
          {block(color, `You (${color})`)}
          {block(them, `They (${them})`)}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{plan.opening ? `No plan written for ${plan.opening} yet.` : 'No opening name here yet.'}</p>
      )}
      {plan.line.length > 0 && (
        <div className="space-y-2 rounded-md bg-muted/40 p-3">
          <div className="text-xs font-medium text-muted-foreground">Strong players usually go on</div>
          <div className="flex flex-wrap gap-x-0.5 gap-y-1 font-mono text-sm">
            {plan.line.map((s, i) => (
              <button key={i} title="Show it on the board" onClick={() => onShow(plan.line.map((x) => x.uci), i)}
                className="rounded px-1 hover:bg-accent">
                {s.label && <span className="text-muted-foreground">{s.label}</span>}<Fig san={s.san} side={s.side} />
              </button>
            ))}
          </div>
          {yourMoves.length > 0 && (
            <div className="text-sm"><span className="text-muted-foreground">Your moves: </span>
              <span className="font-mono">{yourMoves.map((s, i) => <span key={i}>{i > 0 && <span className="text-muted-foreground"> · </span>}<Fig san={s.san} side={color} /></span>)}</span>
            </div>
          )}
        </div>
      )}
      {!plan.elite_available && <p className="text-xs text-muted-foreground">Run <span className="font-mono">./athena elite</span> to add strong players' moves.</p>}
    </div>
  )
}

/** Three steps, shown on the first visit; the ? button brings it back. */
function Guide({ onClose }: { onClose: () => void }) {
  return (
    <div className="relative rounded-md border border-dashed p-3 pr-8 text-sm">
      <Button variant="ghost" size="icon-xs" className="absolute top-1.5 right-1.5" title="Hide" onClick={onClose}><X /></Button>
      <ol className="list-decimal space-y-1 pl-4">
        <li>Pick an opening on the left, or search for a new one.</li>
        <li>Click a move to play it.</li>
        <li>Press <b>Practise from here</b> to play it.</li>
      </ol>
    </div>
  )
}

/** One practice move: good or not, and the one thing to know. */
function PracticeVerdict({ g }: { g: Graded }) {
  const j = JUDGEMENT[g.exp.judgement]
  const bad = ['inaccuracy', 'mistake', 'blunder'].includes(g.exp.judgement)
  // one plain reason: what goes wrong, else what the better move does
  const why = (g.exp.punish_reasons ?? g.exp.reasons).find((r) => !r.startsWith('Eval ') && !r.endsWith(':'))
    ?? g.exp.reasons.find((r) => r.startsWith('What '))?.replace(/^What (\S+) does: /, '$1: ')
  return (
    <div className="space-y-1 rounded-md bg-muted/40 p-3 text-sm">
      <div className="flex items-center gap-2">
        {bad ? <CircleX className="size-4" style={{ color: j.color }} /> : <CheckCircle2 className="size-4" style={{ color: j.color }} />}
        <span><b className="font-mono">{g.label}<Fig san={g.san} side={g.exp.color} /></b> <span style={{ color: j.color }}>{j.label.toLowerCase()}</span></span>
      </div>
      {bad && g.exp.best && <div>Better: <b className="font-mono text-judge-best">{g.exp.best}</b></div>}
      {bad && why && <div className="text-muted-foreground">{why}</div>}
    </div>
  )
}

function PracticeSummary({ graded }: { graded: Graded[] }) {
  const good = graded.filter((g) => !['inaccuracy', 'mistake', 'blunder'].includes(g.exp.judgement)).length
  return <div className="text-sm"><b>{good}</b> of {graded.length} moves good.</div>
}

/** Left column: your openings, most played first, by colour. */
function OpeningList({ mine, color, current, base, onChoose, locked }: {
  mine: MyOpening[]; color: Side; current: MyOpening | null; base: string[]; onChoose: (c: Side, moves: string[]) => void; locked: boolean
}) {
  const fromStart = base.length === 0
  const [list, setList] = useState(() => localStorage.getItem('openings-list') ?? 'yours')
  const pickList = (v: string) => { setList(v); localStorage.setItem('openings-list', v) }
  const [q, setQ] = useState('')
  const [results, setResults] = useState<{ name: string; moves: string[]; color: Side }[]>([])
  useEffect(() => {
    if (!q.trim()) return
    const ctl = new AbortController()
    const t = setTimeout(() => api.openingSearch(q, ctl.signal).then(setResults).catch(() => {}), 150)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q])
  const item = (o: MyOpening) => (
    <li key={`${o.color}:${o.name}`}>
      <button disabled={locked} onClick={() => onChoose(o.color, o.moves)}
        className={cn('flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
          current === o && 'bg-accent')}>
        <span className="min-w-0 flex-1 truncate">{o.name}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{o.games}</span>
        <span className="w-9 text-right text-xs tabular-nums"><ScoreText score={o.score} /></span>
      </button>
    </li>
  )
  const side = (c: Side) => {
    const list = mine.filter((o) => o.color === c)
    const often = list.filter((o) => o.games >= OFTEN)
    const rest = list.filter((o) => o.games < OFTEN)
    return (
      <section key={c}>
        <div className="flex items-center px-3 pb-1 text-xs font-medium text-muted-foreground">
          <span className="flex-1">As {c}</span><span>games · score</span>
        </div>
        <ul className="space-y-0.5">
          <li>
            <button disabled={locked} onClick={() => onChoose(c, [])}
              className={cn('w-full rounded-md px-3 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent disabled:opacity-50',
                color === c && !current && fromStart && 'bg-accent')}>
              Starting position
            </button>
          </li>
          {often.map(item)}
        </ul>
        {rest.length > 0 && (
          <Collapsible>
            <CollapsibleTrigger render={<Button variant="ghost" size="xs" className="group mt-0.5 w-full justify-start text-muted-foreground" />}>
              <ChevronDown className="transition-transform group-data-[panel-open]:rotate-180" /> Less often ({rest.length})
            </CollapsibleTrigger>
            <CollapsibleContent><ul className="space-y-0.5">{rest.map(item)}</ul></CollapsibleContent>
          </Collapsible>
        )}
      </section>
    )
  }
  return (
    <aside className="flex w-72 shrink-0 flex-col border-r">
      <div className="shrink-0 border-b p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find any opening, e.g. Berlin" className="h-8 pl-8"
            onKeyDown={(e) => { if (e.key === 'Escape') setQ('') }} />
        </div>
        {!q.trim() && (
          <Tabs value={list} onValueChange={(v) => pickList(String(v))} className="mt-2">
            <TabsList className="w-full">
              <TabsTrigger value="yours">Yours</TabsTrigger>
              <TabsTrigger value="famous">Famous</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {q.trim() ? (
          <ul className="space-y-0.5 p-3">
            {results.map((r) => (
              <li key={r.name}>
                <button disabled={locked} onClick={() => { onChoose(r.color, r.moves); setQ('') }}
                  className="w-full rounded-md px-3 py-1.5 text-left text-sm hover:bg-accent disabled:opacity-50">
                  <div className="truncate" title={r.name}>{r.name}</div>
                  <div className="text-xs text-muted-foreground">as {r.color}</div>
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">No opening by that name.</li>}
          </ul>
        ) : (
          <div className="space-y-4 p-3">
            {list === 'yours' ? <>{side('white')}{side('black')}</> : (['white', 'black'] as const).map((c) => (
              <section key={c}>
                <div className="px-3 pb-1 text-xs font-medium text-muted-foreground">As {c}</div>
                <ul className="space-y-0.5">
                  {FAMOUS.filter((f) => f.color === c).map((f) => (
                    <li key={f.name}>
                      <button disabled={locked} onClick={() => onChoose(f.color, f.moves)}
                        className={cn('w-full rounded-md px-3 py-1.5 text-left hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
                          color === c && base.join() === f.moves.join() && 'bg-accent')}>
                        <div className="truncate text-sm">{f.name}</div>
                        <div className="truncate font-mono text-xs text-muted-foreground">{f.line}</div>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </ScrollArea>
    </aside>
  )
}
