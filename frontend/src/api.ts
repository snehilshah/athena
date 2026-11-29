// Types and calls for the Athena Python API (backend/src/athena/api.py).

export type Side = 'white' | 'black'
export type Judgement = 'best' | 'good' | 'ok' | 'inaccuracy' | 'mistake' | 'blunder'

export interface GameSummary {
  id: string
  source: string
  url: string | null
  white: string
  black: string
  white_elo: number | null
  black_elo: number | null
  result: string
  time_class: string | null
  end_time: number | null
  you: Side | null
  outcome: 'win' | 'loss' | 'draw' | null
  reviewed: boolean
}

export interface GameMove {
  ply: number
  label: string
  san: string
  uci: string
  fen_after: string
}

export interface MoveReview {
  ply: number
  label: string
  fen_before: string
  fen_after: string
  uci: string
  phase: 'opening' | 'middlegame' | 'endgame'
  san: string
  color: Side
  judgement: Judgement
  win_before: number
  win_after: number
  loss: number
  eval_before: string
  eval_after: string
  white_eval_after: string
  best: string | null
  headline: string
  reasons: string[]
  best_line: string
  refutation: string
  alternatives: string[]
  only_move: boolean
  found_only_move: boolean
  best_pv: string[]
  refutation_pv: string[]
  punish_reasons?: string[]
  answer_reasons?: string[]
}

export interface Moment {
  ply: number
  kind: string
  note: string
}

export interface Review {
  user_color: Side | null
  opening: string | null
  eco: string | null
  left_book_ply: number
  moves: MoveReview[]
  moments: Moment[]
  white_curve: number[]
}

export interface GameDetail extends GameSummary {
  start_fen: string
  headers: Record<string, string>
  moves: GameMove[]
  review: Review | null
}

export interface Job {
  id: string
  game_id: string
  status: 'queued' | 'running' | 'done' | 'error'
  done: number
  total: number
  error: string | null
}

export interface EngineLine {
  uci: string[]
  san: string
  cp: number
  eval: string // White's point of view, like the eval bar
  win: number // side to move's winning chance
}

export interface Analysis {
  fen: string
  turn: Side
  lines: EngineLine[]
  opening: { eco: string; name: string } | null
  tablebase: { result: 'win' | 'draw' | 'loss'; moves: { san: string; uci: string; result: 'win' | 'draw' | 'loss' }[] } | null
  game_over: string | null
}

/** Explanation of one move outside a reviewed game (same fields the Explanation panel needs). */
export type MoveExplanation = Omit<MoveReview, 'phase' | 'white_eval_after'>

export interface StatCell { share: number; score: number | null; games: number }

export interface OpeningMove {
  uci: string
  san: string
  you: { games: number; score: number } | null
  masters: StatCell | null
  band: StatCell | null
  elite: StatCell | null
  engine: { eval: string; win: number; rank: number | null } | null
  tags: string[]
}

/** "But can't they just…?": an opponent reply to the best move, and how you meet it. */
export interface WhatIf {
  reply: string; reply_uci: string; does: string | null
  answer: string; answer_uci: string; why: string[]; line: string[]; ok: boolean; eval: string
}

/** What now, for the side to move. */
export interface NextInfo {
  turn: Side; check: boolean; over: boolean; dangers: string[]; chances: string[]
  best: { san: string; uci: string; why: string[]; line: string[]; what_if: WhatIf[] } | null
  also: { san: string; uci: string }[]
}

export interface OpeningWhy {
  best: { san: string; uci: string; why: string[]; what_if: WhatIf[] } | null
  usual: { san: string; uci: string; loss: number; why: string[] } | null
}
export interface MyOpening { color: Side; name: string; games: number; score: number; moves: string[] }

export interface OpeningNode {
  fen: string
  turn: Side
  your_turn: boolean
  opening: { eco: string; name: string } | null
  came_from: { eco: string; name: string; left_at: string | null } | null
  reached: { games: number; score: number } | null
  total_games: number
  moves: OpeningMove[]
  insights: string[]
  eval: string | null
  band_available: boolean
  white_win: number | null
  masters_games: number
  elite_available: boolean
  elite_games: number
}

/** What each side aims for in this opening, and how strong players usually carry on from here. */
export interface OpeningPlan {
  opening: string | null
  plan_for: string | null
  white: string[]
  black: string[]
  line: { uci: string; san: string; side: Side; label: string }[]
  elite_available: boolean
  elite_games: number
}

export interface MaiaMove { uci: string; san: string; p: number }

export interface Lesson { id: string; category: string; title: string; fen: string; you: Side; goal: 'win' | 'draw'; idea: string; hold: number }
export interface EndgameMistake {
  game_id: string; end_time: number | null; opponent: string; fen: string; you: Side; label: string
  played: string; from: string; to: string; keepers: string[]; goal: 'win' | 'draw'
}
export interface EgLineMove { uci: string; san: string; label: string }
export interface EgGrade {
  san: string; uci: string; before: string; after: string | null; kept: boolean; only_move: boolean; keepers: string[]
  best_san: string | null; fen_before: string; keeper: string | null; punish_reasons: string[]; answer_reasons: string[]
  line_after: EgLineMove[]; line_keeper: EgLineMove[]
  fastest: boolean; fastest_sans: string[]; mate_in: number | null; best_mate_in: number | null; line_fastest: EgLineMove[]
}
export interface EgReply { uci: string; san: string; fen: string }
export interface EgPosition {
  turn: Side; game_over: string | null; result: 'win' | 'draw' | 'loss' | null
  moves: { uci: string; san: string; result: 'win' | 'draw' | 'loss' }[]
}
export interface EgMoveResult { grade: EgGrade; fen: string; status: 'ongoing' | 'solved' | 'failed'; reply: EgReply | null }
export interface Puzzle {
  id: string; source: 'lichess' | 'mine'; fen: string; moves: string[]; color: Side; rating: number | null
  themes: { key: string; name: string }[]; opening: string | null; kind: 'punish' | 'defend' | null; note: string | null
  line: string[]; game_id: string | null; ply: number | null; url: string | null; tries: number; solved_before: boolean
}
export interface TacticsTask {
  kind: '' | 'import' | 'scan'; status: 'idle' | 'running' | 'done' | 'stopped' | 'error'
  done: number; total: number; found: number; error: string | null
}
export interface TacticsOverview {
  lichess: number; mine: number; puzzle_db: boolean; rating: { rating: number; games: number }
  openings: { name: string; color: Side; count: number }[]; themes: { key: string; name: string }[]
  attempted: number; solved: number; to_retry: number
  scan: { games: number; scanned: number; found: number }; task: TacticsTask
}
export interface ScreenCtx {
  page: string; title?: string; fen: string; start_fen?: string | null; moves?: string[]; you?: Side | null
  notes?: string[]; spoiler_free?: boolean; link?: string | null
}
export type TacticsMode = 'mix' | 'mine' | 'opening' | 'theme' | 'retry'

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`
    try {
      msg = (await r.json()).detail ?? msg
    } catch { /* not JSON */ }
    throw new Error(msg)
  }
  return r.json() as Promise<T>
}

export const api = {
  games: () => call<GameSummary[]>('/api/games'),
  sync: () => call<{ added: number }>('/api/games/sync', { method: 'POST' }),
  importPgn: (pgn: string) => call<{ id: string }>('/api/games/import', { method: 'POST', body: JSON.stringify({ pgn }) }),
  game: (id: string) => call<GameDetail>(`/api/games/${encodeURIComponent(id)}`),
  startReview: (id: string) => call<Job>(`/api/games/${encodeURIComponent(id)}/review`, { method: 'POST' }),
  job: (id: string) => call<Job>(`/api/jobs/${id}`),
  openingWhy: (moves: string[], usual: string | null, signal?: AbortSignal) => call<OpeningWhy>(
    '/api/openings/why', { method: 'POST', body: JSON.stringify({ moves, usual }), signal }),
  openingSearch: (q: string, signal?: AbortSignal) =>
    call<{ eco: string; name: string; moves: string[]; color: Side }[]>(`/api/openings/search?q=${encodeURIComponent(q)}`, { signal }),
  myOpenings: () => call<MyOpening[]>('/api/openings/mine'),
  openingNode: (color: Side, moves: string[], signal?: AbortSignal) =>
    call<OpeningNode>('/api/openings/node', { method: 'POST', body: JSON.stringify({ color, moves }), signal }),
  openingPlan: (color: Side, moves: string[], signal?: AbortSignal) =>
    call<OpeningPlan>('/api/openings/plan', { method: 'POST', body: JSON.stringify({ color, moves }), signal }),
  maia: (moves: string[], rating: number) =>
    call<MaiaMove[]>('/api/maia', { method: 'POST', body: JSON.stringify({ moves, rating }) }),
  syncMonths: (months: number) => call<{ added: number }>(`/api/games/sync?months=${months}`, { method: 'POST' }),
  lessons: () => call<Lesson[]>('/api/endgames/lessons'),
  endgameMistakes: () => call<EndgameMistake[]>('/api/endgames/mine'),
  egMove: (body: { fen: string; uci: string; you: Side; goal: string; your_moves: number; hold: number }) =>
    call<EgMoveResult>('/api/endgames/move', { method: 'POST', body: JSON.stringify(body) }),
  egReply: (fen: string) => call<{ reply: EgReply | null }>('/api/endgames/reply', { method: 'POST', body: JSON.stringify({ fen }) }),
  egGrade: (fen: string, uci: string) => call<{ grade: EgGrade; fen: string }>(
    '/api/endgames/grade', { method: 'POST', body: JSON.stringify({ fen, uci }) }),
  egPosition: (fen: string, signal?: AbortSignal) => call<EgPosition>(
    '/api/endgames/position', { method: 'POST', body: JSON.stringify({ fen }), signal }),
  egHint: (fen: string) => call<{ best: { uci: string; san: string } | null; result?: string; keepers: string[] }>(
    '/api/endgames/hint', { method: 'POST', body: JSON.stringify({ fen }) }),
  analyse: (fen: string, signal?: AbortSignal, multipv = 3) =>
    call<Analysis>('/api/analyse', { method: 'POST', body: JSON.stringify({ fen, multipv }), signal }),
  tactics: () => call<TacticsOverview>('/api/tactics'),
  tacticsImport: () => call<TacticsTask>('/api/tactics/import', { method: 'POST' }),
  tacticsScan: (games = 50) => call<TacticsTask>(`/api/tactics/scan?games=${games}`, { method: 'POST' }),
  tacticsStop: () => call<TacticsTask>('/api/tactics/stop', { method: 'POST' }),
  tacticsNext: (mode: TacticsMode, value?: string, exclude?: string) => call<{ puzzle: Puzzle | null }>(
    '/api/tactics/next', { method: 'POST', body: JSON.stringify({ mode, value, exclude }) }),
  tacticsPuzzle: (id: string) => call<Puzzle>(`/api/tactics/puzzle/${encodeURIComponent(id)}`),
  tacticsResult: (id: string, solved: boolean) => call<{ rating: number; games: number; delta: number; first: boolean }>(
    '/api/tactics/result', { method: 'POST', body: JSON.stringify({ id, solved }) }),
  setScreen: (ctx: ScreenCtx) => call<{ ok: boolean }>('/api/ai/context', { method: 'POST', body: JSON.stringify(ctx) }),
  aiBrief: () => call<{ markdown: string }>('/api/ai/brief'),
  next: (fen: string, signal?: AbortSignal) =>
    call<NextInfo>('/api/position/next', { method: 'POST', body: JSON.stringify({ fen }), signal }),
  /** `names`: say "White"/"Black" instead of "you" (a free board where you play both sides). */
  explain: (fen: string, uci: string, signal?: AbortSignal, names = false) =>
    call<MoveExplanation>('/api/explain', { method: 'POST', body: JSON.stringify({ fen, uci, names }), signal }),
}
