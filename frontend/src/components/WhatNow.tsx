import { CircleAlert, Loader2, Sparkles, Zap } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, type NextInfo } from '@/api'
import type { Preview } from '@/components/LineChips'
import { Fig, FigText, otherSide, toMove } from '@/components/San'

const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1).replace(/\.$/, '')

/**
 * "What now?" for the side to move: what the other side threatens, chances to win something,
 * the best move and why, and how the natural replies to it are met. Click to see it on the board.
 */
export function WhatNow({ fen, onPlay, onPreview }: { fen: string; onPlay?: (uci: string) => void; onPreview: (p: Preview | null) => void }) {
  const [info, setInfo] = useState<{ fen: string; data: NextInfo } | null>(null)
  useEffect(() => {
    const ctl = new AbortController()
    const t = setTimeout(() => api.next(fen, ctl.signal).then((data) => setInfo({ fen, data })).catch(() => {}), 400)
    return () => { clearTimeout(t); ctl.abort() }
  }, [fen])
  const d = info?.fen === fen ? info.data : null
  const side = fen.split(' ')[1] === 'w' ? 'White' : 'Black'
  const me = toMove(fen)
  const them = otherSide(me)

  return (
    <div className="space-y-3 border-t p-4 text-sm">
      <div className="flex items-center gap-2 font-medium">
        Now: {side} to move {!d && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
      </div>
      {d?.over && <p className="text-muted-foreground">The game is over.</p>}
      {d && !d.over && (
        <>
          {d.check && <p className="flex gap-2"><CircleAlert className="mt-0.5 size-4 shrink-0 text-judge-blunder" /> Check! Get out of it first.</p>}
          {d.dangers.map((t, i) => (
            <p key={i} className="flex gap-2"><CircleAlert className="mt-0.5 size-4 shrink-0 text-judge-mistake" /><span><FigText text={t} side={them} /></span></p>
          ))}
          {d.chances.map((t, i) => (
            <p key={i} className="flex gap-2"><Sparkles className="mt-0.5 size-4 shrink-0 text-judge-best" /><span><FigText text={t} side={me} /></span></p>
          ))}
          {d.best && (
            <div className="space-y-2 rounded-md bg-muted/40 p-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Zap className="size-4 text-judge-best" />
                <span>Best:</span>
                <button className="rounded px-1 font-mono font-semibold text-judge-best hover:bg-accent" title="Play it"
                  onClick={() => onPlay?.(d.best!.uci)}><Fig san={d.best.san} side={me} /></button>
                {d.also.length > 0 && (
                  <span className="text-xs text-muted-foreground">
                    also good: {d.also.map((a, i) => (
                      <button key={a.uci} className="rounded px-0.5 font-mono hover:bg-accent" onClick={() => onPlay?.(a.uci)}>
                        {i > 0 && ', '}<Fig san={a.san} side={me} />
                      </button>
                    ))}
                  </span>
                )}
              </div>
              {d.best.why.length > 0 && (
                <ul className="space-y-0.5 pl-6 text-muted-foreground">{d.best.why.map((r, i) => <li key={i}><FigText text={r} side={me} /></li>)}</ul>
              )}
              {d.best.what_if.length > 0 && (
                <div className="space-y-1 border-t pt-2">
                  <div className="text-xs font-medium text-muted-foreground">What if they…</div>
                  {d.best.what_if.map((w) => (
                    <button key={w.reply_uci} title="Show it on the board"
                      onClick={() => onPreview({ title: `${d.best!.san} ${w.reply}`, base: fen, ucis: [d.best!.uci, w.reply_uci, ...w.line], idx: 2 })}
                      className="block w-full space-y-0.5 rounded-md px-2 py-1 text-left hover:bg-accent">
                      <div>
                        <b className="font-mono"><Fig san={w.reply} side={them} /></b>
                        {w.does && <span className="text-muted-foreground"> <FigText text={lower(w.does)} side={them} /></span>}
                      </div>
                      <div className="flex gap-1.5">
                        <span className={w.ok ? 'text-judge-best' : 'text-judge-mistake'}>→</span>
                        <span><b className="font-mono"><Fig san={w.answer} side={me} /></b>
                          {w.why.length > 0 && <span className="text-muted-foreground"> <FigText text={w.why.map(lower).join(' and ')} side={me} /></span>}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
