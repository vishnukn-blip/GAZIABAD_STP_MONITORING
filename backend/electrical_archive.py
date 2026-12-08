"""Schema migration and daily archival for incoming electrical telemetry."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Optional

IST_OFFSET = timedelta(hours=5, minutes=30)


def _create_electrical_telemetry_table(conn: sqlite3.Connection, table_name: str = "electrical_telemetry") -> None:
    conn.execute(f"""
        CREATE TABLE IF NOT EXISTS {table_name} (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            device_id TEXT NOT NULL,
            meter_id TEXT NOT NULL DEFAULT '1',
            payload_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    """)


def ensure_electrical_storage(conn: sqlite3.Connection) -> None:
    """Migrate latest-only electrical snapshots to append-only daily staging safely."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        existing = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='electrical_telemetry'"
        ).fetchone()

        if not existing:
            _create_electrical_telemetry_table(conn)
        else:
            columns = conn.execute("PRAGMA table_info(electrical_telemetry)").fetchall()
            id_is_primary_key = any(row[1] == "id" and row[5] == 1 for row in columns)
            if not id_is_primary_key:
                legacy_name = "electrical_telemetry_legacy_migration"
                legacy_exists = conn.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (legacy_name,)
                ).fetchone()
                if legacy_exists:
                    raise RuntimeError(f"Refusing electrical telemetry migration: {legacy_name} already exists")
                conn.execute(f"ALTER TABLE electrical_telemetry RENAME TO {legacy_name}")
                _create_electrical_telemetry_table(conn)
                conn.execute(f"""
                    INSERT INTO electrical_telemetry (device_id, meter_id, payload_json, updated_at)
                    SELECT device_id, COALESCE(meter_id, '1'), COALESCE(payload_json, '{{}}'),
                           COALESCE(updated_at, '')
                    FROM {legacy_name}
                """)
                conn.execute(f"DROP TABLE {legacy_name}")

        # Normalize old UTC ISO values and new writes to a single IST wall-clock format.
        for row_id, updated_at in conn.execute(
            "SELECT id, updated_at FROM electrical_telemetry WHERE updated_at IS NOT NULL AND updated_at <> ''"
        ).fetchall():
            parsed_utc = _parse_received_at(updated_at)
            updated_ist = parsed_utc.astimezone(timezone(IST_OFFSET)).replace(tzinfo=None)
            normalized = updated_ist.isoformat(sep=" ", timespec="microseconds")
            if normalized != updated_at:
                conn.execute("UPDATE electrical_telemetry SET updated_at = ? WHERE id = ?", (normalized, row_id))

        conn.execute("CREATE INDEX IF NOT EXISTS idx_electrical_telemetry_latest ON electrical_telemetry(device_id, meter_id, updated_at DESC, id DESC)")
        conn.execute("""
            CREATE TABLE IF NOT EXISTS electrical_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                device_id TEXT,
                meter_id TEXT,
                i_avg REAL,
                payload_json TEXT,
                recorded_at TEXT,
                source_id INTEGER,
                source_updated_at TEXT
            )
        """)
        history_columns = {row[1] for row in conn.execute("PRAGMA table_info(electrical_history)").fetchall()}
        if "payload_json" not in history_columns:
            conn.execute("ALTER TABLE electrical_history ADD COLUMN payload_json TEXT")
        if "source_id" not in history_columns:
            conn.execute("ALTER TABLE electrical_history ADD COLUMN source_id INTEGER")
        if "source_updated_at" not in history_columns:
            conn.execute("ALTER TABLE electrical_history ADD COLUMN source_updated_at TEXT")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_electrical_history_source_id ON electrical_history(source_id) WHERE source_id IS NOT NULL")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_electrical_history_device_time ON electrical_history(device_id, recorded_at DESC)")
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def _parse_received_at(value: str) -> datetime:
    cleaned = str(value).strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    parsed = datetime.fromisoformat(cleaned)
    if parsed.tzinfo is None:
        # Naive timestamps in these tables are stored as IST wall-clock values.
        parsed = parsed.replace(tzinfo=timezone(IST_OFFSET))
    return parsed.astimezone(timezone.utc)


def _current_ist_midnight(now_utc: Optional[datetime] = None) -> datetime:
    now_utc = now_utc or datetime.now(timezone.utc)
    if now_utc.tzinfo is None:
        now_utc = now_utc.replace(tzinfo=timezone.utc)
    return now_utc.astimezone(timezone(IST_OFFSET)).replace(
        hour=0, minute=0, second=0, microsecond=0, tzinfo=None
    )


def archive_pending_electrical_data(
    db_path: str,
    now_utc: Optional[datetime] = None,
    batch_size: int = 1000,
) -> int:
    """Archive all completed-IST-day readings; retain staging rows until copy verifies."""
    cutoff_ist = _current_ist_midnight(now_utc).isoformat(sep=" ", timespec="microseconds")
    conn = sqlite3.connect(db_path, timeout=30)
    archived_total = 0
    try:
        ensure_electrical_storage(conn)
        while True:
            conn.execute("BEGIN IMMEDIATE")
            rows = conn.execute("""
                SELECT id, device_id, meter_id, payload_json, updated_at
                FROM electrical_telemetry
                WHERE updated_at IS NOT NULL AND updated_at <> '' AND updated_at < ?
                ORDER BY updated_at, id
                LIMIT ?
            """, (cutoff_ist, batch_size)).fetchall()
            if not rows:
                conn.commit()
                break

            source_ids = []
            for source_id, device_id, meter_id, payload_json, updated_at in rows:
                received_utc = _parse_received_at(updated_at)
                received_ist = received_utc.astimezone(timezone(IST_OFFSET)).replace(tzinfo=None)
                payload = json.loads(payload_json or "{}")
                i_avg_value = payload.get("i_avg") if "i_avg" in payload else payload.get("i1", 0.0)
                i_avg = float(i_avg_value if i_avg_value is not None else 0.0)
                conn.execute("""
                    INSERT OR IGNORE INTO electrical_history
                        (device_id, meter_id, i_avg, payload_json, recorded_at, source_id, source_updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                """, (
                    device_id,
                    meter_id,
                    i_avg,
                    payload_json,
                    received_ist.strftime("%Y-%m-%d %H:%M:%S.%f"),
                    source_id,
                    updated_at,
                ))
                source_ids.append(source_id)

            placeholders = ",".join("?" for _ in source_ids)
            archived_count = conn.execute(f"""
                SELECT COUNT(*)
                FROM electrical_telemetry AS staging
                JOIN electrical_history AS history
                  ON history.source_id = staging.id
                 AND history.device_id = staging.device_id
                 AND history.meter_id = staging.meter_id
                 AND history.payload_json = staging.payload_json
                 AND history.source_updated_at = staging.updated_at
                WHERE staging.id IN ({placeholders})
            """, source_ids).fetchone()[0]
            if archived_count != len(source_ids):
                raise RuntimeError(f"Electrical archive verification failed: {archived_count}/{len(source_ids)} rows")

            conn.execute(
                f"DELETE FROM electrical_telemetry WHERE id IN ({placeholders})",
                source_ids,
            )
            conn.commit()
            archived_total += len(source_ids)
        return archived_total
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
