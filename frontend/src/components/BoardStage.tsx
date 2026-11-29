import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'

/*
 * The board area, the same on every page so the board never moves or resizes:
 *   [eval bar slot] [board]      ← size depends only on the window, never on what's shown
 *   nav buttons · notice/actions ← one fixed row
 *   below                        ← one fixed box (moves or graph)
 * The eval bar slot is kept even when there's no bar, so the board lines up across pages.
 */
const W = 'w-full max-w-[min(100%,calc(100svh-8rem))]'

export function BoardStage({ bar, board, nav, actions, notice, below }: {
  bar?: ReactNode
  board: ReactNode
  nav?: ReactNode
  actions?: ReactNode
  notice?: ReactNode
  below?: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2 p-4">
      <div className={`relative flex gap-2 ${W}`}>
        <div className="flex w-6 shrink-0">{bar}</div>
        <div className="relative min-w-0 flex-1">{board}</div>
      </div>
      <div className={`flex h-8 shrink-0 items-center gap-1 pl-8 ${W}`}>
        {nav}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1">{notice || actions}</div>
      </div>
      <div className={`h-20 shrink-0 pl-8 ${W}`}>{below}</div>
    </div>
  )
}

/** Shown in the controls row while a line is being previewed on the board. */
export function PreviewNotice({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-md bg-primary/10 py-0.5 pr-0.5 pl-2 text-xs">
      <span className="truncate">Showing <b>{title}</b></span>
      <Button variant="ghost" size="xs" onClick={onBack}>Back (Esc)</Button>
    </div>
  )
}
