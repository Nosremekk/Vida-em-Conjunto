from __future__ import annotations

import html
import sqlite3
from typing import Any

from app.errors import AppError
from app.repositories import users as users_repo
from app.services import retrospectives as retro_service


def _esc(value: Any) -> str:
    return html.escape("" if value is None else str(value), quote=True)


def _fmt_date_br(iso: str | None) -> str:
    if not iso or len(iso) < 10:
        return "—"
    parts = iso[:10].split("-")
    if len(parts) == 3:
        return f"{parts[2]}/{parts[1]}/{parts[0]}"
    return iso[:10]


def _fmt_rating(val: float | None) -> str:
    if val is None:
        return "—"
    return f"{val:.1f}"


def render_year_book_html(conn: sqlite3.Connection, year: int) -> str:
    if year < 2000 or year > 2100:
        raise AppError(
            status_code=422,
            code="INVALID_YEAR",
            message="Informe um ano válido entre 2000 e 2100.",
        )

    retro = retro_service.generate_retrospective(
        conn,
        period="annual",
        start=None,
        end=None,
        ref_date=f"{year}-06-15",
        collection_id=None,
        top_n=10,
    )
    start_iso = f"{year}-01-01"
    end_iso = f"{year}-12-31"

    partner_a = users_repo.get_by_role(conn, "partner_a")
    partner_b = users_repo.get_by_role(conn, "partner_b")
    name_a = partner_a["display_name"] if partner_a else "Parceiro A"
    name_b = partner_b["display_name"] if partner_b else "Parceiro B"
    id_a = partner_a["id"] if partner_a else ""
    id_b = partner_b["id"] if partner_b else ""

    diary_rows = conn.execute(
        """
        SELECT p.body, p.kind, COALESCE(p.taken_at, p.created_at) AS ref_date,
               u.display_name AS author_name
        FROM posts p
        JOIN users u ON u.id = p.author_id
        WHERE substr(COALESCE(p.taken_at, p.created_at), 1, 10) BETWEEN ? AND ?
        ORDER BY ref_date ASC
        LIMIT 25
        """,
        (start_iso, end_iso),
    ).fetchall()

    places_rows = conn.execute(
        """
        SELECT name, category, location_text, visit_date, rating_a, rating_b
        FROM places
        WHERE status = 'fomos'
          AND substr(COALESCE(visit_date, created_at), 1, 10) BETWEEN ? AND ?
        ORDER BY COALESCE(visit_date, created_at) ASC
        LIMIT 30
        """,
        (start_iso, end_iso),
    ).fetchall()

    milestones_rows = conn.execute(
        """
        SELECT title, description, event_date, kind
        FROM milestones
        WHERE substr(event_date, 1, 4) = ? OR kind = 'recurring_annual'
        ORDER BY event_date ASC
        """,
        (str(year),),
    ).fetchall()

    games_rows = conn.execute(
        """
        SELECT game_type, status, winner_user_id
        FROM games
        WHERE status <> 'active'
          AND substr(updated_at, 1, 10) BETWEEN ? AND ?
        """,
        (start_iso, end_iso),
    ).fetchall()

    wins_a = sum(1 for g in games_rows if g["winner_user_id"] == id_a and g["status"] != "draw")
    wins_b = sum(1 for g in games_rows if g["winner_user_id"] == id_b and g["status"] != "draw")
    draws = sum(1 for g in games_rows if g["status"] == "draw")
    total_games = len(games_rows)

    top_items_html = "".join(
        f"""
        <tr>
          <td class="mono muted">{idx:02d}</td>
          <td>
            <strong>{_esc(it.title)}</strong>
            <div class="sub">{_esc(it.collection_name)}</div>
          </td>
          <td class="mono right accent">{_fmt_rating(it.rating_avg)}</td>
        </tr>
        """
        for idx, it in enumerate(retro.top_rated, start=1)
    ) or '<tr><td colspan="3" class="muted">Nenhum item avaliado neste ano.</td></tr>'

    diary_html = "".join(
        f"""
        <article class="entry">
          <div class="entry-meta mono">
            <span>{_esc(r['author_name']).upper()}</span>
            <span>{_fmt_date_br(r['ref_date'])}</span>
          </div>
          <p class="serif">{_esc(r['body'])}</p>
        </article>
        """
        for r in diary_rows
    ) or '<p class="muted">Nenhum registro no Diário neste ano.</p>'

    places_html = "".join(
        f"""
        <tr>
          <td><strong>{_esc(r['name'])}</strong>
            {f'<div class="sub">{_esc(r["location_text"])}</div>' if r['location_text'] else ''}
          </td>
          <td class="mono muted">{_fmt_date_br(r['visit_date'])}</td>
          <td class="mono right">{_fmt_rating(
              (r['rating_a'] + r['rating_b']) / 2
              if r['rating_a'] is not None and r['rating_b'] is not None
              else (r['rating_a'] if r['rating_a'] is not None else r['rating_b'])
          )}</td>
        </tr>
        """
        for r in places_rows
    ) or '<tr><td colspan="3" class="muted">Nenhum lugar visitado registrado neste ano.</td></tr>'

    milestones_html = "".join(
        f"""
        <div class="row-line">
          <span><strong>{_esc(r['title'])}</strong>
            {f' — <span class="muted">{_esc(r["description"])}</span>' if r['description'] else ''}
          </span>
          <span class="mono muted">{_fmt_date_br(r['event_date'])}</span>
        </div>
        """
        for r in milestones_rows
    ) or '<p class="muted">Nenhum marco registrado.</p>'

    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Caderno do Ano {year} — {_esc(name_a)} e {_esc(name_b)}</title>
  <style>
    :root {{
      --bg: #F7F4EE;
      --surface: #FFFDFA;
      --border: #E2DBD0;
      --ink: #1F1E1C;
      --muted: #6B665E;
      --accent: #B85D43;
      --partner-a: #4A6B82;
      --partner-b: #C28E36;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
      line-height: 1.55;
      padding: 32px 16px;
    }}
    .page {{
      max-width: 760px;
      margin: 0 auto;
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 40px 36px;
    }}
    .serif {{
      font-family: "Newsreader", Georgia, "Times New Roman", serif;
    }}
    .mono {{
      font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      font-variant-numeric: tabular-nums;
      font-size: 12px;
      letter-spacing: 0.04em;
    }}
    .muted {{ color: var(--muted); }}
    .accent {{ color: var(--accent); }}
    .right {{ text-align: right; }}
    header {{
      border-bottom: 1px solid var(--border);
      padding-bottom: 20px;
      margin-bottom: 28px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      flex-wrap: wrap;
    }}
    h1 {{
      margin: 0;
      font-size: 34px;
      font-weight: 500;
      line-height: 1.15;
    }}
    h2 {{
      margin: 32px 0 12px;
      font-size: 20px;
      font-weight: 500;
      border-bottom: 1px solid var(--border);
      padding-bottom: 6px;
    }}
    .print-btn {{
      background: var(--accent);
      color: #FFFDFA;
      border: 1px solid var(--accent);
      padding: 8px 14px;
      font-size: 12px;
      cursor: pointer;
    }}
    .grid {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 10px;
      margin-top: 12px;
    }}
    .metric {{
      border: 1px solid var(--border);
      padding: 12px;
    }}
    .metric .val {{
      font-size: 24px;
      margin-top: 4px;
    }}
    table {{
      width: 100%;
      border-collapse: collapse;
    }}
    td {{
      padding: 8px 4px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }}
    .sub {{
      font-size: 12px;
      color: var(--muted);
    }}
    .entry {{
      border-bottom: 1px solid var(--border);
      padding: 12px 0;
    }}
    .entry-meta {{
      display: flex;
      justify-content: space-between;
      color: var(--muted);
      margin-bottom: 6px;
    }}
    .entry p {{
      margin: 0;
      font-size: 16px;
      white-space: pre-wrap;
    }}
    .row-line {{
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 0;
      border-bottom: 1px solid var(--border);
    }}
    .scoreboard {{
      display: flex;
      justify-content: space-between;
      border: 1px solid var(--border);
      padding: 14px;
      text-align: center;
    }}
    .scoreboard > div {{ flex: 1; }}
    .pa {{ color: var(--partner-a); }}
    .pb {{ color: var(--partner-b); }}
    @media print {{
      body {{ background: #FFFFFF; padding: 0; }}
      .page {{ border: none; padding: 0; max-width: none; }}
      .no-print {{ display: none !important; }}
      h2 {{ page-break-after: avoid; }}
      .entry, tr {{ page-break-inside: avoid; }}
    }}
  </style>
</head>
<body>
  <main class="page">
    <header>
      <div>
        <div class="mono muted">EDIÇÃO ANUAL · {year}</div>
        <h1 class="serif">Caderno de {_esc(name_a)} e {_esc(name_b)}</h1>
      </div>
      <button class="print-btn mono no-print" onclick="window.print()">
        IMPRIMIR / SALVAR PDF
      </button>
    </header>

    <section>
      <div class="mono muted">RESUMO DO ANO</div>
      <div class="grid">
        <div class="metric">
          <div class="mono muted">CONCLUÍDOS</div>
          <div class="serif val">{retro.summary.items_completed}</div>
        </div>
        <div class="metric">
          <div class="mono muted">MÉDIA DO CASAL</div>
          <div class="serif val">{_fmt_rating(retro.summary.avg_rating_couple)}</div>
        </div>
        <div class="metric">
          <div class="mono muted">DIÁRIO</div>
          <div class="serif val">{retro.summary.posts_diary}</div>
        </div>
        <div class="metric">
          <div class="mono muted">RECADOS</div>
          <div class="serif val">{retro.summary.notes_sent}</div>
        </div>
        <div class="metric">
          <div class="mono muted">FOTOS</div>
          <div class="serif val">{retro.summary.photos_shared}</div>
        </div>
        <div class="metric">
          <div class="mono muted">PARTIDAS</div>
          <div class="serif val">{total_games}</div>
        </div>
      </div>
    </section>

    <section>
      <h2 class="serif">Melhores da Estante</h2>
      <table>{top_items_html}</table>
    </section>

    <section>
      <h2 class="serif">Lugares visitados</h2>
      <table>{places_html}</table>
    </section>

    <section>
      <h2 class="serif">Marcos e datas</h2>
      {milestones_html}
    </section>

    <section>
      <h2 class="serif">Placar dos Jogos</h2>
      <div class="scoreboard">
        <div>
          <div class="mono pa">{_esc(name_a).upper()}</div>
          <div class="serif" style="font-size:24px">{wins_a}</div>
        </div>
        <div>
          <div class="mono muted">EMPATES</div>
          <div class="serif" style="font-size:24px">{draws}</div>
        </div>
        <div>
          <div class="mono pb">{_esc(name_b).upper()}</div>
          <div class="serif" style="font-size:24px">{wins_b}</div>
        </div>
      </div>
    </section>

    <section>
      <h2 class="serif">Registros do Diário</h2>
      {diary_html}
    </section>
  </main>
</body>
</html>
"""
