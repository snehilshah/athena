import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import {
  CheckCircle2, ChevronLeft, ChevronRight, CircleX, Eye, FlaskConical, Lightbulb, Loader2, Microscope, RotateCcw,
  ScanSearch, Shuffle, SkipForward, Square, Target, Trophy, Undo2, X,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, type Analysis, type MoveExplanation, type Puzzle, type Side, type TacticsMode, type TacticsOverview } from '@/api'
import { inCheck, isCheckmate, isPromotion, legalDests, playLine, sideToMove, uciKeys } from '@/chess'
import { Board } from '@/components/Board'
import type { BadgeKind } from '@/components/MoveBadge'
import { EvalBar } from '@/components/EvalBar'
import { Spoiler } from '@/components/EndgameVerdict'
import { LineChips, type Preview } from '@/components/LineChips'
import { PromotionDialog } from '@/components/PromotionDialog'
import { EngineLines, MoveStrip, PanelBody, PanelFooter, PanelSection, SidePanel } from '@/components/SidePanel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn, replaceQuery } from '@/lib/utils'
import { useScreen } from '@/lib/ai'

/** A position in the puzzle. `mark`: how the move into it was judged. */
interface Entry {
  fen: string
  last?: string
  mark?: 'right' | 'wrong' | 'alt' | 'reply' | 'shown'
  exp?: MoveExplanation | null // wrong / alt moves: why (null while loading)
}
interface Sandbox { entries: { fen: string; last?: string }[]; cursor: number }
interface Pick { mode: TacticsMode; value?: string; label: string }

const SIDE_NAME = (s: Side) => (s === 'white' ? 'White' : 'Black')
const other = (s: Side): Side => (s === 'white' ? 'black' : 'white')
const MIX: Pick = { mode: 'mix', label: 'Mix' }

/** Tactics: puzzles from your own games and Lichess puzzles from your openings. Wrong moves are explained, not just marked. */
export function TacticsPage() {
  const [params] = useSearchParams()
  const [ov, setOv] = useState<TacticsOverview | null>(null)
  const [pick, setPick] = useState<Pick>(MIX)
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null)
  const [empty, setEmpty] = useState(false)
  const [history, setHistory] = useState<Entry[]>([])
  const [cursor, setCursor] = useState(0)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ solved: boolean; delta: number; rating: number } | null>(null)
  const [helped, setHelped] = useState(false)
  const [hint, setHint] = useState(false)
  const [solvedExp, setSolvedExp] = useState<MoveExplanation | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [sandbox, setSandbox] = useState<Sandbox | null>(null)
  const [sbEngine, setSbEngine] = useState<Analysis | null>(null)
  const [promo, setPromo] = useState<{ from: Key; to: Key; mode: 'puzzle' | 'analysis' | 'auto' } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(() => api.tactics().then(setOv).catch((e) => toast.error(e.message)), [])
  useEffect(() => { refresh() }, [refresh])
  // while a background task runs (scan / import), keep its progress fresh
  const running = ov?.task.status === 'running'
  useEffect(() => {
    if (!running) return
    const t = setInterval(refresh, 2000)
    return () => clearInterval(t)
  }, [running, refresh])

  // ---- loading a puzzle: show the position, then play the opponent's setup move
  const load = useCallback((p: Puzzle) => {
    if (timer.current) clearTimeout(timer.current)
    setPuzzle(p)
    setEmpty(false)
    setHistory([{ fen: p.fen }])
    setCursor(0)
    setOutcome(null)
    setHelped(false)
    setHint(false)
    setSolvedExp(null)
    setPreview(null)
    setSandbox(null)
    replaceQuery({ puzzle: p.id })
    const setup = playLine(p.fen, [p.moves[0]])[0]
    if (setup) {
      setBusy(true)
      timer.current = setTimeout(() => {
        setHistory([{ fen: p.fen }, { fen: setup.fen, last: setup.uci, mark: 'reply' }])
        setCursor(1)
        setBusy(false)
      }, 600)
    }
  }, [])

  const next = useCallback(async (pk: Pick = pick) => {
    setPick(pk)
    try {
      const r = await api.tacticsNext(pk.mode, pk.value, puzzle?.id)
      if (r.puzzle) load(r.puzzle)
      else { setPuzzle(null); setHistory([]); setEmpty(true); setSandbox(null) }
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [pick, puzzle, load])

  // first puzzle: the one in the URL, else the next one in Mix
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    const id = params.get('puzzle')
    if (id) api.tacticsPuzzle(id).then(load).catch(() => next(MIX))
    else next(MIX)
  }, [params, load, next])

  // ---- where the attempt stands
  const moves = useMemo(() => puzzle?.moves ?? [], [puzzle])
  const you: Side = puzzle?.color ?? 'white'
  const current = history[cursor]
  const fen = current?.fen ?? puzzle?.fen ?? '8/8/8/8/8/8/8/8 w - - 0 1'
  const turn = sideToMove(fen)
  const atEnd = cursor === history.length - 1
  // how far the entries follow the solution (alternative mates count)
  const pathLen = useMemo(() => {
    let i = 1
    while (i < history.length && (history[i].mark === 'right' || history[i].mark === 'reply' || history[i].mark === 'shown')) i++
    return i - 1
  }, [history])
  const last = history[history.length - 1]
  const done = pathLen === history.length - 1 && history.length > 1 &&
    (history.length - 1 >= moves.length || isCheckmate(last.fen))
  const shown = history.some((h) => h.mark === 'shown')
  const wrongAt = cursor > 0 && (current?.mark === 'wrong' || current?.mark === 'alt') ? cursor : -1
  const mistakeOpen = wrongAt > 0 && atEnd
  const canAttempt = !!puzzle && !busy && !done && cursor <= pathLen && cursor % 2 === 1 && cursor < moves.length

  const finish = useCallback(async (p: Puzzle, solved: boolean) => {
    try {
      const r = await api.tacticsResult(p.id, solved)
      setOutcome({ solved, delta: r.delta, rating: r.rating })
      refresh()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [refresh])

  const explainSolution = useCallback((p: Puzzle) => {
    const afterSetup = playLine(p.fen, [p.moves[0]])[0]
    if (afterSetup) api.explain(afterSetup.fen, p.moves[1]).then(setSolvedExp).catch(() => {})
  }, [])

  const attempt = useCallback((uci: string) => {
    if (!puzzle) return
    const at = cursor
    const before = history[at].fen
    const step = playLine(before, [uci])[0]
    if (!step) return
    setHint(false)
    setPreview(null)
    const base = history.slice(0, at + 1)
    if (uci === moves[at] || isCheckmate(step.fen)) {
      const mine: Entry = { fen: step.fen, last: uci, mark: 'right' }
      const reply = at + 1 < moves.length && !isCheckmate(step.fen) ? playLine(step.fen, [moves[at + 1]])[0] : null
      setHistory([...base, mine])
      setCursor(at + 1)
      if (reply) {
        setBusy(true)
        timer.current = setTimeout(() => {
          setHistory([...base, mine, { fen: reply.fen, last: reply.uci, mark: 'reply' }])
          setCursor(at + 2)
          setBusy(false)
        }, 400)
      } else {
        if (!outcome) finish(puzzle, !helped)
        explainSolution(puzzle)
      }
      return
    }
    // wrong: show it at once, then ask the engine how it gets punished
    setHistory([...base, { fen: step.fen, last: uci, mark: 'wrong', exp: null }])
    setCursor(at + 1)
    api.explain(before, uci).then((exp) => {
      // still clearly good (e.g. another winning move): don't count it, just ask for the best one
      const alt = exp.loss < 6 || exp.win_after >= 85
      setHistory((h) => h[at + 1]?.fen === step.fen ? [...h.slice(0, at + 1), { ...h[at + 1], exp, mark: alt ? 'alt' : 'wrong' }] : h)
      if (!alt && !outcome) finish(puzzle, false)
    }).catch((e) => toast.error((e as Error).message))
  }, [puzzle, cursor, history, moves, outcome, helped, finish, explainSolution])

  // back to the position before the wrong move (nothing is deleted: → brings it back)
  const takeBack = () => {
    let i = cursor
    while (i > 0 && history[i].mark !== 'wrong' && history[i].mark !== 'alt') i--
    setCursor(i > 0 ? i - 1 : Math.max(0, cursor - 1))
    setPreview(null)
  }

  // after a wrong move: let the opponent play its punishing answer
  const playOn = () => {
    const e = history[cursor]
    const r = e?.exp?.refutation_pv?.[0]
    if (!r) return
    const st = playLine(e.fen, [r])[0]
    if (st) {
      setHistory([...history.slice(0, cursor + 1), { fen: st.fen, last: r, mark: 'reply' }])
      setCursor(cursor + 1)
    }
  }

  // give up: play the rest of the solution from the last correct position
  const showSolution = () => {
    if (!puzzle) return
    const from = Math.min(pathLen, history.length - 1)
    const steps = playLine(history[from].fen, moves.slice(from))
    setHistory([...history.slice(0, from + 1), ...steps.map((s) => ({ fen: s.fen, last: s.uci, mark: 'shown' as const }))])
    setCursor(from + steps.length)
    setHelped(true)
    setHint(false)
    if (!outcome) finish(puzzle, false)
    explainSolution(puzzle)
  }

  const useHint = () => {
    setHint(true)
    setHelped(true)
  }

  // ---- free analysis (either side, engine eval + top 2 lines)
  const sbEntry = sandbox?.entries[sandbox.cursor]
  const sbFen = sbEntry?.fen ?? fen
  const sbTurn = sideToMove(sbFen)
  const enterSandbox = (f: string, first?: string) => {
    const st = first ? playLine(f, [first])[0] : null
    setSandbox(st ? { entries: [{ fen: f }, { fen: st.fen, last: first }], cursor: 1 } : { entries: [{ fen: f }], cursor: 0 })
    setPreview(null)
    setHint(false)
  }
  const sbMove = useCallback((uci: string) => {
    setSandbox((sb) => {
      if (!sb) return sb
      const st = playLine(sb.entries[sb.cursor].fen, [uci])[0]
      return st ? { entries: [...sb.entries.slice(0, sb.cursor + 1), { fen: st.fen, last: uci }], cursor: sb.cursor + 1 } : sb
    })
  }, [])
  const sbPlayLine = (ucis: string[]) => {
    if (!sandbox) return
    const steps = playLine(sbFen, ucis)
    setSandbox({ entries: [...sandbox.entries.slice(0, sandbox.cursor + 1), ...steps.map((s) => ({ fen: s.fen, last: s.uci }))],
      cursor: sandbox.cursor + steps.length })
  }
  const inSandbox = !!sandbox
  useEffect(() => {
    if (!inSandbox) { setSbEngine(null); return }
    const ac = new AbortController()
    const t = setTimeout(() => api.analyse(sbFen, ac.signal, 2).then(setSbEngine).catch(() => {}), 250)
    return () => { clearTimeout(t); ac.abort() }
  }, [inSandbox, sbFen])
  const sbLines = sbEngine?.fen === sbFen ? sbEngine.lines : []
  const sbWhiteWin = sbLines[0] ? (sbTurn === 'white' ? sbLines[0].win : 100 - sbLines[0].win) : 50
  const sbOver = sbEngine?.fen === sbFen ? sbEngine.game_over : null

  // ---- the board
  const dests = useMemo(() => legalDests(fen), [fen])
  const onMove = useCallback((from: Key, to: Key) => {
    const mode = canAttempt && turn === you ? 'puzzle' : 'auto'
    if (isPromotion(fen, from, to)) { setPromo({ from, to, mode }); return }
    if (mode === 'puzzle') attempt(`${from}${to}`)
    else enterSandbox(fen, `${from}${to}`)
  }, [fen, canAttempt, turn, you, attempt])
  const movable = useMemo(() => (puzzle && !busy ? { color: turn, dests, onMove } : undefined), [puzzle, busy, turn, dests, onMove])
  const sbDests = useMemo(() => legalDests(sbFen), [sbFen])
  const sbOnMove = useCallback((from: Key, to: Key) => {
    if (isPromotion(sbFen, from, to)) setPromo({ from, to, mode: 'analysis' })
    else sbMove(`${from}${to}`)
  }, [sbFen, sbMove])
  const sbMovable = useMemo(() => (sandbox ? { color: sbTurn, dests: sbDests, onMove: sbOnMove } : undefined),
    [sandbox, sbTurn, sbDests, sbOnMove])

  const pv = useMemo(() => {
    if (!preview) return null
    const st = preview.idx >= 0 ? playLine(preview.base, preview.ucis)[preview.idx] : null
    return { fen: st?.fen ?? preview.base, last: st?.uci }
  }, [preview])

  const shapes: DrawShape[] = useMemo(() => {
    if (preview?.compare) {
      const [po, pd] = uciKeys(preview.compare.played)
      const [bo, bd] = uciKeys(preview.compare.best)
      return [{ orig: po, dest: pd, brush: 'red' }, { orig: bo, dest: bd, brush: 'green' }]
    }
    if (hint && canAttempt && !preview && !sandbox) return [{ orig: uciKeys(moves[cursor])[0], brush: 'green' }]
    return []
  }, [preview, hint, canAttempt, sandbox, moves, cursor])

  const boardFen = pv?.fen ?? (sandbox ? sbFen : fen)
  const markKind: Record<string, BadgeKind> = { right: 'right', wrong: 'wrong', alt: 'alt', shown: 'shown' }
  const badge = !pv && !sandbox && current?.last && current.mark && markKind[current.mark]
    ? { square: current.last.slice(2, 4) as Key, kind: markKind[current.mark] } : null
  const boardLast = pv ? pv.last : sandbox ? sbEntry?.last : current?.last

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('textarea, input, [role="dialog"]')) return
      if (preview) {
        const len = playLine(preview.base, preview.ucis).length
        if (e.key === 'ArrowRight') setPreview({ ...preview, idx: Math.min(len - 1, preview.idx + 1), compare: undefined })
        else if (e.key === 'ArrowLeft') setPreview({ ...preview, idx: Math.max(-1, preview.idx - 1), compare: undefined })
        else if (e.key === 'Escape') setPreview(null)
        else return
      } else if (sandbox) {
        const n = sandbox.entries.length
        if (e.key === 'ArrowLeft') setSandbox({ ...sandbox, cursor: Math.max(0, sandbox.cursor - 1) })
        else if (e.key === 'ArrowRight') setSandbox({ ...sandbox, cursor: Math.min(n - 1, sandbox.cursor + 1) })
        else if (e.key === 'Home') setSandbox({ ...sandbox, cursor: 0 })
        else if (e.key === 'End') setSandbox({ ...sandbox, cursor: n - 1 })
        else if (e.key === 'Escape') setSandbox(null)
        else return
      } else {
        if (busy) return
        if (e.key === 'ArrowLeft') setCursor((c) => Math.max(0, c - 1))
        else if (e.key === 'ArrowRight') setCursor((c) => Math.min(history.length - 1, c + 1))
        else if (e.key === 'Home') setCursor(0)
        else if (e.key === 'End') setCursor(history.length - 1)
        else return
      }
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true) // capture: before tabs/switches grab the arrows
    return () => window.removeEventListener('keydown', onKey, true)
  }, [preview, sandbox, history.length, busy])

  const stepBack = () => (sandbox ? setSandbox({ ...sandbox, cursor: Math.max(0, sandbox.cursor - 1) }) : setCursor((c) => Math.max(0, c - 1)))
  const stepFwd = () => (sandbox ? setSandbox({ ...sandbox, cursor: Math.min(sandbox.entries.length - 1, sandbox.cursor + 1) })
    : setCursor((c) => Math.min(history.length - 1, c + 1)))

  const MARK_CLASS: Record<string, string> = { right: 'text-judge-best', wrong: 'text-judge-blunder', alt: 'text-judge-inaccuracy', shown: 'text-primary' }
  const strip = (entries: { fen: string; last?: string; mark?: string }[], at: number, jump: (i: number) => void) => (
    <MoveStrip>
      {entries.length <= 1 && <span className="font-sans text-xs text-muted-foreground">Moves appear here.</span>}
      {entries.map((h, i) => {
        if (i === 0 || !h.last) return null
        const st = playLine(entries[i - 1].fen, [h.last])[0]
        if (!st) return null
        const label = st.label.endsWith('...') && i > 1 ? '' : st.label
        return (
          <button key={i} onClick={() => jump(i)} ref={i === at ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
            className={cn('shrink-0 rounded px-1 hover:bg-accent', i === at && 'bg-primary/20 font-semibold', i > at && 'opacity-50',
              h.mark && MARK_CLASS[h.mark])}>
            {label && <span className="text-muted-foreground">{label}</span>}{st.san}
          </button>
        )
      })}
    </MoveStrip>
  )

  // ---- status line in the panel header
  const status = (() => {
    if (!puzzle) return { icon: <Target className="size-4 text-muted-foreground" />, text: empty ? 'No puzzles here' : 'Loading…' }
    if (done) return shown ? { icon: <Eye className="size-4 text-primary" />, text: 'Solution shown' }
      : { icon: <Trophy className="size-4 text-judge-best" />, text: outcome?.solved === false ? 'Solved, after a miss' : 'Solved!' }
    if (wrongAt > 0) return history[wrongAt].mark === 'alt'
      ? { icon: <CircleX className="size-4 text-judge-inaccuracy" />, text: 'Good, but there is better' }
      : { icon: <CircleX className="size-4 text-judge-blunder" />, text: 'Not that one' }
    if (busy) return { icon: <Loader2 className="size-4 animate-spin text-muted-foreground" />, text: 'Opponent moves…' }
    if (canAttempt) return { icon: <Target className="size-4 text-primary" />,
      text: cursor > 1 ? 'Correct! Keep going' : `Find the best move for ${SIDE_NAME(you)}` }
    return { icon: <Target className="size-4 text-muted-foreground" />, text: '← → to step' }
  })()

  const ratingNow = ov ? Math.round(ov.rating.rating) : null

  // what's on screen, for AI assistants (hints only while the puzzle is unsolved)
  useScreen(!puzzle ? null : sandbox ? {
    page: 'tactics', title: 'Free analysis from a puzzle', fen: sbFen, start_fen: sandbox.entries[0].fen,
    moves: sandbox.entries.slice(1, sandbox.cursor + 1).map((e) => e.last!), you, spoiler_free: !done,
  } : {
    page: 'tactics', title: puzzle.source === 'mine' ? 'Puzzle from one of my games' : `Lichess puzzle rated ${puzzle.rating}`,
    fen, start_fen: puzzle.fen, moves: history.slice(1, cursor + 1).map((e) => e.last!), you,
    notes: [status.text, ...(puzzle.note ? [puzzle.note] : [])], spoiler_free: !done,
  })

  return (
    <div className="flex min-h-0 flex-1">
      <PuzzleMenu ov={ov} pick={pick} onPick={(p) => next(p)} refresh={refresh} />

      {/* board */}
      <div className="flex min-w-0 flex-1 flex-col items-center gap-2 p-4">
        <div className="relative flex w-full max-w-[min(100%,calc(100vh-17rem))] gap-2">
          <div className={cn('flex transition-opacity', sandbox ? 'opacity-100' : 'invisible opacity-0')}>
            <EvalBar whiteWin={sbWhiteWin} label={sbLines[0]?.eval.replace(/^\+/, '') ?? ''} orientation={you} />
          </div>
          <div className={cn('min-w-0 flex-1', sandbox && 'board-analysis')}>
            <Board fen={boardFen} orientation={you} lastMove={boardLast ? uciKeys(boardLast) : undefined}
              shapes={shapes} check={inCheck(boardFen)} movable={pv ? undefined : sandbox ? sbMovable : movable} badge={badge} />
          </div>
          {sandbox && (
            <Badge className="pointer-events-none absolute top-2 right-2 z-10 gap-1 bg-[#5f7773] text-white shadow">
              <FlaskConical className="size-3" /> Analysis
            </Badge>
          )}
        </div>
        <div className="flex w-full max-w-[min(100%,calc(100vh-17rem))] items-center gap-1 pl-8">
          <Button variant="outline" size="icon-sm" title="Back (←)" onClick={stepBack}
            disabled={sandbox ? sandbox.cursor === 0 : cursor === 0 || busy}><ChevronLeft /></Button>
          <Button variant="outline" size="icon-sm" title="Forward (→)" onClick={stepFwd}
            disabled={sandbox ? sandbox.cursor === sandbox.entries.length - 1 : atEnd || busy}><ChevronRight /></Button>
          <span className="ml-1 text-xs text-muted-foreground">{sandbox ? 'Analysis moves' : 'Moves'} · ← → to step</span>
          <Button variant="outline" size="sm" className="ml-auto" disabled={!puzzle || !!sandbox} onClick={() => enterSandbox(fen)}>
            <FlaskConical /> Analyse
          </Button>
          <Button variant="outline" size="sm" disabled={!puzzle || busy} onClick={() => puzzle && load(puzzle)} title="Start this puzzle again">
            <RotateCcw /> Retry
          </Button>
        </div>
        <div className="w-full max-w-[min(100%,calc(100vh-17rem))] pl-8">
          {sandbox
            ? strip(sandbox.entries, sandbox.cursor, (i) => { setSandbox({ ...sandbox, cursor: i }); setPreview(null) })
            : strip(history, cursor, (i) => { if (!busy) { setCursor(i); setPreview(null) } })}
        </div>
        <div className="flex h-8 w-full max-w-[min(100%,calc(100vh-17rem))] items-center pl-8 text-sm">
          {preview && (
            <div className="flex w-full items-center gap-2 rounded-md border border-primary/50 bg-primary/10 px-3 py-1">
              <span className="min-w-0 flex-1 truncate">Showing: <b>{preview.title}</b> — ← → to step</span>
              <Button variant="ghost" size="xs" onClick={() => setPreview(null)}>Back (Esc)</Button>
            </div>
          )}
        </div>
      </div>

      {/* side panel: fixed header, fixed engine lines, one scrolling body, fixed actions */}
      <div className="flex min-h-0 shrink-0 p-4 pl-0">
        <SidePanel className={cn(sandbox && 'border-[#5f7773]/70')}>
          <PanelSection className="h-[4.25rem]">
            {sandbox ? (
              <>
                <div className="flex items-center gap-2 text-sm">
                  <FlaskConical className="size-4 text-[#7fa29c]" />
                  <span className="font-medium">Free analysis</span>
                  <span className="ml-auto text-xs text-muted-foreground">Esc to leave</span>
                </div>
                <div className="mt-1 truncate text-xs text-muted-foreground">
                  {sbOver ? <>Game over: <b className="text-foreground">{sbOver}</b></> : <>{SIDE_NAME(sbTurn)} to move · move either side</>}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-sm">
                  {status.icon}
                  <span className="min-w-0 flex-1 truncate font-medium">{status.text}</span>
                  {ratingNow !== null && (
                    <span className="shrink-0 text-xs text-muted-foreground" title="Your puzzle rating (first tries at Lichess puzzles only)">
                      Rating <b className="text-foreground">{ratingNow}</b>
                      {outcome && outcome.delta !== 0 && (
                        <span className={outcome.delta > 0 ? 'text-judge-best' : 'text-judge-blunder'}>
                          {' '}{outcome.delta > 0 ? '+' : ''}{Math.round(outcome.delta)}
                        </span>
                      )}
                    </span>
                  )}
                </div>
                <div className="mt-1 truncate text-xs text-muted-foreground">
                  {puzzle ? (
                    puzzle.source === 'mine'
                      ? <>From your games{puzzle.opening ? ` · ${puzzle.opening}` : ''} · you play <b className="text-foreground">{puzzle.color}</b></>
                      : <>Lichess puzzle · rated {puzzle.rating}{puzzle.opening ? ` · ${puzzle.opening}` : ''} · you play <b className="text-foreground">{puzzle.color}</b></>
                  ) : pick.label}
                </div>
              </>
            )}
          </PanelSection>

          <PanelSection>
            <EngineLines fen={sbFen} lines={sandbox ? sbLines : []} rows={2} onPlay={sbPlayLine}
              placeholder={sandbox ? (sbOver ? 'Game over.' : 'Engine thinking…') : 'Engine lines show in analysis: drag any piece, or press Analyse.'} />
          </PanelSection>

          <PanelBody>
            {sandbox ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                Move for either side to test ideas; the eval bar and the two lines above show how Stockfish sees it.
                The puzzle is untouched: press <b>Back to the puzzle</b> or Esc.
              </p>
            ) : !puzzle ? (
              empty && <EmptyState pick={pick} ov={ov} />
            ) : (
              <>
                <PuzzleBrief puzzle={puzzle} done={done} />
                <Progressline history={history} upto={cursor} />
                {wrongAt > 0 && (
                  <WrongVerdict entry={history[wrongAt]} before={history[wrongAt - 1].fen} solution={moves[wrongAt - 1]}
                    opponent={SIDE_NAME(other(you))} preview={preview} onPreview={setPreview}
                    onPlayOn={mistakeOpen && history[wrongAt].mark === 'wrong' ? playOn : undefined} onTakeBack={mistakeOpen ? takeBack : undefined} />
                )}
                {done && (
                  <SolvedVerdict puzzle={puzzle} outcome={outcome} shown={shown} exp={solvedExp}
                    preview={preview} onPreview={setPreview} />
                )}
              </>
            )}
          </PanelBody>

          <PanelFooter className="flex-nowrap">
            {sandbox ? (
              <>
                <Button size="sm" variant="outline" onClick={() => setSandbox(null)}><X /> Back to the puzzle</Button>
                <Button size="sm" variant="outline" className="ml-auto" onClick={() => next()}><SkipForward /> Next</Button>
              </>
            ) : (
              <>
                <Button size="sm" variant={mistakeOpen ? 'default' : 'outline'} disabled={busy || !mistakeOpen} onClick={takeBack}>
                  <Undo2 /> Take back
                </Button>
                <Button size="sm" variant="outline" disabled={!canAttempt || hint} onClick={useHint} title="Marks the piece to move (counts as a miss)">
                  <Lightbulb /> Hint
                </Button>
                <Button size="sm" variant="outline" disabled={!puzzle || done || busy} onClick={showSolution} title="Play the solution (counts as a miss)">
                  <Eye /> Solution
                </Button>
                <Button size="sm" variant={done ? 'default' : 'outline'} className="ml-auto" disabled={busy && !done} onClick={() => next()}>
                  <SkipForward /> {done ? 'Next' : 'Skip'}
                </Button>
              </>
            )}
          </PanelFooter>
        </SidePanel>
      </div>

      <PromotionDialog open={!!promo} onCancel={() => setPromo(null)}
        onPick={(p) => {
          if (promo) {
            const u = `${promo.from}${promo.to}${p}`
            if (promo.mode === 'puzzle') attempt(u)
            else if (promo.mode === 'analysis') sbMove(u)
            else enterSandbox(fen, u)
          }
          setPromo(null)
        }} />
    </div>
  )
}

/** What the puzzle is about. Themes are a clue, so they stay behind a spoiler until it's done. */
function PuzzleBrief({ puzzle, done }: { puzzle: Puzzle; done: boolean }) {
  const themes = puzzle.themes.filter((t) => !['short', 'long', 'veryLong', 'oneMove', 'middlegame', 'opening', 'endgame'].includes(t.key))
  return (
    <div className="space-y-2 rounded-md bg-muted/40 p-3 text-sm">
      {puzzle.source === 'mine' ? (
        <>
          <p className="font-medium">{puzzle.kind === 'punish' ? 'Your opponent just made a mistake. Punish it!' : 'Find the move you missed.'}</p>
          <p className="leading-relaxed text-muted-foreground">{puzzle.note}</p>
        </>
      ) : (
        <p className="leading-relaxed text-muted-foreground">
          From a real Lichess game{puzzle.opening ? <> in the <b className="text-foreground">{puzzle.opening}</b></> : null}.
          Your opponent has just moved. Find the best move for {SIDE_NAME(puzzle.color)}
          {puzzle.moves.length > 2 ? ', then keep finding the best moves until the tactic is complete.' : '.'}
        </p>
      )}
      {themes.length > 0 && (done ? (
        <div className="flex flex-wrap gap-1">
          {themes.map((t) => <Badge key={t.key} variant="outline" className="font-normal">{t.name}</Badge>)}
        </div>
      ) : (
        <Spoiler id={`${puzzle.id}-theme`} label="Show the theme (a clue)">
          <div className="flex flex-wrap gap-1">
            {themes.map((t) => <Badge key={t.key} variant="outline" className="font-normal">{t.name}</Badge>)}
          </div>
        </Spoiler>
      ))}
    </div>
  )
}

/** Your moves so far, ticked or crossed. */
function Progressline({ history, upto }: { history: Entry[]; upto: number }) {
  const mine = history.slice(1, upto + 1).map((h, i) => ({ h, i: i + 1 })).filter(({ h }) => h.mark && h.mark !== 'reply')
  if (!mine.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {mine.map(({ h, i }) => {
        const st = playLine(history[i - 1].fen, [h.last!])[0]
        const ok = h.mark === 'right'
        return (
          <span key={i} className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-xs',
            ok ? 'text-judge-best' : h.mark === 'shown' ? 'text-primary' : h.mark === 'alt' ? 'text-judge-inaccuracy' : 'text-judge-blunder')}>
            {ok ? <CheckCircle2 className="size-3" /> : h.mark === 'shown' ? <Eye className="size-3" /> : <CircleX className="size-3" />}
            {st?.label}{st?.san}
          </span>
        )
      })}
    </div>
  )
}

/** A wrong move: how it gets punished first; the answer behind a spoiler. */
function WrongVerdict({ entry, before, solution, opponent, preview, onPreview, onPlayOn, onTakeBack }: {
  entry: Entry; before: string; solution: string; opponent: string
  preview: Preview | null; onPreview: (p: Preview | null) => void; onPlayOn?: () => void; onTakeBack?: () => void
}) {
  const exp = entry.exp
  const san = playLine(before, [entry.last!])[0]?.san
  const answer = playLine(before, [solution])[0]?.san
  if (!exp) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Checking how {opponent} answers <b className="font-mono">{san}</b>…
      </div>
    )
  }
  if (entry.mark === 'alt') {
    return (
      <div className="space-y-2 text-sm">
        <div className="flex gap-2">
          <CircleX className="mt-0.5 size-4 shrink-0 text-judge-inaccuracy" />
          <span><b className="font-mono">{san}</b> isn't bad (the engine still rates it {exp.eval_after} for you), but this
            puzzle has a stronger move. Take back and look for it: checks, captures and threats first.</span>
        </div>
        {onTakeBack && <Button size="sm" onClick={onTakeBack}><Undo2 /> Take back</Button>}
      </div>
    )
  }
  const punish = exp.punish_reasons ?? exp.reasons
  return (
    <div className="space-y-3 text-sm">
      <div className="flex gap-2">
        <CircleX className="mt-0.5 size-4 shrink-0 text-judge-blunder" />
        <span><b className="font-mono">{san}</b> isn't it. Your winning chances drop from {exp.win_before.toFixed(0)}% to {exp.win_after.toFixed(0)}%.</span>
      </div>
      <div className="space-y-2">
        <div className="text-xs font-medium text-muted-foreground">How {opponent} makes you pay</div>
        {punish.length > 0 && (
          <ul className="space-y-1.5 leading-relaxed">
            {punish.map((r, i) => <li key={i} className="flex gap-2"><span className="text-judge-blunder">•</span><span>{r}</span></li>)}
          </ul>
        )}
        <LineChips title="Step through it (engine's best play)" base={entry.fen} ucis={exp.refutation_pv} preview={preview} onPreview={onPreview} />
      </div>
      {(onTakeBack || onPlayOn) && (
        <div className="flex gap-1.5">
          {onTakeBack && <Button size="sm" onClick={onTakeBack}><Undo2 /> Take back and retry</Button>}
          {onPlayOn && <Button size="sm" variant="outline" onClick={onPlayOn}>See {opponent}'s answer</Button>}
        </div>
      )}
      <Spoiler id={`${before}|${entry.last}`} label="Show the answer">
        <p>The puzzle move: <span className="font-mono font-semibold text-judge-best">{answer}</span></p>
        {(exp.answer_reasons ?? []).map((r, i) => <p key={i} className="leading-relaxed text-muted-foreground">{r}</p>)}
        <Button variant="outline" size="sm" className="h-auto w-full justify-start py-1.5 whitespace-normal"
          onClick={() => onPreview({ title: 'Before your move', base: before, ucis: [], idx: -1, compare: { played: entry.last!, best: solution } })}>
          Show on the board: <span className="text-judge-blunder">{san}</span> vs <span className="text-judge-best">{answer}</span>
        </Button>
      </Spoiler>
    </div>
  )
}

/** Done: the result, why the solution works, and (your games) what you played instead. */
function SolvedVerdict({ puzzle, outcome, shown, exp, preview, onPreview }: {
  puzzle: Puzzle; outcome: { solved: boolean; delta: number; rating: number } | null; shown: boolean
  exp: MoveExplanation | null; preview: Preview | null; onPreview: (p: Preview | null) => void
}) {
  const afterSetup = playLine(puzzle.fen, [puzzle.moves[0]])[0]?.fen ?? puzzle.fen
  const afterSolution = playLine(afterSetup, puzzle.moves.slice(1))
  const endFen = afterSolution[afterSolution.length - 1]?.fen
  const firstSan = playLine(afterSetup, [puzzle.moves[1]])[0]?.san
  return (
    <div className="space-y-3 text-sm">
      <div className={cn('flex items-center gap-2 rounded-md p-3', shown ? 'bg-primary/10' : outcome?.solved ? 'bg-judge-best/15' : 'bg-muted/60')}>
        {shown ? <Eye className="size-4 text-primary" /> : <Trophy className={cn('size-4', outcome?.solved ? 'text-judge-best' : 'text-muted-foreground')} />}
        <span>
          {shown ? 'Here is the solution. This puzzle comes back later in "Retry misses".'
            : outcome?.solved ? 'Solved on the first try!' : 'Solved, after a miss. It comes back later in "Retry misses".'}
        </span>
      </div>
      <div className="space-y-2">
        <div className="text-xs font-medium text-muted-foreground">Why <span className="font-mono">{firstSan}</span> works</div>
        {exp ? (
          <ul className="space-y-1.5 leading-relaxed">
            {exp.reasons.filter((r) => !r.startsWith('This was the only good move') && !r.startsWith('Eval ')).map((r, i) => (
              <li key={i} className="flex gap-2"><span className="text-judge-best">•</span><span>{r}</span></li>
            ))}
            {exp.only_move && <li className="flex gap-2"><span className="text-judge-best">•</span><span>It was the only good move here: everything else was clearly worse.</span></li>}
          </ul>
        ) : <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Asking the engine…</div>}
        <LineChips title="The solution" base={afterSetup} ucis={puzzle.moves.slice(1)} preview={preview} onPreview={onPreview} />
        {puzzle.source === 'mine' && endFen && puzzle.line.length > 0 && (
          <LineChips title="How it continues (engine)" base={endFen} ucis={puzzle.line} preview={preview} onPreview={onPreview} />
        )}
      </div>
      {puzzle.source === 'mine' && puzzle.game_id && (
        <Button variant="outline" size="sm" nativeButton={false} render={<Link to={`/review/${encodeURIComponent(puzzle.game_id)}?ply=${(puzzle.ply ?? 1) - 1}`} />}>
          <Microscope /> Open this moment in Game review
        </Button>
      )}
      {puzzle.source === 'lichess' && puzzle.url && (
        <p className="text-xs text-muted-foreground">
          Puzzle from <a className="underline underline-offset-2" href={puzzle.url} target="_blank" rel="noreferrer">this Lichess game</a>.
        </p>
      )}
    </div>
  )
}

function EmptyState({ pick, ov }: { pick: Pick; ov: TacticsOverview | null }) {
  return (
    <div className="space-y-2 text-sm text-muted-foreground">
      <p className="font-medium text-foreground">No puzzles left in “{pick.label}”.</p>
      {pick.mode === 'mine' && <p>Scan more of your games (bottom left) to find the moments you missed.</p>}
      {pick.mode === 'retry' && <p>Nothing to retry: every puzzle you missed has been solved since. Nice.</p>}
      {pick.mode === 'mix' && ov && ov.lichess === 0 && <p>Build the Lichess puzzle set (bottom left) to get started.</p>}
      {(pick.mode === 'opening' || pick.mode === 'theme') && <p>You've seen every puzzle in this set. Pick another one on the left.</p>}
    </div>
  )
}

/** Left column: your rating, what to train, and the scan of your games. */
function PuzzleMenu({ ov, pick, onPick, refresh }: {
  ov: TacticsOverview | null; pick: Pick; onPick: (p: Pick) => void; refresh: () => void
}) {
  const task = ov?.task
  const running = task?.status === 'running'
  const left = ov ? ov.scan.games - ov.scan.scanned : 0
  const act = async (f: () => Promise<unknown>) => {
    try { await f() } catch (e) { toast.error((e as Error).message) }
    refresh()
  }
  const item = (p: Pick, label: ReactNode, count?: number, icon?: ReactNode, disabled = false) => {
    const active = pick.mode === p.mode && pick.value === p.value
    return (
      <li key={`${p.mode}:${p.value ?? ''}`}>
        <button disabled={disabled} onClick={() => onPick(p)}
          className={cn('flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
            active && 'bg-accent ring-1 ring-primary/40')}>
          {icon}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {count !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
        </button>
      </li>
    )
  }
  return (
    <aside className="flex w-72 shrink-0 flex-col border-r">
      <div className="shrink-0 border-b p-3">
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums">{ov ? Math.round(ov.rating.rating) : '…'}</span>
          <span className="text-xs text-muted-foreground">puzzle rating</span>
        </div>
        <div className="text-xs text-muted-foreground">
          {ov ? `${ov.attempted} tried · ${ov.solved} solved · ${ov.to_retry} to retry` : ' '}
        </div>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-3">
          <section>
            <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">Train</div>
            <ul className="space-y-0.5">
              {item(MIX, 'Mix: your games + your level', undefined, <Shuffle className="size-3.5 text-muted-foreground" />)}
              {item({ mode: 'mine', label: 'From your games' }, 'From your games', ov?.mine, <Microscope className="size-3.5 text-muted-foreground" />)}
              {item({ mode: 'retry', label: 'Retry misses' }, 'Retry misses', ov?.to_retry, <RotateCcw className="size-3.5 text-muted-foreground" />, !ov?.to_retry)}
            </ul>
          </section>
          {ov && ov.openings.length > 0 && (
            <section>
              <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">Your openings</div>
              <ul className="space-y-0.5">
                {ov.openings.map((o) => item({ mode: 'opening', value: `${o.name}|${o.color}`, label: `${o.name} (${o.color})` },
                  <>{o.name} <span className="text-xs text-muted-foreground">as {o.color}</span></>))}
              </ul>
            </section>
          )}
          {ov && ov.lichess > 0 && (
            <section>
              <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">Themes</div>
              <ul className="space-y-0.5">
                {ov.themes.map((t) => item({ mode: 'theme', value: t.key, label: t.name }, t.name))}
              </ul>
            </section>
          )}
        </div>
      </ScrollArea>
      {/* fixed: the background scan of your games */}
      <div className="h-[7.5rem] shrink-0 space-y-2 border-t p-3 text-xs">
        <div className="flex items-center gap-1.5 text-sm font-medium"><ScanSearch className="size-4" /> Puzzles from your games</div>
        <div className="text-muted-foreground">
          {ov ? <>Checked {ov.scan.scanned} of {ov.scan.games} games · {ov.mine} puzzles</> : ' '}
          {task?.status === 'error' && <span className="text-judge-blunder"> · failed: {task.error}</span>}
        </div>
        {running ? (
          <div className="space-y-1.5">
            <Progress value={task!.total ? (100 * task!.done) / task!.total : 0} />
            <div className="flex items-center gap-2">
              <span className="flex-1 text-muted-foreground">
                {task!.kind === 'scan' ? `Scanning ${task!.done}/${task!.total} · ${task!.found} found` : `Reading puzzles… ${(task!.done / 1e6).toFixed(1)}M`}
              </span>
              <Button size="xs" variant="outline" onClick={() => act(api.tacticsStop)}><Square /> Stop</Button>
            </div>
          </div>
        ) : ov && ov.lichess === 0 && ov.puzzle_db ? (
          <Button size="sm" variant="outline" className="w-full" onClick={() => act(api.tacticsImport)}>Build the Lichess puzzle set</Button>
        ) : (
          <Button size="sm" variant="outline" className="w-full" disabled={!ov || left <= 0} onClick={() => act(() => api.tacticsScan(50))}
            title="Low-priority background scan, about 2 seconds per game">
            <ScanSearch /> {left > 0 ? `Scan ${Math.min(50, left)} more games` : 'All games scanned'}
          </Button>
        )}
      </div>
    </aside>
  )
}
