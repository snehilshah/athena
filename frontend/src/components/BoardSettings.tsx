import { createElement, useState } from 'react'
import { Board } from '@/components/Board'
import { Fig } from '@/components/San'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { BOARD_COLORS, PIECE_SETS, pieceUrl, setBoardStyle, useBoardStyle } from '@/lib/boardStyle'
import { cn } from '@/lib/utils'

const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
const NO_SHAPES: never[] = []

/** A 2×2 checker swatch of a board's colours. */
function Swatch({ light, dark }: { light: string; dark: string }) {
  return (
    <span className="grid size-9 grid-cols-2 overflow-hidden rounded-md">
      <span style={{ background: light }} /><span style={{ background: dark }} />
      <span style={{ background: dark }} /><span style={{ background: light }} />
    </span>
  )
}

const Label = ({ children }: { children: string }) => <div className="mb-1.5 text-xs font-medium text-muted-foreground">{children}</div>

/** Board look: colours, texture and pieces, with a live preview. */
export function BoardSettings({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const style = useBoardStyle()
  // Draw the preview once the dialog has finished zooming in: chessground measures the board when it is created.
  const [ready, setReady] = useState(false)
  return (
    <Dialog open={open} onOpenChange={onOpenChange} onOpenChangeComplete={setReady}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Board</DialogTitle></DialogHeader>
        <div className="board-preview mx-auto size-64 overflow-hidden rounded-md ring-1 ring-border">
          {ready && <Board fen={FEN} orientation="white" shapes={NO_SHAPES} check={false} lastMove={['f1', 'c4']} />}
        </div>

        <div>
          <Label>Colours</Label>
          <div className="flex gap-2">
            {BOARD_COLORS.map((c) => (
              <button key={c.id} title={c.name} onClick={() => setBoardStyle({ colors: c.id })}
                className={cn('flex flex-col items-center gap-1 rounded-lg border p-1.5 text-xs hover:bg-accent',
                  style.colors === c.id ? 'border-primary bg-accent' : 'border-transparent')}>
                <Swatch light={c.light} dark={c.dark} />{c.name}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between text-sm">
          Best / good / mistake marks on moves
          <Switch checked={style.verdicts} onCheckedChange={(v) => setBoardStyle({ verdicts: v })} />
        </label>

        <label className="flex items-center justify-between text-sm">
          <span>Piece icons in moves (<Fig san="Nf3" /> instead of Nf3)</span>
          <Switch checked={style.figurine} onCheckedChange={(v) => setBoardStyle({ figurine: v })} />
        </label>

        <label className="flex items-center justify-between text-sm">
          Brush texture
          <Switch checked={style.texture} onCheckedChange={(v) => setBoardStyle({ texture: v })} />
        </label>

        {PIECE_SETS.length > 1 && (
          <div>
            <Label>Pieces</Label>
            <div className="flex gap-2">
              {PIECE_SETS.map((s) => (
                <button key={s} onClick={() => setBoardStyle({ pieces: s })}
                  className={cn('flex flex-col items-center gap-1 rounded-lg border p-1.5 text-xs capitalize hover:bg-accent',
                    style.pieces === s ? 'border-primary bg-accent' : 'border-transparent')}>
                  {s === 'classic'
                    ? <span className="cg-wrap relative block size-9">{createElement('piece', { className: 'knight white !size-full' })}</span>
                    : <img src={pieceUrl(s, 'wN')} alt="" className="size-9" />}
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
