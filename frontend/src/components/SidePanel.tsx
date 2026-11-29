import type { ReactNode } from 'react'
import type { EngineLine } from '@/api'
import { playLine } from '@/chess'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { Fig } from '@/components/San'

/*
 * Athena's right-hand panel. Its layout never moves:
 *   fixed header → fixed engine lines → (tabs) → ONE scrolling body → fixed footer.
 * Only PanelBody scrolls; everything else has a fixed height, whatever the position or verdict.
 */

export function SidePanel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex h-full min-h-0 w-[26rem] shrink-0 flex-col overflow-hidden rounded-lg border bg-card', className)}>
      {children}
    </div>
  )
}

export function PanelSection({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('shrink-0 border-b px-3 py-2', className)}>{children}</div>
}

export function PanelBody({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className={cn('space-y-3 p-3', className)}>{children}</div>
    </ScrollArea>
  )
}

export function PanelFooter({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('flex shrink-0 flex-wrap items-center gap-1.5 border-t px-3 py-2', className)}>{children}</div>
}

const ROW = 'h-6' // one line of engine output

/**
 * Engine lines, Lichess-style: one row per line (eval + moves, cut off at the panel edge), always `rows` tall.
 * Clicking a move plays the line up to it.
 */
export function EngineLines({ fen, lines, rows, onPlay, evalText = (e) => e, placeholder }: {
  fen: string
  lines: EngineLine[]
  rows: number
  onPlay?: (ucis: string[]) => void
  evalText?: (e: string) => string
  placeholder?: string
}) {
  return (
    <div className="space-y-0.5">
      {Array.from({ length: rows }, (_, i) => {
        const l = lines[i]
        if (!l) {
          return (
            <div key={i} className={cn(ROW, 'flex items-center text-xs text-muted-foreground')}>
              {i === 0 ? placeholder : ''}
            </div>
          )
        }
        const steps = playLine(fen, l.uci).slice(0, 10)
        return (
          <div key={i} className={cn(ROW, 'flex items-center gap-2 overflow-hidden')}>
            <span className="w-[5.25rem] shrink-0 truncate rounded bg-muted px-1 py-0.5 text-center font-mono text-xs font-semibold"
              title={`${l.eval} (White's point of view)`}>
              {evalText(l.eval)}
            </span>
            <div className="flex min-w-0 flex-1 items-center gap-x-0.5 overflow-hidden whitespace-nowrap font-mono text-xs [mask-image:linear-gradient(to_right,black_85%,transparent)]">
              {steps.map((s, j) => (
                <button key={j} onClick={() => onPlay?.(l.uci.slice(0, j + 1))} title="Play up to this move"
                  className={cn('shrink-0 rounded px-0.5 hover:bg-accent', j === 0 && 'font-semibold text-primary')}>
                  {s.label && <span className="text-muted-foreground">{s.label}</span>}<Fig san={s.san} side={s.side} />
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/**
 * A box of moves: wraps onto `rows` lines and scrolls vertically inside a fixed height, so it never grows.
 * Put a ref with scrollIntoView({block: 'nearest'}) on the current move to keep it in view.
 */
export function MoveStrip({ children, rows = 3, className }: { children: ReactNode; rows?: number; className?: string }) {
  return (
    <ScrollArea className={cn('w-full rounded-md bg-muted/30', className)} style={{ height: `${rows * 1.5 + 0.5}rem` }}>
      <div className="flex flex-wrap content-start gap-x-1 p-1 font-mono text-sm [&>*]:leading-6">{children}</div>
    </ScrollArea>
  )
}
