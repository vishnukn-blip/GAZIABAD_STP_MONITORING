"""Standalone STP device inactivity email alert checker for cron."""

import html
import json
import os
import smtplib
import sqlite3
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from urllib.parse import urlencode
from urllib.request import Request, urlopen

DEFAULT_DB_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "backend_data",
    "stp_config.db",
)
DB_PATH = os.environ.get("STP_DB_PATH", DEFAULT_DB_PATH)
STATE_FILE = os.environ.get("ALERT_STATE_FILE", "/tmp/stp_alert_state.json")
THRESHOLD_MINUTES = int(os.environ.get("ALERT_THRESHOLD_MINUTES", "10"))
NIMBLEVISION_API_URL = os.environ.get(
    "NIMBLEVISION_API_URL",
    "http://nimblevision.io/public/api/getDeviceDiagnosticInfoNisensu",
)
IST = timezone(timedelta(hours=5, minutes=30))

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

    is_recovery = "RECOVERED" in subject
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


def parse_source_timestamp(value: object) -> datetime | None:
    """Parse a NimbleVision timestamp into naive IST, matching alert times."""
    if value is None or not str(value).strip():
        return None
    raw = str(value).strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed
    return parsed.astimezone(IST).replace(tzinfo=None)


def fetch_nimblevision_record(device: dict) -> tuple[dict | None, str | None]:
    """Fetch the newest raw motor/water record for one active device."""
    device_id = str(device.get("device_id") or "").strip()
    api_key = str(device.get("api_key") or os.environ.get("NIMBLEVISION_API_KEY") or "").strip()
    api_token = str(device.get("api_token") or os.environ.get("NIMBLEVISION_API_TOKEN") or "").strip()
    if not api_key or not api_token:
        return None, "API credentials are not configured"

    query = urlencode({"key": api_key, "token": api_token, "device_id": device_id})
    request = Request(
        f"{NIMBLEVISION_API_URL}?{query}",
        headers={"Accept": "application/json", "User-Agent": "STP-Device-Alert/1.0"},
    )
    try:
        with urlopen(request, timeout=8) as response:
            if response.status != 200:
                return None, f"HTTP {response.status}"
            payload = json.loads(response.read().decode("utf-8"))
    except Exception as exc:
        status = getattr(exc, "code", None)
        return None, f"HTTP {status}" if status else type(exc).__name__

    if isinstance(payload, dict):
        nested = payload.get("data")
        records = nested if isinstance(nested, list) else ([nested] if isinstance(nested, dict) else [payload])
    elif isinstance(payload, list):
        records = payload
    else:
        records = []
    records = [record for record in records if isinstance(record, dict)]
    if not records:
        return None, "API returned no device records"

    timestamped = [
        (parse_source_timestamp(record.get("timestamp")), record)
        for record in records
    ]
    timestamped = [(stamp, record) for stamp, record in timestamped if stamp is not None]
    if timestamped:
        return max(timestamped, key=lambda item: item[0])[1], None
    return records[0], None


def expected_nimble_fields(device_id: str, tanks: list, motors: list) -> set[str]:
    """Return water-level and configured motor run/trip fields for a device."""
    fields = {"water_level"}
    device_tanks = [
        tank for tank in tanks
        if str(tank.get("device_id") or tank.get("device") or "").strip() == device_id
    ]
    tank_names = {
        str(tank.get("tank_name") or tank.get("name") or "").strip()
        for tank in device_tanks
    }
    for tank in device_tanks:
        for motor in tank.get("motors", []):
            if isinstance(motor, dict):
                for field_name in (motor.get("run_param_key"), motor.get("trip_param_key")):
                    if field_name:
                        fields.add(str(field_name))

    for motor in motors:
        if not isinstance(motor, dict):
            continue
        motor_device = str(motor.get("device_id") or motor.get("device") or "").strip()
        motor_tank = str(motor.get("tank") or motor.get("tank_name") or "").strip()
        if motor_device and motor_device != device_id:
            continue
        if motor_tank and motor_tank not in tank_names:
            continue
        if tank_names and not motor_tank and not motor_device:
            continue
        for field_name in (motor.get("run_param_key"), motor.get("trip_param_key")):
            if field_name:
                fields.add(str(field_name))
    return fields


def main() -> None:
    """Check electrical DB freshness and NimbleVision motor/water freshness."""
    now = ist_now()
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()

    cur.execute("SELECT key, json_data FROM config_store WHERE key IN ('devices', 'tanks', 'motors')")
    config_rows = {key: value for key, value in cur.fetchall()}
    devices = json.loads(config_rows.get("devices") or "[]")
    tanks = json.loads(config_rows.get("tanks") or "[]")
    motors = json.loads(config_rows.get("motors") or "[]")

    state = load_state()
    electrical_down_alerts = []
    electrical_recovered_alerts = []
    nimble_down_alerts = []
    nimble_recovered_alerts = []
    nimble_states = state.setdefault("_nimblevision_api", {})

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
            electrical_down_alerts.append(f"- {dev_name} ({dev_id}): last electrical post = {last_ts or 'NEVER'} ({age_label})")
            state[dev_id] = True
        elif not is_stale and was_alerted:
            electrical_recovered_alerts.append(f"- {dev_name} ({dev_id}): electrical posts resumed at {last_ts} ({age_mins} min ago)")
            state[dev_id] = False

        api_state = nimble_states.setdefault(dev_id, {})
        api_was_down = bool(api_state.get("down", False))
        api_record, api_error = fetch_nimblevision_record(d)
        latest_api_ts = parse_source_timestamp(api_record.get("timestamp")) if api_record else None
        if latest_api_ts:
            api_state["last_data_at"] = latest_api_ts.isoformat(timespec="seconds")

        api_problems = []
        if api_error:
            api_problems.append(api_error)
        if not api_record:
            api_problems.append("no device record")
        elif not latest_api_ts:
            api_problems.append("record has no valid timestamp")
        else:
            api_age_mins = round((now - latest_api_ts).total_seconds() / 60.0, 1)
            if api_age_mins > THRESHOLD_MINUTES:
                api_problems.append(f"latest API data is {api_age_mins} min old")

            expected_fields = expected_nimble_fields(dev_id, tanks, motors)
            missing_fields = sorted(
                field_name for field_name in expected_fields
                if field_name not in api_record or api_record.get(field_name) is None or str(api_record.get(field_name)).strip() == ""
            )
            if missing_fields:
                api_problems.append("missing fields: " + ", ".join(missing_fields))

        api_issue = "; ".join(dict.fromkeys(api_problems))
        problem_since = parse_source_timestamp(api_state.get("problem_since"))
        if api_issue:
            if problem_since is None:
                problem_since = now
                api_state["problem_since"] = now.isoformat(timespec="seconds")
            api_last_data_at = parse_source_timestamp(api_state.get("last_data_at"))
            if latest_api_ts and (now - latest_api_ts).total_seconds() > THRESHOLD_MINUTES * 60:
                api_is_down = True
            elif api_last_data_at and (now - api_last_data_at).total_seconds() > THRESHOLD_MINUTES * 60:
                api_is_down = True
            else:
                api_is_down = (now - problem_since).total_seconds() > THRESHOLD_MINUTES * 60
        else:
            api_is_down = False
            api_state.pop("problem_since", None)

        if api_is_down and not api_was_down:
            last_api_label = api_state.get("last_data_at") or "no valid API timestamp"
            nimble_down_alerts.append(
                f"- {dev_name} ({dev_id}): {api_issue}; last valid API data = {last_api_label}"
            )
            api_state["down"] = True
        elif not api_is_down and api_was_down:
            last_api_label = api_state.get("last_data_at") or "current API response"
            nimble_recovered_alerts.append(
                f"- {dev_name} ({dev_id}): NimbleVision motor/water data resumed at {last_api_label}"
            )
            api_state["down"] = False

    conn.close()

    if electrical_down_alerts:
        send_mail(
            f"[STP ELECTRICAL ALERT] 🔴 Electrical posts missing for >{THRESHOLD_MINUTES} min",
            f"Checked at {now.strftime('%Y-%m-%d %H:%M:%S')} IST (threshold: {THRESHOLD_MINUTES} min):\n\n"
            + "\n".join(electrical_down_alerts),
        )
        print(f"[{now}] Sent ELECTRICAL DOWN alert for {len(electrical_down_alerts)} device(s)")

    if electrical_recovered_alerts:
        send_mail(
            "[STP ELECTRICAL RECOVERED] 🟢 Electrical posts resumed",
            f"Checked at {now.strftime('%Y-%m-%d %H:%M:%S')} IST:\n\n"
            + "\n".join(electrical_recovered_alerts),
        )
        print(f"[{now}] Sent ELECTRICAL RECOVERY alert for {len(electrical_recovered_alerts)} device(s)")

    if nimble_down_alerts:
        send_mail(
            f"[STP NIMBLEVISION ALERT] 🔴 Motor/water API data unavailable for >{THRESHOLD_MINUTES} min",
            f"Checked at {now.strftime('%Y-%m-%d %H:%M:%S')} IST (threshold: {THRESHOLD_MINUTES} min):\n\n"
            + "\n".join(nimble_down_alerts),
        )
        print(f"[{now}] Sent NIMBLEVISION DOWN alert for {len(nimble_down_alerts)} device(s)")

    if nimble_recovered_alerts:
        send_mail(
            "[STP NIMBLEVISION RECOVERED] 🟢 Motor/water API data resumed",
            f"Checked at {now.strftime('%Y-%m-%d %H:%M:%S')} IST:\n\n"
            + "\n".join(nimble_recovered_alerts),
        )
        print(f"[{now}] Sent NIMBLEVISION RECOVERY alert for {len(nimble_recovered_alerts)} device(s)")

    save_state(state)


if __name__ == "__main__":
    main()
