import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import {
  ChevronFirst, ChevronLast, ChevronLeft, ChevronRight,
  ClipboardPaste, FlipVertical2, Loader2, RotateCcw,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, type Analysis, type MoveExplanation } from '@/api'
import { inCheck, isPromotion, legalDests, playLine, sideToMove, START_FEN, uciKeys, validFen } from '@/chess'
import { Board } from '@/components/Board'
import { EvalBar } from '@/components/EvalBar'
import { Explanation, type Preview } from '@/components/Explanation'
import { EngineLines, MoveStrip, PanelBody, PanelSection, SidePanel } from '@/components/SidePanel'
import { PromotionDialog } from '@/components/PromotionDialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { cn, replaceQuery } from '@/lib/utils'
import { useScreen } from '@/lib/ai'
import { BoardStage, PreviewNotice } from '@/components/BoardStage'
import { WhatNow } from '@/components/WhatNow'
import { reviewBadge } from '@/components/MoveBadge'
import { useBoardStyle } from '@/lib/boardStyle'
import { Fig } from '@/components/San'

/**
 * Explore: a free board. Play any move (or click an engine line) and get a live eval plus
 * an explanation of the move you just made. URL: /explore?fen=<start>&moves=e2e4,e7e5&ply=2
 */
export function ExplorePage() {
  const [params] = useSearchParams()
  const [startFen, setStartFen] = useState(() => {
    const f = params.get('fen')
    return f && validFen(f) ? f : START_FEN
  })
  const [moves, setMoves] = useState<string[]>(() => (params.get('moves') ?? '').split(',').filter(Boolean))
  const [cursor, setCursor] = useState(() => Number(params.get('ply') ?? moves.length))
  // which side is at the bottom survives a refresh (URL ?side=)
  const [orientation, setOrientation] = useState<'white' | 'black'>(() => (params.get('side') === 'black' ? 'black' : params.get('side') === 'white' ? 'white' : null) ?? sideToMove(startFen))
  const [engineOn, setEngineOn] = useState(true)
  const [arrows, setArrows] = useState(true)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [thinking, setThinking] = useState(false)
  const [explanation, setExplanation] = useState<MoveExplanation | null>(null)
  const { verdicts } = useBoardStyle()
  const [explaining, setExplaining] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [promo, setPromo] = useState<{ from: Key; to: Key } | null>(null)
  const [fenOpen, setFenOpen] = useState(false)
  const [fenInput, setFenInput] = useState('')
  const explainCache = useRef(new Map<string, MoveExplanation>())

  const steps = useMemo(() => playLine(startFen, moves), [startFen, moves])
  const fen = cursor === 0 ? startFen : steps[cursor - 1]?.fen ?? startFen
  const prevFen = cursor <= 1 ? startFen : steps[cursor - 2].fen

  useScreen({ page: 'explore', title: 'Free exploration', fen, start_fen: startFen, moves: moves.slice(0, cursor), you: orientation })

  // keep the URL shareable
  useEffect(() => {
    const p: Record<string, string> = {}
    if (startFen !== START_FEN) p.fen = startFen
    if (moves.length) p.moves = moves.join(',')
    if (cursor !== moves.length) p.ply = String(cursor)
    if (orientation !== sideToMove(startFen)) p.side = orientation
    replaceQuery(p)
  }, [startFen, moves, cursor, orientation])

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
      api.explain(prevFen, uci, ctl.signal, true)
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
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true) // capture: before tabs/switches grab the arrows
    return () => window.removeEventListener('keydown', onKey, true)
  }, [step, moves.length])

  const reset = (f = START_FEN) => {
    setStartFen(f)
    setMoves([])
    setCursor(0)
    setPreview(null)
    setOrientation(sideToMove(f))
  }

  const lines = analysis?.fen === fen ? analysis.lines : []
  const tb = analysis?.fen === fen ? analysis.tablebase : null
  const tbText = tb ? `${turn} to move ${tb.result === 'win' ? 'wins' : tb.result === 'loss' ? 'loses' : 'draws'} · keeps it: ${
    tb.moves.filter((m) => m.result === tb.result).map((m) => m.san).join(', ')}` : null
  const top = lines[0]
  // null = still thinking: the bar keeps its last value instead of dropping to even
  const whiteWin = top ? (turn === 'white' ? top.win : 100 - top.win) : engineOn ? null : 50

  return (
    <div className="flex min-h-0 flex-1">
      {/* left: the position, board tools, engine switches */}
      <aside className="flex w-72 shrink-0 flex-col gap-6 border-r p-4">
        <section>
          <div className="mb-1 text-xs font-medium text-muted-foreground">Position</div>
          <div className="min-h-10 text-sm" title={tbText ?? analysis?.opening?.name ?? ''}>
            {analysis?.game_over && analysis.fen === fen ? <>Game over: <b>{analysis.game_over}</b></>
              : tbText ? <span className="text-judge-only">{tbText}</span>
              : analysis?.opening && analysis.fen === fen ? <>{analysis.opening.name} <span className="text-muted-foreground">{analysis.opening.eco}</span></>
              : <span className="text-muted-foreground">{cursor === 0 && fen === START_FEN ? 'Starting position' : 'Your own line'}</span>}
          </div>
        </section>
        <section className="-mx-2 space-y-0.5">
          <Button variant="ghost" className="w-full justify-start" onClick={() => reset()}><RotateCcw /> New board</Button>
          <Button variant="ghost" className="w-full justify-start" onClick={() => { setFenInput(fen); setFenOpen(true) }}><ClipboardPaste /> Paste a position</Button>
        </section>
        <section className="space-y-3">
          <div className="text-xs font-medium text-muted-foreground">Engine</div>
          <label className="flex items-center justify-between text-sm">
            Engine <Switch checked={engineOn} onCheckedChange={setEngineOn} />
          </label>
          <label className="flex items-center justify-between text-sm">
            Arrows <Switch checked={arrows} onCheckedChange={setArrows} disabled={!engineOn} />
          </label>
        </section>
      </aside>

      <BoardStage
        bar={<EvalBar whiteWin={whiteWin} label={top?.eval.replace(/^\+/, '') ?? ''} orientation={orientation} />}
        board={<Board fen={view.fen} orientation={orientation} lastMove={view.lastMove} shapes={view.shapes}
          check={inCheck(view.fen)} movable={view.playable ? movable : undefined}
          badge={!preview && cursor > 0 && engineOn && verdicts
            ? { square: moves[cursor - 1].slice(2, 4) as Key, kind: explanation ? reviewBadge(explanation) : 'loading' } : null} />}
        nav={<>
          <Button variant="ghost" size="icon-sm" onClick={() => { setPreview(null); setCursor(0) }} title="Start (Home)"><ChevronFirst /></Button>
          <Button variant="ghost" size="icon-sm" onClick={() => step(-1)} title="Back (←)"><ChevronLeft /></Button>
          <Button variant="ghost" size="icon-sm" onClick={() => step(1)} title="Forward (→)"><ChevronRight /></Button>
          <Button variant="ghost" size="icon-sm" onClick={() => { setPreview(null); setCursor(moves.length) }} title="End (End)"><ChevronLast /></Button>
        </>}
        notice={preview && <PreviewNotice title={preview.title} onBack={() => setPreview(null)} />}
        actions={<Button variant="ghost" size="icon-sm" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip (F)"><FlipVertical2 /></Button>}
        below={
          <MoveStrip>
            {steps.map((s, i) => (
              <button key={i} onClick={() => { setPreview(null); setCursor(i + 1) }}
                ref={i + 1 === cursor ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                className={cn('shrink-0 rounded px-1 hover:bg-accent', i + 1 === cursor && 'bg-primary/20 font-semibold',
                  i + 1 > cursor && 'text-muted-foreground')}>
                {s.label && <span className="text-muted-foreground">{s.label}</span>}<Fig san={s.san} side={s.side} />
              </button>
            ))}
          </MoveStrip>
        }
      />

      {/* right: engine lines and the explanation */}
      <div className="flex min-h-0 shrink-0 p-4 pl-0">
        <SidePanel>
          <PanelSection>
            <div className="flex h-6 items-center gap-2">
              <span className="text-sm font-medium">Engine</span>
              {thinking && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
            </div>
          </PanelSection>
          <PanelSection>
            <EngineLines fen={fen} lines={lines} rows={3} onPlay={playLineFrom}
              placeholder={engineOn ? (thinking ? 'Thinking…' : '') : 'Engine is off.'} />
          </PanelSection>
          <PanelBody className="p-0">
            {explaining && !explanation ? (
              <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Working out why…</p>
            ) : (
              <Explanation m={explanation} you={null} preview={preview} onPreview={setPreview} emptyText="" />
            )}
            {engineOn && <WhatNow fen={fen} onPlay={play} onPreview={setPreview} />}
          </PanelBody>
        </SidePanel>
      </div>

      <PromotionDialog open={!!promo} onCancel={() => setPromo(null)}
        onPick={(p) => { if (promo) play(`${promo.from}${promo.to}${p}`); setPromo(null) }} />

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
