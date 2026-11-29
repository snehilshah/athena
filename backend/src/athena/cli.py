"""Command line: `athena doctor | sync | games | review | explain | elite | serve | mcp`."""

from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path

import chess
import typer
from rich.console import Console
from rich.panel import Panel
from rich.progress import Progress
from rich.table import Table

from . import chesscom, db
from . import tablebase as tb
from .config import settings
from .engine import Engine
from .explain import explain as explain_move
from .review import GameReview, MoveReview, review as review_game
from .winprob import Judgement

app = typer.Typer(help="Athena — local chess learning tool.", no_args_is_help=True, add_completion=False)
con = Console()

COLORS = {Judgement.BEST: "green", Judgement.GOOD: "green", Judgement.OK: "cyan",
          Judgement.INACCURACY: "yellow", Judgement.MISTAKE: "dark_orange", Judgement.BLUNDER: "red"}
KIND_TITLES = {"blunder": "Blunder", "mistake": "Mistake", "missed_only_move": "Missed only move",
               "found_only_move": "Found the only move",
               "turning_point": "Turning point"}


def lichess_link(fen: str) -> str:
    return "https://lichess.org/analysis/" + fen.replace(" ", "_")


@app.command()
def doctor() -> None:
    """Check engine, tablebases and data files."""
    s = settings()
    rows = []
    try:
        with Engine() as e:
            name = e._engine.id.get("name", "?")
        rows.append(("Stockfish", True, f"{name} ({s.threads} threads, {s.hash_mb} MB hash) — {s.stockfish_path}"))
    except Exception as ex:  # noqa: BLE001
        rows.append(("Stockfish", False, str(ex)))
    n = len(list(s.syzygy_dir.glob("*.rtbw"))) if s.syzygy_dir.exists() else 0
    rows.append(("Tablebases", n == 145, f"{n}/145 WDL files"))
    probe = tb.wdl(chess.Board("8/8/8/4k3/8/8/8/R3K3 w - - 0 1"))
    rows.append(("Tablebase probe", probe == 2, f"KRvK = {tb.simple(probe)}"))
    rows.append(("Opening names", any(s.openings_dir.glob("*.tsv")), str(s.openings_dir)))
    rows.append(("Maia models", any(s.maia_dir.glob("*.pb.gz")), f"{len(list(s.maia_dir.glob('*.pb.gz')))} files"))
    rows.append(("Elite games", any(s.elite_dir.glob("*.zip")), f"{len(list(s.elite_dir.glob('*.zip')))} months"))
    from . import elite
    ei = elite.info()
    rows.append(("Elite index", ei is not None, f"{int(ei['games']):,} games ({ei['months']})" if ei else "run `athena elite`"))
    rows.append(("Puzzles", s.puzzles_file.exists(), str(s.puzzles_file.name)))
    rows.append(("Player", bool(s.chesscom_username), s.chesscom_username or "set [player] in athena.toml"))
    t = Table(show_header=False, box=None)
    for name, ok, detail in rows:
        t.add_row(name, "[green]ok[/]" if ok else "[red]missing[/]", detail)
    con.print(t)


@app.command()
def sync(months: int = typer.Option(3, help="How many recent months to fetch")) -> None:
    """Download your recent chess.com games."""
    user = settings().chesscom_username
    with db.session() as conn:
        n = chesscom.sync(conn, user, max_months=months)
    con.print(f"Imported {n} new game(s) for [bold]{user}[/].")


@app.command()
def games(n: int = typer.Option(15, "-n", help="How many to list"), refresh: bool = typer.Option(True, help="Sync first")) -> None:
    """List your recent games. Use the # with `athena review`."""
    user = settings().chesscom_username
    with db.session() as conn:
        if refresh:
            try:
                chesscom.sync(conn, user, max_months=1)
            except Exception as ex:  # noqa: BLE001
                con.print(f"[yellow]Could not reach chess.com ({ex}); showing stored games.[/]")
        rows = conn.execute("SELECT * FROM games ORDER BY end_time DESC LIMIT ?", (n,)).fetchall()
    t = Table("#", "date", "type", "color", "opponent", "result", "link")
    for i, r in enumerate(rows, start=1):
        white = r["white"].lower() == user.lower()
        opp = f"{r['black']} ({r['black_elo']})" if white else f"{r['white']} ({r['white_elo']})"
        score = {"1-0": "win" if white else "loss", "0-1": "loss" if white else "win"}.get(r["result"], "draw")
        style = {"win": "green", "loss": "red", "draw": "yellow"}[score]
        t.add_row(str(i), datetime.fromtimestamp(r["end_time"] or 0).strftime("%Y-%m-%d"), r["time_class"] or "",
                  "white" if white else "black", opp, f"[{style}]{score}[/]", r["url"] or "")
    con.print(t)


def _load_pgn(target: str) -> str:
    if target == "-":
        return sys.stdin.read()
    p = Path(target).expanduser()
    if p.exists():
        return p.read_text()
    with db.session() as conn:
        if target.isdigit():
            row = conn.execute("SELECT pgn FROM games ORDER BY end_time DESC LIMIT 1 OFFSET ?", (int(target) - 1,)).fetchone()
        else:
            gid = target if target.startswith("chesscom:") else "chesscom:" + target.rstrip("/").split("/")[-1]
            row = conn.execute("SELECT pgn FROM games WHERE id = ?", (gid,)).fetchone()
    if not row:
        raise typer.BadParameter(f"No game found for {target!r}. Run `athena games` first, or pass a .pgn file or '-'.")
    return row["pgn"]


def _spark(values: list[float]) -> str:
    blocks = "▁▂▃▄▅▆▇█"
    return "".join(blocks[min(7, int(v / 100 * 8))] for v in values)


def _print_move(m: MoveReview, title: str | None = None) -> None:
    e = m.exp
    color = COLORS[e.judgement]
    body = [f"[{color}]{e.headline}[/]"]
    for r in e.reasons:
        body.append(f"  • {r}")
    if e.judgement.is_error or e.only_move:
        if e.best_line:
            body.append(f"[dim]Best line:[/] {e.best_line}")
        if e.refutation:
            body.append(f"[dim]After your move:[/] {e.refutation}")
    body.append(f"[dim]Board: {lichess_link(m.fen_before)}[/]")
    head = f"{m.move_label}{e.san}" + (f" — {title}" if title else "")
    con.print(Panel("\n".join(body), title=head, title_align="left", border_style=color))


def _print_review(rv: GameReview, show_all: bool) -> None:
    h = rv.headers
    con.print(f"[bold]{h.get('White')} ({h.get('WhiteElo', '?')}) vs {h.get('Black')} ({h.get('BlackElo', '?')})[/]  "
              f"{h.get('Result')}  {h.get('TimeControl', '')}  {h.get('Date', '')}")
    if rv.opening:
        book_move = (rv.left_book_ply + 1) // 2
        con.print(f"Opening: [bold]{rv.opening}[/] ({rv.eco}) — named theory ends around move {book_move}")
    you = rv.user_color
    curve = rv.white_curve()
    if you == chess.BLACK:
        curve = [100 - v for v in curve]
    who = "your" if you is not None else "White's"
    con.print(f"\n{who} winning chances over the game (low ▁ = losing, high █ = winning):")
    con.print(f"[cyan]{_spark(curve)}[/]\n")

    t = Table("", "inaccuracies", "mistakes", "blunders", "avg loss: opening", "middlegame", "endgame")
    for color in (chess.WHITE, chess.BLACK):
        st = rv.stats(color)
        name = ("You" if color == you else "Opponent") if you is not None else ("White" if color else "Black")
        ph = [f"{st[p][0]:.1f}% ({st[p][1]} moves)" if st[p] else "—" for p in ("opening", "middlegame", "endgame")]
        t.add_row(name, str(st[Judgement.INACCURACY]), str(st[Judgement.MISTAKE]), str(st[Judgement.BLUNDER]), *ph)
    con.print(t)
    con.print("[dim]avg loss = average winning chance given away per move (lower is better).[/]\n")

    if show_all:
        mt = Table("move", "judgement", "win% before → after", "best")
        for m in rv.moves:
            e = m.exp
            mt.add_row(f"{m.move_label}{e.san}", f"[{COLORS[e.judgement]}]{e.judgement}[/]",
                       f"{e.win_before:.0f} → {e.win_after:.0f}", e.best_san or "")
        con.print(mt)

    if not rv.moments:
        con.print("[green]No big turning points for you in this game.[/]")
    for mo in rv.moments:
        _print_move(rv.by_ply(mo.ply), f"{KIND_TITLES.get(mo.kind, mo.kind)} ({mo.note})")


@app.command()
def review(
    target: str = typer.Argument(..., help="# from `athena games`, chess.com game URL/id, a .pgn file, or '-' to paste"),
    nodes: int = typer.Option(None, help="Engine work per position (default from athena.toml)"),
    show_all: bool = typer.Option(False, "--all", help="Also print every move"),
    ply: int = typer.Option(None, help="Only explain this half-move (1 = White's first move)"),
    json_out: Path = typer.Option(None, "--json", help="Write the full review as JSON"),
) -> None:
    """Review a game: turning points and why each eval change happened."""
    pgn = _load_pgn(target)
    with db.session() as conn, Engine(conn) as eng, Progress(transient=True, console=con) as prog:
        task = prog.add_task("Analysing", total=None)
        rv = review_game(pgn, eng, settings().chesscom_username, nodes=nodes,
                         progress=lambda i, n: prog.update(task, completed=i, total=n))
    if json_out:
        json_out.write_text(json.dumps(rv.to_dict(), indent=1))
        con.print(f"Wrote {json_out}")
    if ply:
        _print_move(rv.by_ply(ply))
    else:
        _print_review(rv, show_all)


@app.command()
def explain(fen: str = typer.Argument(..., help="Position (FEN) before the move"),
            move: str = typer.Argument(..., help="Move in SAN (Nf3) or UCI (g1f3)"),
            nodes: int = typer.Option(None)) -> None:
    """Explain one move in any position."""
    board = chess.Board(fen)
    try:
        mv = board.parse_san(move)
    except ValueError:
        mv = chess.Move.from_uci(move)
    with db.session() as conn, Engine(conn) as eng:
        before = eng.analyse(board, nodes=nodes)
        after_board = board.copy()
        after_board.push(mv)
        after = eng.analyse(after_board, nodes=nodes)
    e = explain_move(board, mv, before, after, ply=(board.fullmove_number - 1) * 2 + (0 if board.turn else 1) + 1)
    label = f"{board.fullmove_number}." if board.turn == chess.WHITE else f"{board.fullmove_number}..."
    _print_move(MoveReview(0, board.turn, label, board.fen(), mv.uci(), "", e))


@app.command("elite")
def elite_index() -> None:
    """Index the Lichess Elite zips (data/elite) into data/elite.db: moves strong players chose per position."""
    import os
    from . import elite
    os.nice(settings().nice)
    con.print(f"Reading {len(list(settings().elite_dir.glob('*.zip')))} months of games (about 3 minutes each)…")
    r = elite.build(progress=lambda m: con.print(f"  {m}"))
    con.print(f"[green]Done[/]: {r['games']:,} games, {r['rows']:,} moves kept, {r['seconds']}s → {elite.db_path()}")


@app.command()
def serve(port: int = typer.Option(8765), open_browser: bool = typer.Option(True, "--open/--no-open")) -> None:
    """Start the web interface on http://127.0.0.1:PORT"""
    import threading
    import webbrowser

    import uvicorn

    url = f"http://127.0.0.1:{port}"
    con.print(f"Athena running at [bold]{url}[/]  (Ctrl-C to stop)")
    if open_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    uvicorn.run("athena.api:app", host="127.0.0.1", port=port, log_level="warning")


@app.command()
def mcp() -> None:
    """Run the MCP server on stdio (for Claude Code, Codex, Gemini CLI, Antigravity...)."""
    from .mcp_server import run

    run()


@app.command("ai-setup")
def ai_setup() -> None:
    """Print how to connect AI assistants to Athena (MCP)."""
    exe = str(settings().root / "athena")
    con.print(Panel.fit(f"""[bold]Claude Code[/] (all projects):
  claude mcp add --scope user athena -- {exe} mcp

[bold]Codex[/] (~/.codex/config.toml):
  [mcp_servers.athena]
  command = "{exe}"
  args = ["mcp"]

[bold]Gemini CLI[/] (~/.gemini/settings.json) and [bold]Antigravity[/] (MCP servers → raw config):
  {{"mcpServers": {{"athena": {{"command": "{exe}", "args": ["mcp"]}}}}}}

Then ask, e.g. "use athena: why was my last move bad?" or "what should I work on, based on my games?"
""", title="Connect an AI assistant to Athena"))


if __name__ == "__main__":
    app()
