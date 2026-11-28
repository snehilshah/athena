import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import {
  ChessBishop, ChessKnight, ChessQueen, ChessRook, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight,
  ClipboardPaste, FlipVertical2, Loader2, RotateCcw,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, type Analysis, type MoveExplanation } from '@/api'
import { inCheck, isPromotion, legalDests, playLine, sideToMove, START_FEN, uciKeys, validFen } from '@/chess'
import { Board } from '@/components/Board'
import { EvalBar } from '@/components/EvalBar'
import { Explanation, type Preview } from '@/components/Explanation'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

const PROMO = [
  { p: 'q', icon: ChessQueen, name: 'Queen' },
  { p: 'r', icon: ChessRook, name: 'Rook' },
  { p: 'b', icon: ChessBishop, name: 'Bishop' },
  { p: 'n', icon: ChessKnight, name: 'Knight' },
]

/**
 * Explore: a free board. Play any move (or click an engine line) and get a live eval plus
 * an explanation of the move you just made. URL: /explore?fen=<start>&moves=e2e4,e7e5&ply=2
 */
export function ExplorePage() {
  const [params, setParams] = useSearchParams()
  const [startFen, setStartFen] = useState(() => {
    const f = params.get('fen')
    return f && validFen(f) ? f : START_FEN
  })
  const [moves, setMoves] = useState<string[]>(() => (params.get('moves') ?? '').split(',').filter(Boolean))
  const [cursor, setCursor] = useState(() => Number(params.get('ply') ?? moves.length))
  const [orientation, setOrientation] = useState<'white' | 'black'>(() => sideToMove(startFen))
  const [engineOn, setEngineOn] = useState(true)
  const [arrows, setArrows] = useState(true)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [thinking, setThinking] = useState(false)
  const [explanation, setExplanation] = useState<MoveExplanation | null>(null)
  const [explaining, setExplaining] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [promo, setPromo] = useState<{ from: Key; to: Key } | null>(null)
  const [fenOpen, setFenOpen] = useState(false)
  const [fenInput, setFenInput] = useState('')
  const explainCache = useRef(new Map<string, MoveExplanation>())

  const steps = useMemo(() => playLine(startFen, moves), [startFen, moves])
  const fen = cursor === 0 ? startFen : steps[cursor - 1]?.fen ?? startFen
  const prevFen = cursor <= 1 ? startFen : steps[cursor - 2].fen

  // keep the URL shareable
  useEffect(() => {
    const p: Record<string, string> = {}
    if (startFen !== START_FEN) p.fen = startFen
    if (moves.length) p.moves = moves.join(',')
    if (cursor !== moves.length) p.ply = String(cursor)
    setParams(p, { replace: true })
  }, [startFen, moves, cursor, setParams])

  // live engine for the current position (debounced, stale requests cancelled)
  useEffect(() => {
    if (!engineOn) {
      setAnalysis(null)
      return
    }
    const ctl = new AbortController()
    const t = setTimeout(() => {
      setThinking(true)
      api.analyse(fen, ctl.signal)
        .then(setAnalysis)
        .catch((e) => { if (e.name !== 'AbortError') toast.error(e.message) })
        .finally(() => setThinking(false))
    }, 250)
    return () => { clearTimeout(t); ctl.abort() }
  }, [fen, engineOn])

  // explanation of the move that led here
  useEffect(() => {
    setPreview(null)
    if (cursor === 0 || !engineOn) {
      setExplanation(null)
      return
    }
    const uci = moves[cursor - 1]
    const key = `${prevFen}|${uci}`
    const hit = explainCache.current.get(key)
    if (hit) {
      setExplanation(hit)
      return
    }
    setExplanation(null)
    const ctl = new AbortController()
    const t = setTimeout(() => {
      setExplaining(true)
      api.explain(prevFen, uci, ctl.signal)
        .then((e) => { explainCache.current.set(key, e); setExplanation(e) })
        .catch((e) => { if (e.name !== 'AbortError') toast.error(e.message) })
        .finally(() => setExplaining(false))
    }, 350)
    return () => { clearTimeout(t); ctl.abort() }
  }, [cursor, moves, prevFen, engineOn])

  const play = useCallback((uci: string) => {
    setMoves((ms) => [...ms.slice(0, cursor), uci])
    setCursor((c) => c + 1)
  }, [cursor])

  const playLineFrom = (ucis: string[]) => {
    setMoves((ms) => [...ms.slice(0, cursor), ...ucis])
    setCursor((c) => c + ucis.length)
  }

  const onMove = useCallback((from: Key, to: Key) => {
    if (isPromotion(fen, from, to)) setPromo({ from, to })
    else play(`${from}${to}`)
  }, [fen, play])

  const turn = sideToMove(fen)
  const dests = useMemo(() => legalDests(fen), [fen])
  const movable = useMemo(() => ({ color: turn, dests, onMove }), [turn, dests, onMove])

  // board view (a preview of an explanation line takes over the board until Esc)
  const view = useMemo(() => {
    if (preview) {
      const ps = playLine(preview.base, preview.ucis)
      const st = preview.idx >= 0 ? ps[preview.idx] : null
      const shapes: DrawShape[] = []
      if (preview.compare) {
        const [po, pd] = uciKeys(preview.compare.played)
        const [bo, bd] = uciKeys(preview.compare.best)
        shapes.push({ orig: po, dest: pd, brush: 'red' }, { orig: bo, dest: bd, brush: 'green' })
      }
      return { fen: st?.fen ?? preview.base, lastMove: st ? uciKeys(st.uci) : undefined, shapes, playable: false }
    }
    // Engine arrows like Lichess: thick blue = best move; thinner grey = other good moves,
    // thinner the further they fall behind (hidden if more than 10% worse).
    const shapes: DrawShape[] = []
    const ls = arrows && analysis?.fen === fen ? analysis.lines : []
    ls.forEach((l, i) => {
      if (!l.uci[0]) return
      const gap = ls[0].win - l.win
      if (i > 0 && gap > 10) return
      const [o, d] = uciKeys(l.uci[0])
      shapes.push(i === 0
        ? { orig: o, dest: d, brush: 'paleBlue' }
        : { orig: o, dest: d, brush: 'paleGrey', modifiers: { lineWidth: Math.round(9 - gap / 2) } })
    })
    return { fen, lastMove: cursor > 0 ? uciKeys(moves[cursor - 1]) : undefined, shapes, playable: true }
  }, [preview, fen, analysis, cursor, moves, arrows])

  const step = useCallback((d: number) => {
    if (preview) {
      const len = playLine(preview.base, preview.ucis).length
      setPreview({ ...preview, idx: Math.max(-1, Math.min(len - 1, preview.idx + d)), compare: undefined })
    } else {
      setCursor((c) => Math.max(0, Math.min(moves.length, c + d)))
    }
  }, [preview, moves.length])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('textarea, input, [role="dialog"]')) return
      if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'Home') { setPreview(null); setCursor(0) }
      else if (e.key === 'End') { setPreview(null); setCursor(moves.length) }
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'))
      else if (e.key === 'Escape') setPreview(null)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step, moves.length])

  const reset = (f = START_FEN) => {
    setStartFen(f)
    setMoves([])
    setCursor(0)
    setPreview(null)
    setOrientation(sideToMove(f))
  }

  const lines = analysis?.fen === fen ? analysis.lines : []
  const top = lines[0]
  const whiteWin = top ? (turn === 'white' ? top.win : 100 - top.win) : 50

  return (
    <div className="flex min-h-0 flex-1 gap-4 p-4">
      {/* board column */}
      <div className="flex min-w-0 flex-1 flex-col items-center gap-3">
        <div className="flex w-full max-w-[min(100%,calc(100vh-11rem))] gap-2">
          <EvalBar whiteWin={whiteWin} label={top?.eval.replace(/^\+/, '') ?? ''} orientation={orientation} />
          <div className="min-w-0 flex-1">
            <Board fen={view.fen} orientation={orientation} lastMove={view.lastMove} shapes={view.shapes}
              check={inCheck(view.fen)} movable={view.playable ? movable : undefined} />
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" onClick={() => { setPreview(null); setCursor(0) }} title="Start (Home)"><ChevronFirst /></Button>
          <Button variant="outline" size="icon" onClick={() => step(-1)} title="Back (←)"><ChevronLeft /></Button>
          <Button variant="outline" size="icon" onClick={() => step(1)} title="Forward (→)"><ChevronRight /></Button>
          <Button variant="outline" size="icon" onClick={() => { setPreview(null); setCursor(moves.length) }} title="End (End)"><ChevronLast /></Button>
          <Button variant="outline" size="icon" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip (F)"><FlipVertical2 /></Button>
          <span className="mx-1 h-5 w-px bg-border" />
          <Button variant="outline" size="sm" onClick={() => reset()} title="Back to the starting position"><RotateCcw /> New board</Button>
          <Button variant="outline" size="sm" onClick={() => { setFenInput(fen); setFenOpen(true) }}><ClipboardPaste /> Position…</Button>
        </div>
        {preview && (
          <div className="flex items-center gap-2 rounded-md border border-primary/50 bg-primary/10 px-3 py-1.5 text-sm">
            Previewing: <b>{preview.title}</b> — ← → to step, <b>Esc</b> to go back to your board
          </div>
        )}
      </div>

      {/* side panel */}
      <div className="flex w-[26rem] shrink-0 flex-col gap-3">
        {/* engine */}
        <div className="shrink-0 space-y-2 rounded-lg border bg-card p-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">Engine</span>
            {thinking && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
            <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
              arrows
              <Switch checked={arrows} onCheckedChange={setArrows} disabled={!engineOn} />
            </label>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              {engineOn ? 'on' : 'off'}
              <Switch checked={engineOn} onCheckedChange={setEngineOn} />
            </label>
          </div>
          {analysis?.opening && analysis.fen === fen && (
            <div className="text-xs"><span className="text-muted-foreground">{analysis.opening.eco}</span> {analysis.opening.name}</div>
          )}
          {analysis?.tablebase && analysis.fen === fen && (
            <div className="text-xs">
              <span className="font-medium text-judge-only">Tablebase:</span> {turn} to move{' '}
              <b>{analysis.tablebase.result === 'win' ? 'wins' : analysis.tablebase.result === 'loss' ? 'loses' : 'draws'}</b>
              {' '}with best play. Moves that keep it:{' '}
              {analysis.tablebase.moves.filter((m) => m.result === analysis.tablebase!.result).map((m) => m.san).join(', ')}
            </div>
          )}
          {analysis?.game_over && analysis.fen === fen && <div className="text-sm">Game over: {analysis.game_over}</div>}
          {!engineOn && <p className="text-xs text-muted-foreground">Engine paused: no CPU used. Turn it on for evals and explanations.</p>}
          <div className="min-h-[5.5rem] space-y-1">
            {lines.map((l, i) => {
              const ps = playLine(fen, l.uci).slice(0, 8)
              return (
                <div key={i} className="flex items-start gap-2">
                  <span className="mt-0.5 w-12 shrink-0 rounded bg-muted px-1 py-0.5 text-center font-mono text-xs font-semibold"
                    title={`${turn} winning chances: ${l.win.toFixed(0)}%`}>{l.eval}</span>
                  <div className="flex min-w-0 flex-wrap gap-x-1 gap-y-0.5 font-mono text-xs">
                    {ps.map((s, j) => (
                      <button key={j} onClick={() => playLineFrom(l.uci.slice(0, j + 1))} title="Play up to this move"
                        className={cn('rounded px-0.5 hover:bg-accent', j === 0 && 'font-semibold text-primary')}>
                        {s.label && <span className="text-muted-foreground">{s.label}</span>}{s.san}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* your line */}
        <div className="shrink-0 rounded-lg border bg-card">
          <div className="border-b px-3 py-1.5 text-xs font-medium text-muted-foreground">Your line</div>
          <ScrollArea className="h-20">
            <div className="flex flex-wrap gap-x-1 gap-y-0.5 p-2 font-mono text-sm">
              {steps.length === 0 && <span className="text-xs text-muted-foreground">Drag a piece to make a move.</span>}
              {steps.map((s, i) => (
                <button key={i} onClick={() => { setPreview(null); setCursor(i + 1) }}
                  className={cn('rounded px-1 hover:bg-accent', i + 1 === cursor && 'bg-primary/20 font-semibold',
                    i + 1 > cursor && 'text-muted-foreground')}>
                  {s.label && <span className="text-muted-foreground">{s.label}</span>}{s.san}
                </button>
              ))}
            </div>
          </ScrollArea>
        </div>

        {/* explanation of the last move */}
        <ScrollArea className="min-h-0 flex-1 rounded-lg border bg-card">
          {explaining && !explanation ? (
            <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Working out why…</p>
          ) : (
            <Explanation m={explanation} you={null} preview={preview} onPreview={setPreview}
              emptyText={engineOn ? 'Make a move and Athena explains it here.' : 'Turn the engine on to get explanations.'} />
          )}
        </ScrollArea>
      </div>

      {/* promotion picker */}
      <Dialog open={!!promo} onOpenChange={(o) => !o && setPromo(null)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader><DialogTitle>Promote to</DialogTitle></DialogHeader>
          <div className="grid grid-cols-4 gap-2">
            {PROMO.map(({ p, icon: Icon, name }) => (
              <Button key={p} variant="outline" className="h-14" title={name}
                onClick={() => { if (promo) play(`${promo.from}${promo.to}${p}`); setPromo(null) }}>
                <Icon className="size-7" />
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* load a position */}
      <Dialog open={fenOpen} onOpenChange={setFenOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set up a position</DialogTitle>
            <DialogDescription>Paste a FEN (the one-line position code chess sites can copy for you).</DialogDescription>
          </DialogHeader>
          <Input value={fenInput} onChange={(e) => setFenInput(e.target.value)} className="font-mono text-xs" />
          <DialogFooter>
            <Button onClick={() => navigator.clipboard.writeText(fen).then(() => toast.success('FEN copied'))} variant="outline">
              Copy current
            </Button>
            <Button disabled={!validFen(fenInput.trim())} onClick={() => { reset(fenInput.trim()); setFenOpen(false) }}>Load</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
