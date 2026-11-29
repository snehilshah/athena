import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { CheckCircle2, ChevronLeft, ChevronRight, CircleX, Lightbulb, Loader2, RotateCcw, Trophy, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, type EgGrade, type EndgameMistake, type Lesson, type Side } from '@/api'
import { inCheck, isPromotion, legalDests, playLine, sideToMove, uciKeys } from '@/chess'
import { Board } from '@/components/Board'
import { LineChips, type Preview } from '@/components/LineChips'
import { PromotionDialog } from '@/components/PromotionDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn, replaceQuery } from '@/lib/utils'

type Status = 'ongoing' | 'solved' | 'failed'
interface Entry { fen: string; last?: string; grade?: EgGrade; status?: Status }

interface Drill {
  key: string // lesson id or "mine:<game>"
  title: string
  subtitle: string
  fen: string
  you: Side
  goal: 'win' | 'draw'
  idea: string
  hold: number
}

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
      `Moves that kept ${RESULT_WORD[m.from]}: ${m.keepers.join(', ')}. Now try it yourself.`,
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
  const [promo, setPromo] = useState<{ from: Key; to: Key } | null>(null)
  const [solved, setSolved] = useState(loadSolved)
  const [preview, setPreview] = useState<Preview | null>(null)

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
  const grade = gradeIdx > 0 ? history[gradeIdx].grade! : null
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
    } finally {
      setBusy(false)
    }
  }, [drill, fen, yourMoves, solved, cursor])

  const onMove = useCallback((from: Key, to: Key) => {
    if (isPromotion(fen, from, to)) setPromo({ from, to })
    else submit(`${from}${to}`)
  }, [fen, submit])

  // right after a result-losing move: offer take back / play on (you can still just press ←)
  const mistakeOpen = !!grade && !grade.kept && atEnd && gradeIdx === cursor && state === 'ongoing'
  const canMove = !!drill && turn === drill.you && !busy && state === 'ongoing' && !mistakeOpen
  const dests = useMemo(() => legalDests(fen), [fen])
  const movable = useMemo(() => (canMove ? { color: turn, dests, onMove } : undefined), [canMove, turn, dests, onMove])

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
  }, [preview, history.length])

  // SAN of each move in the history, for the move strip
  const sans = useMemo(() => history.map((h, i) => {
    if (i === 0 || !h.last) return null
    const st = playLine(history[i - 1].fen, [h.last])[0]
    return st ? { san: st.san, label: st.label.endsWith('...') ? '' : st.label } : null
  }), [history])

  const afterFen = grade ? playLine(grade.fen_before, [grade.uci])[0]?.fen : undefined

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
        <div className="w-full max-w-[min(100%,calc(100vh-11rem))]">
          <Board fen={pv?.fen ?? fen} orientation={drill?.you ?? 'white'}
            lastMove={pv ? (pv.last ? uciKeys(pv.last) : undefined) : current?.last ? uciKeys(current.last) : undefined}
            shapes={shapes} check={inCheck(pv?.fen ?? fen)} movable={pv ? undefined : movable} />
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" disabled={cursor === 0} onClick={() => { setCursor((c) => c - 1); setHint(null) }} title="Back (←)"><ChevronLeft /></Button>
          <Button variant="outline" size="icon" disabled={atEnd} onClick={() => { setCursor((c) => c + 1); setHint(null) }} title="Forward (→)"><ChevronRight /></Button>
          <Button variant="outline" size="sm" disabled={busy || cursor === 0} onClick={takeBack}><Undo2 /> Take back</Button>
          <Button variant="outline" size="sm" disabled={busy || !drill} onClick={() => drill && start(drill)}><RotateCcw /> Restart</Button>
          <Button variant="outline" size="sm" disabled={!canMove} onClick={showHint}><Lightbulb /> Hint</Button>
        </div>
        {history.length > 1 && (
          <div className="flex max-w-[min(100%,calc(100vh-11rem))] flex-wrap justify-center gap-x-1 gap-y-0.5 font-mono text-sm">
            {history.map((h, i) => {
              const m = sans[i]
              if (!m) return null
              return (
                <button key={i} onClick={() => { setCursor(i); setPreview(null); setHint(null) }}
                  title={h.grade ? (h.grade.kept ? 'kept the result' : 'lost the result') : "opponent's move"}
                  className={cn('rounded px-1 hover:bg-accent', i === cursor && 'bg-primary/20 font-semibold',
                    i > cursor && 'opacity-50',
                    h.grade && (h.grade.kept ? 'text-judge-best' : 'text-judge-blunder'))}>
                  {m.label && <span className="text-muted-foreground">{m.label}</span>}{m.san}
                </button>
              )
            })}
          </div>
        )}
        {preview && (
          <div className="flex items-center gap-2 rounded-md border border-primary/50 bg-primary/10 px-3 py-1.5 text-sm">
            Showing: <b>{preview.title}</b> — ← → to step
            <Button variant="ghost" size="xs" onClick={() => setPreview(null)}>Back to the drill (Esc)</Button>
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
          </div>
        )}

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

          {grade && (
            grade.kept ? (
              <div className="flex gap-2 text-sm">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-judge-best" />
                <span>
                  <b className="font-mono">{grade.san}</b> keeps {RESULT_WORD[grade.before]}.
                  {grade.only_move && <> <b className="text-judge-only">The only move that does!</b></>}
                  {!grade.only_move && grade.best_san && grade.best_san !== grade.san && <> Fastest was <span className="font-mono">{grade.best_san}</span>.</>}
                  {grade.reasons.map((r, i) => <span key={i} className="mt-1 block text-muted-foreground">{r}</span>)}
                </span>
              </div>
            ) : (
              <div className="space-y-2 text-sm">
                <div className="flex gap-2">
                  <CircleX className="mt-0.5 size-4 shrink-0 text-judge-blunder" />
                  <span>
                    <b className="font-mono">{grade.san}</b> turns {RESULT_WORD[grade.before]} into {RESULT_WORD[grade.after ?? 'loss']}.
                    {' '}Moves that kept it: <span className="font-mono">{grade.keepers.join(', ')}</span>.
                  </span>
                </div>
                {grade.reasons.length > 0 && (
                  <ul className="space-y-1.5 leading-relaxed">
                    {grade.reasons.map((r, i) => (
                      <li key={i} className="flex gap-2"><span className="text-primary">•</span><span>{r}</span></li>
                    ))}
                  </ul>
                )}
                {grade.keeper && (
                  <Button variant="outline" size="sm" className="h-auto w-full justify-start py-1.5 whitespace-normal"
                    onClick={() => setPreview({ title: 'Before your move', base: grade.fen_before, ucis: [], idx: -1,
                      compare: { played: grade.uci, best: grade.keeper! } })}>
                    Show the position before: <span className="text-judge-blunder">{grade.san}</span> vs{' '}
                    <span className="text-judge-best">{grade.keepers[0]}</span>
                  </Button>
                )}
                {afterFen && (
                  <LineChips title={`What happens after ${grade.san} (perfect play)`} base={afterFen}
                    ucis={grade.line_after.map((x) => x.uci)} preview={preview} onPreview={setPreview} />
                )}
                <LineChips title={`With ${grade.keepers[0]} instead`} base={grade.fen_before}
                  ucis={grade.line_keeper.map((x) => x.uci)} preview={preview} onPreview={setPreview} />
                {state === 'ongoing' && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={takeBack}><Undo2 /> Take back and retry</Button>
                    <Button size="sm" variant="outline" onClick={() => opponentMoves(fen, cursor)}>Play on</Button>
                  </div>
                )}
              </div>
            )
          )}
          {!grade && state === 'ongoing' && (
            <p className="text-xs text-muted-foreground">
              Every move is checked against the tablebase, an exact database of all positions with 5 or fewer pieces.
              The opponent defends perfectly.
            </p>
          )}
        </div>
      </div>

      <PromotionDialog open={!!promo} onCancel={() => setPromo(null)}
        onPick={(p) => { if (promo) submit(`${promo.from}${promo.to}${p}`); setPromo(null) }} />
    </div>
  )
}
