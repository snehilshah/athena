import { cn } from '@/lib/utils'

/** Vertical bar: White's winning chance, flipped with the board. */
export function EvalBar({ whiteWin, label, orientation }: { whiteWin: number; label: string; orientation: 'white' | 'black' }) {
  const whiteOnBottom = orientation === 'white'
  return (
    <div className="relative w-6 shrink-0 overflow-hidden rounded-sm bg-[#3c3836] ring-1 ring-border" title={`White's winning chances: ${whiteWin.toFixed(0)}%`}>
      <div className={cn('absolute inset-x-0 bg-[#ebdbb2] transition-all duration-300', whiteOnBottom ? 'bottom-0' : 'top-0')}
        style={{ height: `${whiteWin}%` }} />
      <div className={cn('absolute inset-x-0 text-center font-mono text-[10px] font-semibold',
        // at the leading side's end of the bar, in the opposite colour so it's readable
        (whiteWin >= 50) === whiteOnBottom ? 'bottom-1' : 'top-1', whiteWin >= 50 ? 'text-[#3c3836]' : 'text-[#ebdbb2]')}>
        {label}
      </div>
    </div>
  )
}
