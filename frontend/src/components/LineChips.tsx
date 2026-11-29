import { playLine } from '@/chess'
import { cn } from '@/lib/utils'
import { Fig, FigText } from '@/components/San'

export interface Preview {
  title: string
  base: string // FEN the line starts from
  ucis: string[]
  idx: number // -1 = base position, else index of the last shown move in the line
  compare?: { played: string; best: string } // arrows drawn on the base position
}

/** A line of moves as clickable chips; clicking one shows that position on the board (via `onPreview`). */
export function LineChips({ title, base, ucis, preview, onPreview }: {
  title: string; base: string; ucis: string[]; preview: Preview | null; onPreview: (p: Preview | null) => void
}) {
  const steps = playLine(base, ucis)
  if (!steps.length) return null
  const active = preview?.base === base && preview.title === title
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-muted-foreground"><FigText text={title} /></div>
      <div className="flex flex-wrap gap-1">
        {steps.map((s, i) => (
          <button key={i} onClick={() => onPreview({ title, base, ucis, idx: i })}
            className={cn('rounded-md border px-1.5 py-0.5 font-mono text-xs transition-colors hover:bg-accent',
              active && preview!.idx === i && 'border-primary bg-primary/20')}>
            {s.label && <span className="mr-0.5 text-muted-foreground">{s.label}</span>}<Fig san={s.san} side={s.side} />
          </button>
        ))}
      </div>
    </div>
  )
}
