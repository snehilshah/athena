import { JUDGEMENT } from '@/judgement'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'

/** "How to read this": the concepts behind every number on screen. */
export function Help({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>How to read a review</DialogTitle></DialogHeader>
        <div className="space-y-4 text-sm leading-relaxed">
          <section>
            <h3 className="font-medium text-primary">Winning chances, not centipawns</h3>
            <p>The engine's eval (+1.3, −0.4…) becomes a <b>winning chance</b> from 0–100%, using a curve Lichess
              fitted on millions of human games. That's why +4.5 → +3.8 is <i>not</i> a mistake (still ~85% winning),
              while +0.3 → −0.4 can be.</p>
          </section>
          <section>
            <h3 className="font-medium text-primary">Move judgements</h3>
            <ul className="space-y-1">
              {Object.values(JUDGEMENT).map((j) => (
                <li key={j.label} className="flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: j.color }} />
                  <b>{j.label}</b> {j.symbol} — {j.meaning}
                </li>
              ))}
              <li className="flex items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-full bg-judge-only" />
                <b>Only move !</b> — every other move was at least 15% worse. Finding these saves games.
              </li>
            </ul>
          </section>
          <section>
            <h3 className="font-medium text-primary">Why did the eval move after a good move?</h3>
            <p>Small wiggles (±0.2) are engine noise. And one move deeper the engine can find the position was already
              better or worse than it first thought. Athena tells you when that happens: it isn't your fault.</p>
          </section>
          <section>
            <h3 className="font-medium text-primary">Where do explanations come from?</h3>
            <p>Only from things the program can check: the engine's best lines, material won or lost along them, forks,
              trapped and hanging pieces, king safety, pawn structure, and exact tablebase results with 5 or fewer pieces.
              No AI guessing.</p>
          </section>
          <section>
            <h3 className="font-medium text-primary">Keyboard</h3>
            <p className="flex flex-wrap items-center gap-1.5">
              <Kbd>←</Kbd><Kbd>→</Kbd> step · <Kbd>Home</Kbd><Kbd>End</Kbd> jump · <Kbd>F</Kbd> flip ·
              <Kbd>Esc</Kbd> leave a line preview
            </p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
