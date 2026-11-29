import { Loader2 } from 'lucide-react'
import { useRef } from 'react'
import { cn } from '@/lib/utils'

/**
 * Vertical bar: White's winning chance, flipped with the board.
 * `whiteWin: null` means "still working it out": the bar keeps its last value (it never drops to an even
 * position, which would look like a bad move) and a small spinner shows instead of the number.
 */
export function EvalBar({ whiteWin, label, orientation }: { whiteWin: number | null; label: string | null; orientation: 'white' | 'black' }) {
  const last = useRef<{ win: number; label: string }>({ win: 50, label: '' })
  const loading = whiteWin === null
  if (!loading) last.current = { win: whiteWin, label: label ?? '' }
  const win = last.current.win
  const whiteOnBottom = orientation === 'white'
  return (
    <div className="relative w-6 shrink-0 overflow-hidden rounded-sm bg-[#3c3836] ring-1 ring-border"
      title={loading ? 'Working it out…' : `White's winning chances: ${win.toFixed(0)}%`}>
      <div className={cn('absolute inset-x-0 bg-[#ebdbb2] transition-all duration-300', whiteOnBottom ? 'bottom-0' : 'top-0')}
        style={{ height: `${win}%` }} />
      <div className={cn('absolute inset-x-0 flex justify-center font-mono text-[10px] font-semibold',
        // at the leading side's end of the bar, in the opposite colour so it's readable
        (win >= 50) === whiteOnBottom ? 'bottom-1' : 'top-1', win >= 50 ? 'text-[#3c3836]' : 'text-[#ebdbb2]')}>
        {loading ? <Loader2 className="size-3 animate-spin" /> : last.current.label}
      </div>
    </div>
  )
}
