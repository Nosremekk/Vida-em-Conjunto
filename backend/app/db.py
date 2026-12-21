from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

DEFAULT_MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def utc_now_iso() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def apply_pragmas(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 5000;")


def connect(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    apply_pragmas(conn)
    return conn


@contextmanager
def get_db_connection(db_path: Path) -> Iterator[sqlite3.Connection]:
    conn = connect(db_path)
    try:
        yield conn
    finally:
        conn.close()


def run_migrations(db_path: Path, migrations_dir: Path = DEFAULT_MIGRATIONS_DIR) -> list[str]:
    applied_now: list[str] = []
    migration_files = sorted(migrations_dir.glob("*.sql"))

    with get_db_connection(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version     TEXT PRIMARY KEY,
                applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );
            """
        )
        conn.commit()

        rows = conn.execute("SELECT version FROM schema_migrations").fetchall()
        already_applied = {row["version"] for row in rows}

        for sql_file in migration_files:
            version = sql_file.name
            if version in already_applied:
                continue

            sql = sql_file.read_text(encoding="utf-8")
            # executescript commits any pending transaction first, so we run
            # the migration SQL and then record the version atomically.
            conn.executescript(sql)
            apply_pragmas(conn)
            conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                (version, utc_now_iso()),
            )
            conn.commit()
            applied_now.append(version)

    return applied_now


def cleanup_expired_refresh_tokens(conn: sqlite3.Connection) -> int:
    now = datetime.now(UTC)
    expired_cutoff = (now - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    revoked_cutoff = (now - timedelta(days=30)).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

    cursor = conn.execute(
        """
        DELETE FROM refresh_tokens
        WHERE expires_at < ?
           OR (revoked_at IS NOT NULL AND revoked_at < ?)
        """,
        (expired_cutoff, revoked_cutoff),
    )
    conn.commit()
    return cursor.rowcount


def check_db_health(db_path: Path) -> bool:
    try:
        with get_db_connection(db_path) as conn:
            row = conn.execute("SELECT 1 AS ok").fetchone()
            return bool(row and row["ok"] == 1)
    except sqlite3.Error:
        return False
