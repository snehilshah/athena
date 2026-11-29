// Small helpers on top of chess.js for turning engine lines (UCI) into positions and SAN.
import { Chess } from 'chess.js'
import type { Key } from '@lichess-org/chessground/types'

export interface LineStep {
  san: string
  label: string // "12." / "12..." shown before White moves or the first move
  uci: string
  fen: string // position after this move
  side: 'white' | 'black' // who played it
}

export function uciToMove(uci: string) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined }
}

export function uciKeys(uci: string): [Key, Key] {
  return [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key]
}

/** Play a UCI line from `fen`, stopping at the first illegal move. */
export function playLine(fen: string, ucis: string[]): LineStep[] {
  const c = new Chess(fen)
  const out: LineStep[] = []
  for (const u of ucis) {
    const num = c.moveNumber()
    const white = c.turn() === 'w'
    let m
    try {
      m = c.move(uciToMove(u))
    } catch {
      break
    }
    out.push({ san: m.san, label: white ? `${num}.` : out.length === 0 ? `${num}...` : '', uci: u, fen: c.fen(), side: white ? 'white' : 'black' })
  }
  return out
}

export function inCheck(fen: string): boolean {
  try {
    return new Chess(fen).inCheck()
  } catch {
    return false
  }
}

export function isCheckmate(fen: string): boolean {
  try {
    return new Chess(fen).isCheckmate()
  } catch {
    return false
  }
}

/** Is there a piece on `sq` in this position? */
export function pieceAt(fen: string, sq: string): boolean {
  try {
    return !!new Chess(fen).get(sq as never)
  } catch {
    return false
  }
}

export function sideToMove(fen: string): 'white' | 'black' {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white'
}

/** Legal destinations per square, in the shape chessground wants. */
export function legalDests(fen: string): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>()
  try {
    for (const m of new Chess(fen).moves({ verbose: true })) {
      const list = dests.get(m.from as Key) ?? []
      list.push(m.to as Key)
      dests.set(m.from as Key, list)
    }
  } catch { /* invalid position: no moves */ }
  return dests
}

/** True if moving from -> to is a pawn reaching the last rank. */
export function isPromotion(fen: string, from: string, to: string): boolean {
  try {
    return new Chess(fen).moves({ square: from as never, verbose: true }).some((m) => m.to === to && !!m.promotion)
  } catch {
    return false
  }
}

export function validFen(fen: string): boolean {
  try {
    new Chess(fen)
    return true
  } catch {
    return false
  }
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
