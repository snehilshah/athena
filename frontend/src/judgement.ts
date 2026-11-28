import type { Judgement, MoveReview } from './api'

export const JUDGEMENT: Record<Judgement, { label: string; symbol: string; color: string; meaning: string }> = {
  best: { label: 'Best', symbol: '', color: 'var(--judge-best)', meaning: "The engine's top choice (or within 0.5%)." },
  good: { label: 'Good', symbol: '', color: 'var(--judge-best)', meaning: 'Lost under 2% winning chances: as good as best in practice.' },
  ok: { label: 'Playable', symbol: '', color: 'var(--judge-ok)', meaning: 'Lost 2–5%: fine, slightly better existed.' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', color: 'var(--judge-inaccuracy)', meaning: 'Lost 5–10% winning chances.' },
  mistake: { label: 'Mistake', symbol: '?', color: 'var(--judge-mistake)', meaning: 'Lost 10–15% winning chances.' },
  blunder: { label: 'Blunder', symbol: '??', color: 'var(--judge-blunder)', meaning: 'Lost over 15% winning chances.' },
}

export function moveSymbol(m: MoveReview): string {
  if (m.found_only_move) return '!'
  return JUDGEMENT[m.judgement].symbol
}

export function moveColor(m: MoveReview): string | undefined {
  if (m.found_only_move) return 'var(--judge-only)'
  return m.judgement === 'best' || m.judgement === 'good' ? undefined : JUDGEMENT[m.judgement].color
}

export const MOMENT_TITLES: Record<string, string> = {
  blunder: 'Blunder',
  mistake: 'Mistake',
  missed_only_move: 'Missed the only move',
  found_only_move: 'Found the only move',
  turning_point: 'Turning point',
}
