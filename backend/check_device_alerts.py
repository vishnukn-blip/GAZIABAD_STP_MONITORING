"""Standalone STP device inactivity email alert checker for cron."""

import html
import json
import os
import smtplib
import sqlite3
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

DEFAULT_DB_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "backend_data",
    "stp_config.db",
)
DB_PATH = os.environ.get("STP_DB_PATH", DEFAULT_DB_PATH)
STATE_FILE = os.environ.get("ALERT_STATE_FILE", "/tmp/stp_alert_state.json")
THRESHOLD_MINUTES = int(os.environ.get("ALERT_THRESHOLD_MINUTES", "10"))

SMTP_USER = os.environ.get("SMTP_USER", "")
SMTP_PASS = os.environ.get("SMTP_APP_PASSWORD", "")
REQUIRED_RECIPIENTS = [
    "vishnukn@nimblevision.io",
    "ceo@nimblevision.io",
    "vithul.vs@gmail.com",
]
CONFIGURED_RECIPIENTS = [
    address.strip()
    for address in os.environ.get("ALERT_RECIPIENTS", "").split(",")
    if address.strip()
]
RECIPIENTS = list(dict.fromkeys(REQUIRED_RECIPIENTS + CONFIGURED_RECIPIENTS))


def ist_now() -> datetime:
    """Return current IST timestamp matching database recorded_at values."""
    return datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=5, minutes=30)


def load_state() -> dict:
    """Load per-device alert state so repeated cron runs do not spam."""
    if os.path.exists(STATE_FILE):
        try:
            with open(STATE_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {}


def save_state(state: dict) -> None:
    """Persist per-device alert state."""
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)


def send_mail(subject: str, body: str) -> None:
    """Send alert email via Google SMTP (SSL port 465)."""
    if not SMTP_USER or not SMTP_PASS:
        raise RuntimeError("SMTP_USER and SMTP_APP_PASSWORD environment variables are required")

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = SMTP_USER
    msg["To"] = ", ".join(RECIPIENTS)
    msg.set_content(body)

    is_recovery = subject.startswith("[STP RECOVERED]")
    badge_text = "DEVICE RECOVERED" if is_recovery else "DEVICE OFFLINE"
    badge_bg = "#dcfce7" if is_recovery else "#fee2e2"
    badge_fg = "#166534" if is_recovery else "#b91c1c"
    html_body = f"""<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
    <div style="max-width:680px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;">
      <span style="display:inline-block;padding:6px 12px;background:{badge_bg};color:{badge_fg};border-radius:999px;font-size:12px;font-weight:bold;letter-spacing:.4px;">{badge_text}</span>
      <h2 style="margin:18px 0 12px;font-size:20px;">{html.escape(subject)}</h2>
      <pre style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.6 Arial,Helvetica,sans-serif;color:#374151;">{html.escape(body)}</pre>
    </div>
  </body>
</html>"""
    msg.add_alternative(html_body, subtype="html")

    ctx = ssl.create_default_context()
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ctx, timeout=20) as srv:
        srv.login(SMTP_USER, SMTP_PASS)
        srv.send_message(msg)


def main() -> None:
    """Check all active registered devices for stale electrical_history data."""
    now = ist_now()
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()

    cur.execute("SELECT json_data FROM config_store WHERE key = 'devices'")
    row = cur.fetchone()
    devices = json.loads(row[0]) if row and row[0] else []

    state = load_state()
    down_alerts = []
    recovered_alerts = []

    for d in devices:
        if not d.get("is_active", 1):
            continue
        dev_id = str(d.get("device_id") or "").strip()
        dev_name = d.get("device_name") or d.get("name") or dev_id
        if not dev_id or dev_id == "98203928":
            continue

        cur.execute("SELECT MAX(recorded_at) FROM electrical_history WHERE device_id = ?", (dev_id,))
        last_history_ts = (cur.fetchone() or [None])[0]
        cur.execute("SELECT MAX(updated_at) FROM electrical_telemetry WHERE device_id = ?", (dev_id,))
        last_staging_ts = (cur.fetchone() or [None])[0]

        candidates = []
        if last_history_ts:
            try:
                history_dt = datetime.strptime(str(last_history_ts).split(".")[0], "%Y-%m-%d %H:%M:%S")
                candidates.append((history_dt, str(last_history_ts)))
            except Exception:
                pass
        if last_staging_ts:
            try:
                raw_staging = str(last_staging_ts).strip()
                if raw_staging.endswith("Z"):
                    raw_staging = raw_staging[:-1] + "+00:00"
                staging_dt = datetime.fromisoformat(raw_staging)
                if staging_dt.tzinfo is not None:
                    staging_dt = staging_dt.astimezone(timezone(timedelta(hours=5, minutes=30))).replace(tzinfo=None)
                candidates.append((staging_dt, staging_dt.strftime("%Y-%m-%d %H:%M:%S")))
            except Exception:
                pass

        last_dt, last_ts = max(candidates, key=lambda item: item[0]) if candidates else (None, None)
        age_mins = round((now - last_dt).total_seconds() / 60.0, 1) if last_dt else None

        is_stale = (age_mins is None) or (age_mins > THRESHOLD_MINUTES)
        was_alerted = bool(state.get(dev_id, False))

        if is_stale and not was_alerted:
            age_label = f"{age_mins} min ago" if age_mins is not None else "no data"
            down_alerts.append(f"- {dev_name} ({dev_id}): last data = {last_ts or 'NEVER'} ({age_label})")
            state[dev_id] = True
        elif not is_stale and was_alerted:
            recovered_alerts.append(f"- {dev_name} ({dev_id}): resumed at {last_ts} ({age_mins} min ago)")
            state[dev_id] = False

    conn.close()

    if down_alerts:
        send_mail(
            f"[STP ALERT] 🔴 Device(s) not reporting for >{THRESHOLD_MINUTES} min",
            f"Checked at {now.strftime('%Y-%m-%d %H:%M:%S')} IST (threshold: {THRESHOLD_MINUTES} min):\n\n"
            + "\n".join(down_alerts),
        )
        print(f"[{now}] Sent DOWN alert for {len(down_alerts)} device(s)")

    if recovered_alerts:
        send_mail(
            "[STP RECOVERED] 🟢 Device(s) reporting again",
            f"Checked at {now.strftime('%Y-%m-%d %H:%M:%S')} IST:\n\n"
            + "\n".join(recovered_alerts),
        )
        print(f"[{now}] Sent RECOVERY alert for {len(recovered_alerts)} device(s)")

    save_state(state)


if __name__ == "__main__":
    main()
