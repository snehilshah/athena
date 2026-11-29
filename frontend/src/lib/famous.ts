import { Chess } from 'chess.js'
import type { Side } from '@/api'

/** Well-known openings to learn, grouped by the side that chooses them. Moves in SAN; converted to UCI once. */
const LIST: { name: string; color: Side; san: string }[] = [
  { name: 'Italian Game', color: 'white', san: 'e4 e5 Nf3 Nc6 Bc4' },
  { name: 'Ruy Lopez', color: 'white', san: 'e4 e5 Nf3 Nc6 Bb5' },
  { name: 'Scotch Game', color: 'white', san: 'e4 e5 Nf3 Nc6 d4' },
  { name: 'Vienna Game', color: 'white', san: 'e4 e5 Nc3' },
  { name: "King's Gambit", color: 'white', san: 'e4 e5 f4' },
  { name: "Queen's Gambit", color: 'white', san: 'd4 d5 c4' },
  { name: 'London System', color: 'white', san: 'd4 d5 Bf4' },
  { name: 'English Opening', color: 'white', san: 'c4' },
  { name: 'Sicilian Defense', color: 'black', san: 'e4 c5' },
  { name: 'French Defense', color: 'black', san: 'e4 e6' },
  { name: 'Caro-Kann Defense', color: 'black', san: 'e4 c6' },
  { name: 'Scandinavian Defense', color: 'black', san: 'e4 d5' },
  { name: 'Pirc Defense', color: 'black', san: 'e4 d6 d4 Nf6' },
  { name: 'Petrov Defense', color: 'black', san: 'e4 e5 Nf3 Nf6' },
  { name: 'Two Knights Defense', color: 'black', san: 'e4 e5 Nf3 Nc6 Bc4 Nf6' },
  { name: 'Berlin Defense', color: 'black', san: 'e4 e5 Nf3 Nc6 Bb5 Nf6' },
  { name: "Queen's Gambit Declined", color: 'black', san: 'd4 d5 c4 e6' },
  { name: 'Slav Defense', color: 'black', san: 'd4 d5 c4 c6' },
  { name: "King's Indian Defense", color: 'black', san: 'd4 Nf6 c4 g6' },
  { name: 'Nimzo-Indian Defense', color: 'black', san: 'd4 Nf6 c4 e6 Nc3 Bb4' },
  { name: 'Dutch Defense', color: 'black', san: 'd4 f5' },
]

export interface Famous { name: string; color: Side; moves: string[]; line: string }

export const FAMOUS: Famous[] = LIST.map(({ name, color, san }) => {
  const c = new Chess()
  const moves = san.split(' ').map((s) => { const m = c.move(s); return m.from + m.to + (m.promotion ?? '') })
  const line = san.split(' ').map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${s}` : s)).join(' ')
  return { name, color, moves, line }
})
