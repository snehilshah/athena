import { ChessBishop, ChessKnight, ChessQueen, ChessRook } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const PIECES = [
  { p: 'q', icon: ChessQueen, name: 'Queen' },
  { p: 'r', icon: ChessRook, name: 'Rook' },
  { p: 'b', icon: ChessBishop, name: 'Bishop' },
  { p: 'n', icon: ChessKnight, name: 'Knight' },
]

/** Pick the promotion piece (underpromotion matters in endgames: a queen can stalemate). */
export function PromotionDialog({ open, onPick, onCancel }: { open: boolean; onPick: (p: string) => void; onCancel: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader><DialogTitle>Promote to</DialogTitle></DialogHeader>
        <div className="grid grid-cols-4 gap-2">
          {PIECES.map(({ p, icon: Icon, name }) => (
            <Button key={p} variant="outline" className="h-14" title={name} onClick={() => onPick(p)}>
              <Icon className="size-7" />
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
