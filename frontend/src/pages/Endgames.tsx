import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { Bot, CheckCircle2, ChevronLeft, ChevronRight, FlaskConical, Lightbulb, Loader2, RotateCcw, Trophy, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import { api, type Analysis, type EgGrade, type EgPosition, type EndgameMistake, type Lesson, type Side } from '@/api'
import { inCheck, isPromotion, legalDests, playLine, sideToMove, uciKeys } from '@/chess'
import { Board } from '@/components/Board'
import { EvalBar } from '@/components/EvalBar'
import { EndgameVerdict, Spoiler } from '@/components/EndgameVerdict'
import type { Preview } from '@/components/LineChips'
import { PromotionDialog } from '@/components/PromotionDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn, replaceQuery } from '@/lib/utils'

type Status = 'ongoing' | 'solved' | 'failed'
interface Entry { fen: string; last?: string; grade?: EgGrade; status?: Status; pending?: boolean }

interface Drill {
  key: string // lesson id or "mine:<game>"
  title: string
  subtitle: string
  fen: string
  you: Side
  goal: 'win' | 'draw'
  idea: string
  answer?: string // shown behind a spoiler
  hold: number
}

interface Sandbox { entries: Entry[]; cursor: number } // free analysis: both sides, entries[0] = start

const SIDE_NAME = (s: Side) => (s === 'white' ? 'White' : 'Black')
const other = (s: Side): Side => (s === 'white' ? 'black' : 'white')

const SOLVED_KEY = 'athena.endgames.solved'
const loadSolved = (): Set<string> => new Set(JSON.parse(localStorage.getItem(SOLVED_KEY) ?? '[]'))

const RESULT_WORD: Record<string, string> = { win: 'a win', draw: 'a draw', loss: 'a loss' }

function fromLesson(l: Lesson): Drill {
  return { key: l.id, title: l.title, subtitle: l.category, fen: l.fen, you: l.you, goal: l.goal, idea: l.idea, hold: l.hold }
}

function fromMistake(m: EndgameMistake): Drill {
  return {
    key: `mine:${m.game_id}`, title: `vs ${m.opponent}, move ${m.label.replace(/\.+$/, '')}`,
    subtitle: 'From your games', fen: m.fen, you: m.you, goal: m.goal,
    idea: `In the game you played ${m.label}${m.played}, which turned ${RESULT_WORD[m.from]} into ${RESULT_WORD[m.to]}. ` +
      'Find the move that keeps it.',
    answer: `${m.keepers.length === 1 ? 'The only move' : 'Moves'} that kept ${RESULT_WORD[m.from]}: ${m.keepers.join(', ')}.`,
    hold: 8,
  }
}

/** Endgames: classic positions and your own endgame slips, played against a perfect tablebase opponent. */
export function EndgamesPage() {
  const [params] = useSearchParams()
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [mine, setMine] = useState<EndgameMistake[]>([])
  const [drill, setDrill] = useState<Drill | null>(null)
  // Every position of the drill. Your moves carry their verdict; ← / → move `cursor` through it.
  const [history, setHistory] = useState<Entry[]>([])
  const [cursor, setCursor] = useState(0)
  const [busy, setBusy] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const [promo, setPromo] = useState<{ from: Key; to: Key; mode: 'drill' | 'analysis' | 'auto' } | null>(null)
  const [solved, setSolved] = useState(loadSolved)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [sandbox, setSandbox] = useState<Sandbox | null>(null)
  const [sbPos, setSbPos] = useState<EgPosition | null>(null)
  const [sbEngine, setSbEngine] = useState<Analysis | null>(null)

  useEffect(() => {
    api.lessons().then(setLessons).catch((e) => toast.error(e.message))
    api.endgameMistakes().then(setMine).catch(() => {})
  }, [])

  const current = history[cursor]
  const fen = current?.fen ?? drill?.fen ?? '8/8/8/8/8/8/8/8 w - - 0 1'
  const turn = sideToMove(fen)
  const atEnd = cursor === history.length - 1
  // the verdict to show: the latest of your moves up to the cursor
  const gradeIdx = (() => { for (let i = cursor; i > 0; i--) if (history[i]?.grade) return i; return -1 })()
  const grade = gradeIdx > 0 && !current?.pending ? history[gradeIdx].grade! : null
  const state: Status = current?.status ?? (gradeIdx > 0 ? history[gradeIdx].status ?? 'ongoing' : 'ongoing')
  const yourMoves = history.slice(1, cursor + 1).filter((h) => !!h.grade).length

  const opponentMoves = useCallback(async (f: string, upto: number) => {
    setBusy(true)
    try {
      const { reply } = await api.egReply(f)
      if (reply) {
        setHistory((h) => [...h.slice(0, upto + 1), { fen: reply.fen, last: reply.uci, status: 'ongoing' }])
        setCursor(upto + 1)
      }
    } finally {
      setBusy(false)
    }
  }, [])

  const start = useCallback((d: Drill) => {
    setDrill(d)
    setHistory([{ fen: d.fen }])
    setCursor(0)
    setHint(null)
    setPreview(null)
    setSandbox(null)
    replaceQuery({ drill: d.key })
    if (sideToMove(d.fen) !== d.you) opponentMoves(d.fen, 0)
  }, [opponentMoves])

  // open the drill named in the URL, else the first lesson
  useEffect(() => {
    if (drill || !lessons.length) return
    const want = params.get('drill')
    const l = lessons.find((x) => x.id === want)
    const m = mine.find((x) => `mine:${x.game_id}` === want)
    start(m ? fromMistake(m) : fromLesson(l ?? lessons[0]))
  }, [lessons, mine, drill, params, start])

  const submit = useCallback(async (uci: string) => {
    if (!drill) return
    setBusy(true)
    setHint(null)
    setPreview(null)
    const before = fen
    const at = cursor // moving from an earlier position replaces everything after it
    // show the move at once (otherwise the board redraws the old position while we wait: the piece "jumps back")
    const optimistic = playLine(before, [uci])[0]
    if (optimistic) {
      setHistory((h) => [...h.slice(0, at + 1), { fen: optimistic.fen, last: uci, status: 'ongoing', pending: true }])
      setCursor(at + 1)
    }
    try {
      const r = await api.egMove({ fen: before, uci, you: drill.you, goal: drill.goal, your_moves: yourMoves, hold: drill.hold })
      const mine: Entry = { fen: r.fen, last: uci, grade: r.grade, status: r.reply ? 'ongoing' : r.status }
      const next: Entry[] = r.reply ? [mine, { fen: r.reply.fen, last: r.reply.uci, status: r.status }] : [mine]
      setHistory((h) => [...h.slice(0, at + 1), ...next])
      setCursor(at + next.length)
      if (r.status === 'solved') {
        toast.success('Solved!')
        const s = new Set(solved)
        s.add(drill.key)
        setSolved(s)
        localStorage.setItem(SOLVED_KEY, JSON.stringify([...s]))
      }
    } catch (e) {
      toast.error((e as Error).message)
      setHistory((h) => h.slice(0, at + 1))
      setCursor(at)
    } finally {
      setBusy(false)
    }
  }, [drill, fen, yourMoves, solved, cursor])

  // right after a result-losing move: offer take back / play on (you can still just press ←)
  const mistakeOpen = !!grade && !grade.kept && atEnd && gradeIdx === cursor && state === 'ongoing'
  const canMove = !!drill && turn === drill.you && !busy && state === 'ongoing' && !mistakeOpen
  const dests = useMemo(() => legalDests(fen), [fen])

  // ---- free analysis: move either side from any position, every move judged exactly
  const sbEntry = sandbox?.entries[sandbox.cursor]
  const sbFen = sbEntry?.fen ?? fen
  const sbTurn = sideToMove(sbFen)
  const sbGradeIdx = sandbox ? (() => { for (let i = sandbox.cursor; i > 0; i--) if (sandbox.entries[i].grade) return i; return -1 })() : -1
  const sbGrade = sandbox && sbGradeIdx === sandbox.cursor ? sandbox.entries[sbGradeIdx].grade! : null

  const enterSandbox = (f: string) => {
    setSandbox({ entries: [{ fen: f }], cursor: 0 })
    setPreview(null)
    setHint(null)
  }

  const sbPush = useCallback((e: Entry) => {
    setSandbox((sb) => sb && { entries: [...sb.entries.slice(0, sb.cursor + 1), e], cursor: sb.cursor + 1 })
  }, [])

  // play `uci` in analysis on top of `base` (the current analysis, or a fresh one from a drill position)
  const analyseMove = useCallback(async (base: Sandbox, uci: string) => {
    const from = base.entries[base.cursor].fen
    const opt = playLine(from, [uci])[0]
    if (!opt) return
    const at = base.cursor
    // instantly; the verdict is filled in below
    setSandbox({ entries: [...base.entries.slice(0, at + 1), { fen: opt.fen, last: uci }], cursor: at + 1 })
    setBusy(true)
    setPreview(null)
    setHint(null)
    try {
      const r = await api.egGrade(from, uci)
      setSandbox((sb) => {
        if (!sb || sb.entries[at + 1]?.fen !== opt.fen) return sb
        const entries = [...sb.entries]
        entries[at + 1] = { fen: r.fen, last: uci, grade: r.grade }
        return { ...sb, entries }
      })
    } catch (e) {
      toast.error((e as Error).message)
      setSandbox((sb) => sb && { entries: sb.entries.slice(0, at + 1), cursor: at })
    } finally {
      setBusy(false)
    }
  }, [])
  const sbMove = useCallback((uci: string) => { if (sandbox) analyseMove(sandbox, uci) }, [sandbox, analyseMove])

  // drag in the drill: your move → graded drill move; anything else (the opponent's side, or a paused drill)
  // → straight into free analysis from this position
  const onMove = useCallback((from: Key, to: Key) => {
    const mode = canMove ? 'drill' : 'auto'
    if (isPromotion(fen, from, to)) { setPromo({ from, to, mode }); return }
    if (mode === 'drill') submit(`${from}${to}`)
    else analyseMove({ entries: [{ fen }], cursor: 0 }, `${from}${to}`)
  }, [fen, submit, canMove, analyseMove])
  const movable = useMemo(() => (drill && !busy ? { color: turn, dests, onMove } : undefined), [drill, busy, turn, dests, onMove])

  // several moves at once (clicking into an engine line); each gets its exact verdict
  const sbPlayLine = async (ucis: string[]) => {
    if (!sandbox) return
    const steps = playLine(sbFen, ucis)
    const at = sandbox.cursor
    const fens = [sbFen, ...steps.map((st) => st.fen)]
    setSandbox({ entries: [...sandbox.entries.slice(0, at + 1), ...steps.map((st) => ({ fen: st.fen, last: st.uci }))], cursor: at + steps.length })
    const grades = await Promise.all(steps.map((st, i) => api.egGrade(fens[i], st.uci).catch(() => null)))
    setSandbox((sb) => {
      if (!sb || sb.entries[at + steps.length]?.fen !== fens[steps.length]) return sb
      const entries = [...sb.entries]
      grades.forEach((g, i) => { if (g) entries[at + 1 + i] = { ...entries[at + 1 + i], grade: g.grade } })
      return { ...sb, entries }
    })
  }

  const sbReply = async () => {
    setBusy(true)
    try {
      const r = await api.egReply(sbFen)
      if (r.reply) {
        const g = await api.egGrade(sbFen, r.reply.uci)
        sbPush({ fen: r.reply.fen, last: r.reply.uci, grade: g.grade })
      }
    } finally {
      setBusy(false)
    }
  }

  const inSandbox = !!sandbox
  useEffect(() => {
    if (!inSandbox) { setSbPos(null); setSbEngine(null); return }
    const ac = new AbortController()
    api.egPosition(sbFen, ac.signal).then(setSbPos).catch(() => {})
    // engine eval + top 2 lines (debounced; stepping quickly through moves doesn't queue work)
    const t = setTimeout(() => api.analyse(sbFen, ac.signal, 2).then(setSbEngine).catch(() => {}), 250)
    return () => { clearTimeout(t); ac.abort() }
  }, [inSandbox, sbFen])
  const sbLines = sbEngine?.fen === sbFen ? sbEngine.lines : []
  const sbWhiteWin = sbLines[0] ? (sbTurn === 'white' ? sbLines[0].win : 100 - sbLines[0].win) : 50
  const evalWord = (e: string) => (e === '+TB' ? 'White wins' : e === '-TB' ? 'Black wins' : e)

  const sbDests = useMemo(() => legalDests(sbFen), [sbFen])
  const sbOnMove = useCallback((from: Key, to: Key) => {
    if (isPromotion(sbFen, from, to)) setPromo({ from, to, mode: 'analysis' })
    else sbMove(`${from}${to}`)
  }, [sbFen, sbMove])
  const sbMovable = useMemo(() => (sandbox && !busy ? { color: sbTurn, dests: sbDests, onMove: sbOnMove } : undefined),
    [sandbox, busy, sbTurn, sbDests, sbOnMove])

  // step back to the position before your last move (nothing is deleted: → brings it back)
  const takeBack = () => {
    let i = cursor
    while (i > 0 && !history[i].grade) i--
    setCursor(Math.max(0, i - 1))
    setPreview(null)
    setHint(null)
  }

  const showHint = async () => {
    const h = await api.egHint(fen)
    if (h.best) setHint(h.best.uci)
  }

  const shapes: DrawShape[] = useMemo(() => {
    if (preview?.compare) {
      const [po, pd] = uciKeys(preview.compare.played)
      const [bo, bd] = uciKeys(preview.compare.best)
      return [{ orig: po, dest: pd, brush: 'red' }, { orig: bo, dest: bd, brush: 'green' }]
    }
    if (!hint || preview) return []
    const [o, d] = uciKeys(hint)
    return [{ orig: o, dest: d, brush: 'green' }]
  }, [hint, preview])

  // a clicked line takes over the board until Esc / "back to the drill"
  const pv = useMemo(() => {
    if (!preview) return null
    const st = preview.idx >= 0 ? playLine(preview.base, preview.ucis)[preview.idx] : null
    return { fen: st?.fen ?? preview.base, last: st?.uci }
  }, [preview])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('textarea, input, [role="dialog"]')) return
      if (!preview && sandbox) {
        const n = sandbox.entries.length
        if (e.key === 'ArrowLeft') setSandbox({ ...sandbox, cursor: Math.max(0, sandbox.cursor - 1) })
        else if (e.key === 'ArrowRight') setSandbox({ ...sandbox, cursor: Math.min(n - 1, sandbox.cursor + 1) })
        else if (e.key === 'Home') setSandbox({ ...sandbox, cursor: 0 })
        else if (e.key === 'End') setSandbox({ ...sandbox, cursor: n - 1 })
        else if (e.key === 'Escape') setSandbox(null)
        else return
        e.preventDefault()
        return
      }
      if (!preview) {
        if (e.key === 'ArrowLeft') setCursor((c) => Math.max(0, c - 1))
        else if (e.key === 'ArrowRight') setCursor((c) => Math.min(history.length - 1, c + 1))
        else if (e.key === 'Home') setCursor(0)
        else if (e.key === 'End') setCursor(history.length - 1)
        else return
        setHint(null)
        e.preventDefault()
        return
      }
      const len = playLine(preview.base, preview.ucis).length
      if (e.key === 'ArrowRight') setPreview({ ...preview, idx: Math.min(len - 1, preview.idx + 1), compare: undefined })
      else if (e.key === 'ArrowLeft') setPreview({ ...preview, idx: Math.max(-1, preview.idx - 1), compare: undefined })
      else if (e.key === 'Escape') setPreview(null)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview, history.length, sandbox])

  // the move strip under the board (drill or analysis); green = kept the result, red = lost it
  const strip = (entries: Entry[], at: number, jump: (i: number) => void) => (
    <div className="flex max-w-[min(100%,calc(100vh-11rem))] flex-wrap justify-center gap-x-1 gap-y-0.5 font-mono text-sm">
      {entries.map((h, i) => {
        if (i === 0 || !h.last) return null
        const st = playLine(entries[i - 1].fen, [h.last])[0]
        if (!st) return null
        const label = st.label.endsWith('...') && i > 1 ? '' : st.label
        return (
          <button key={i} onClick={() => jump(i)}
            title={h.grade ? (h.grade.kept ? 'kept the result' : 'lost the result') : "opponent's move"}
            className={cn('rounded px-1 hover:bg-accent', i === at && 'bg-primary/20 font-semibold', i > at && 'opacity-50',
              h.grade && (h.grade.kept ? 'text-judge-best' : 'text-judge-blunder'))}>
            {label && <span className="text-muted-foreground">{label}</span>}{st.san}
          </button>
        )
      })}
    </div>
  )

  const stepBack = () => {
    if (sandbox) setSandbox({ ...sandbox, cursor: Math.max(0, sandbox.cursor - 1) })
    else setCursor((c) => Math.max(0, c - 1))
    setHint(null)
  }
  const stepFwd = () => {
    if (sandbox) setSandbox({ ...sandbox, cursor: Math.min(sandbox.entries.length - 1, sandbox.cursor + 1) })
    else setCursor((c) => Math.min(history.length - 1, c + 1))
    setHint(null)
  }
  const boardFen = pv?.fen ?? (sandbox ? sbFen : fen)
  const boardLast = pv ? pv.last : sandbox ? sbEntry?.last : current?.last

  const byCat = useMemo(() => {
    const m = new Map<string, Lesson[]>()
    for (const l of lessons) m.set(l.category, [...(m.get(l.category) ?? []), l])
    return [...m.entries()]
  }, [lessons])

  const item = (d: Drill, goalBadge: string) => (
    <li key={d.key}>
      <button onClick={() => start(d)}
        className={cn('flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm hover:bg-accent',
          drill?.key === d.key && 'bg-accent ring-1 ring-primary/40')}>
        <span className="min-w-0 flex-1 truncate">{d.title}</span>
        <Badge variant="outline" className="h-4 px-1 text-[10px] font-normal">{goalBadge}</Badge>
        {solved.has(d.key) && <CheckCircle2 className="size-3.5 text-judge-best" />}
      </button>
    </li>
  )

  return (
    <div className="flex min-h-0 flex-1">
      {/* lesson list */}
      <aside className="flex w-72 shrink-0 flex-col border-r">
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-4 p-3">
            {mine.length > 0 && (
              <section>
                <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">From your games</div>
                <ul className="space-y-0.5">{mine.map((m) => item(fromMistake(m), m.goal === 'win' ? 'win' : 'hold'))}</ul>
              </section>
            )}
            {byCat.map(([cat, ls]) => (
              <section key={cat}>
                <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">{cat}</div>
                <ul className="space-y-0.5">{ls.map((l) => item(fromLesson(l), l.goal === 'win' ? 'win' : 'hold'))}</ul>
              </section>
            ))}
          </div>
        </ScrollArea>
      </aside>

      {/* board */}
      <div className="flex min-w-0 flex-1 flex-col items-center gap-3 p-4">
        <div className="relative flex w-full max-w-[min(100%,calc(100vh-11rem))] gap-2">
          <div className={cn('flex transition-opacity', sandbox ? 'opacity-100' : 'invisible opacity-0')}>
            <EvalBar whiteWin={sbWhiteWin} label={sbLines[0]?.eval.replace(/^\+/, '') ?? ''} orientation={drill?.you ?? 'white'} />
          </div>
          <div className={cn('min-w-0 flex-1', sandbox && 'board-analysis')}>
            <Board fen={boardFen} orientation={drill?.you ?? 'white'} lastMove={boardLast ? uciKeys(boardLast) : undefined}
              shapes={shapes} check={inCheck(boardFen)} movable={pv ? undefined : sandbox ? sbMovable : movable} />
          </div>
          {sandbox && (
            <Badge className="pointer-events-none absolute top-2 right-2 z-10 gap-1 bg-[#5f7773] text-white shadow">
              <FlaskConical className="size-3" /> Analysis
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" title="Back (←)" onClick={stepBack}
            disabled={sandbox ? sandbox.cursor === 0 : cursor === 0}><ChevronLeft /></Button>
          <Button variant="outline" size="icon" title="Forward (→)" onClick={stepFwd}
            disabled={sandbox ? sandbox.cursor === sandbox.entries.length - 1 : atEnd}><ChevronRight /></Button>
          {sandbox ? (
            <Button variant="outline" size="sm" onClick={() => setSandbox(null)}><X /> Back to the drill</Button>
          ) : (
            <>
              <Button variant="outline" size="sm" disabled={busy || cursor === 0} onClick={takeBack}><Undo2 /> Take back</Button>
              <Button variant="outline" size="sm" disabled={busy || !drill} onClick={() => drill && start(drill)}><RotateCcw /> Restart</Button>
              <Button variant="outline" size="sm" disabled={!canMove} onClick={showHint}><Lightbulb /> Hint</Button>
              <Button variant="outline" size="sm" disabled={!drill} onClick={() => enterSandbox(fen)}><FlaskConical /> Analyse</Button>
            </>
          )}
        </div>
        {sandbox
          ? sandbox.entries.length > 1 && strip(sandbox.entries, sandbox.cursor, (i) => { setSandbox({ ...sandbox, cursor: i }); setPreview(null) })
          : history.length > 1 && strip(history, cursor, (i) => { setCursor(i); setPreview(null); setHint(null) })}
        {preview && (
          <div className="flex items-center gap-2 rounded-md border border-primary/50 bg-primary/10 px-3 py-1.5 text-sm">
            Showing: <b>{preview.title}</b> — ← → to step
            <Button variant="ghost" size="xs" onClick={() => setPreview(null)}>Back (Esc)</Button>
          </div>
        )}
      </div>

      {/* lesson + feedback */}
      <div className="flex w-[24rem] shrink-0 flex-col gap-3 overflow-y-auto p-4 pl-0">
        {drill && (
          <div className="space-y-2 rounded-lg border bg-card p-4">
            <div className="text-xs text-muted-foreground">{drill.subtitle}</div>
            <div className="font-medium">{drill.title}</div>
            <div className="text-sm">
              You play <b>{drill.you}</b>. Goal: <b className="text-primary">
                {drill.goal === 'win' ? 'win (mate, or promote with the win intact)' : `hold the draw for ${drill.hold} moves`}</b>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">{drill.idea}</p>
            {drill.answer && <Spoiler id={drill.key} label="Show the answer"><p>{drill.answer}</p></Spoiler>}
          </div>
        )}

        {sandbox ? (
          <div className="space-y-3 rounded-lg border border-judge-only/50 bg-card p-4">
            <div className="flex items-center gap-2 text-sm">
              <FlaskConical className="size-4 text-judge-only" />
              <span className="font-medium">Free analysis</span>
              {busy && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
              <Button variant="ghost" size="xs" className="ml-auto" onClick={() => setSandbox(null)}>Back to the drill (Esc)</Button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Move for either side (or just drag a piece during a drill). Every move is judged exactly by the
              tablebase; the engine lines show how Stockfish would continue. Your drill is untouched.
            </p>
            <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
              {sbPos?.game_over ? <>Game over: <b>{sbPos.game_over}</b></>
                : sbPos?.result ? <>{SIDE_NAME(sbTurn)} to move. With perfect play: <b className={cn(
                    sbPos.result === 'draw' ? 'text-foreground' : (sbPos.result === 'win') === (sbTurn === 'white') ? 'text-judge-best' : 'text-judge-blunder')}>
                    {sbPos.result === 'draw' ? 'draw' : `${SIDE_NAME(sbPos.result === 'win' ? sbTurn : other(sbTurn))} wins`}</b></>
                : <Loader2 className="size-3.5 animate-spin" />}
            </div>
            <div className="min-h-[3.25rem] space-y-1">
              {sbLines.map((l, i) => {
                const ps = playLine(sbFen, l.uci).slice(0, 8)
                return (
                  <div key={i} className="flex items-start gap-2">
                    <span className="mt-0.5 min-w-12 shrink-0 rounded bg-muted px-1 py-0.5 text-center font-mono text-xs font-semibold">
                      {evalWord(l.eval)}
                    </span>
                    <div className="flex min-w-0 flex-wrap gap-x-1 gap-y-0.5 font-mono text-xs">
                      {ps.map((st, j) => (
                        <button key={j} onClick={() => sbPlayLine(l.uci.slice(0, j + 1))} title="Play up to this move"
                          className={cn('rounded px-0.5 hover:bg-accent', j === 0 && 'font-semibold text-primary')}>
                          {st.label && <span className="text-muted-foreground">{st.label}</span>}{st.san}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
              {!sbLines.length && !sbPos?.game_over && <div className="text-xs text-muted-foreground">Engine thinking…</div>}
            </div>
            {sbGrade && (
              <EndgameVerdict grade={sbGrade} who={`${SIDE_NAME(other(sbTurn))}'s`} opponent={SIDE_NAME(sbTurn)}
                preview={preview} onPreview={setPreview} />
            )}
            {!sbPos?.game_over && (
              <Button variant="outline" size="sm" disabled={busy} onClick={sbReply}>
                <Bot /> Best move for {SIDE_NAME(sbTurn)}
              </Button>
            )}
            {sbPos && sbPos.moves.length > 0 && (
              <Spoiler id={sbFen} label={`What every ${SIDE_NAME(sbTurn)} move does`}>
                {(['win', 'draw', 'loss'] as const).map((r) => {
                  const ms = sbPos.moves.filter((m) => m.result === r)
                  if (!ms.length) return null
                  return (
                    <div key={r} className="space-y-1">
                      <div className="text-xs text-muted-foreground">{r === 'win' ? 'Wins' : r === 'draw' ? 'Draws' : 'Loses'}</div>
                      <div className="flex flex-wrap gap-1">
                        {ms.map((m) => (
                          <button key={m.uci} onClick={() => sbMove(m.uci)}
                            className={cn('rounded-md border px-1.5 py-0.5 font-mono text-xs hover:bg-accent',
                              r === 'win' ? 'text-judge-best' : r === 'loss' ? 'text-judge-blunder' : '')}>
                            {m.san}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </Spoiler>
            )}
          </div>
        ) : (
          <div className="space-y-3 rounded-lg border bg-card p-4">
            <div className="flex items-center gap-2 text-sm">
              <span className="font-medium">Your moves</span>
              <span className="text-muted-foreground">{yourMoves}{drill?.goal === 'draw' ? ` / ${drill.hold}` : ''}</span>
              {busy && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
              <span className="ml-auto text-xs text-muted-foreground">
                {state === 'solved' ? 'Solved' : state === 'failed' ? 'Game over: press ← to go back'
                  : canMove ? (atEnd ? 'Your move' : 'Your move (replaces what came after)')
                  : mistakeOpen ? 'Take back?' : busy ? 'Opponent…' : '← → to step'}
              </span>
            </div>

            {state === 'solved' && (
              <div className="flex items-center gap-2 rounded-md bg-judge-best/15 p-3 text-sm">
                <Trophy className="size-4 text-judge-best" /> Solved. The perfect defender couldn't stop you.
              </div>
            )}

            {grade && drill && (
              <EndgameVerdict grade={grade} opponent={SIDE_NAME(other(drill.you))} preview={preview} onPreview={setPreview}
                actions={!grade.kept && (
                  <div className="flex flex-wrap gap-2">
                    {state === 'ongoing' && <Button size="sm" onClick={takeBack}><Undo2 /> Take back and retry</Button>}
                    <Button size="sm" variant="outline" onClick={() => enterSandbox(fen)}><FlaskConical /> Try moves here</Button>
                    {mistakeOpen && <Button size="sm" variant="outline" onClick={() => opponentMoves(fen, cursor)}>Play on</Button>}
                  </div>
                )} />
            )}
            {!grade && state === 'ongoing' && (
              <p className="text-xs text-muted-foreground">
                Every move is checked against the tablebase, an exact database of all positions with 5 or fewer pieces.
                The opponent always plays its best move.
              </p>
            )}
          </div>
        )}
      </div>

      <PromotionDialog open={!!promo} onCancel={() => setPromo(null)}
        onPick={(p) => {
          if (promo) {
            const u = `${promo.from}${promo.to}${p}`
            if (promo.mode === 'drill') submit(u)
            else if (promo.mode === 'analysis') sbMove(u)
            else analyseMove({ entries: [{ fen }], cursor: 0 }, u)
          }
          setPromo(null)
        }} />
    </div>
  )
}
