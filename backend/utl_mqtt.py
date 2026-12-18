"""
UTL Water Quality & MFM376 MQTT Subscriber + Dedicated SQLite Storage (utl.db).

Keeps all UTL telemetry isolated from Wabag's stp_config.db and reuses the
existing host Mosquitto broker (port 1883) as an outbound client so there are
no port conflicts with Adblue Dispenser IoT or Wabag STP services.
"""

import json
import logging
import os
import sqlite3
import threading
from datetime import datetime, timezone
from typing import Any, Callable, Optional

logger = logging.getLogger("UTLMQTT")

DB_DIR = os.getenv("DB_DIR", os.path.join(os.path.dirname(__file__), "data"))
UTL_DB_PATH = os.getenv("UTL_DB_PATH", os.path.join(DB_DIR, "utl.db"))

UTL_TOPICS = (
    "nimblevision-waterquality-version",
    "nimblevision-waterquality-data",
    "nimblevision-waterquality-mfm376",
    "nimblevision-waterquality-motor-status",
)

_DB_INIT_LOCK = threading.Lock()
_DB_INITIALIZED = False


def _utc_now_str() -> str:
    return datetime.now(timezone.utc).replace(tzinfo=None).strftime("%Y-%m-%d %H:%M:%S.%f")


def _parse_ts(value: Any) -> Any:
    if not isinstance(value, str):
        return value
    for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S"):
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    return value


def ensure_utl_db(db_path: Optional[str] = None) -> str:
    """Create utl.db and all UTL tables if they do not exist."""
    global _DB_INITIALIZED
    target_path = db_path or UTL_DB_PATH
    with _DB_INIT_LOCK:
        os.makedirs(os.path.dirname(target_path), exist_ok=True)
        conn = sqlite3.connect(target_path, timeout=10)
        try:
            cur = conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL;")
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS readings_waterquality (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    device_id TEXT,
                    ph REAL,
                    conductivity REAL,
                    turbidity REAL,
                    tss REAL,
                    bod REAL,
                    cod REAL,
                    chlorine REAL,
                    tds REAL,
                    orp REAL,
                    inlet_flow REAL,
                    outlet_flow REAL,
                    total_inlet_flow REAL,
                    total_outlet_flow REAL,
                    recorded_at TEXT NOT NULL
                )
                """
            )
            cur.execute(
                "CREATE INDEX IF NOT EXISTS idx_wq_dev_time ON readings_waterquality (device_id, recorded_at DESC)"
            )

            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS mfm376_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    device_id TEXT,
                    v_avg_ln REAL,
                    v12 REAL,
                    v23 REAL,
                    v31 REAL,
                    v_avg_ll REAL,
                    i1 REAL,
                    i2 REAL,
                    i3 REAL,
                    i_avg REAL,
                    kw1 REAL,
                    kw2 REAL,
                    kw3 REAL,
                    pf_avg REAL,
                    modbus_ok INTEGER,
                    recorded_at TEXT NOT NULL
                )
                """
            )
            cur.execute(
                "CREATE INDEX IF NOT EXISTS idx_mfm_dev_time ON mfm376_logs (device_id, recorded_at DESC)"
            )

            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS waterquality_motor_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    device_id TEXT,
                    motor_auto_mode INTEGER,
                    equalization_tank_low INTEGER,
                    sbr_tank_high INTEGER,
                    treated_water_tank_low INTEGER,
                    treated_water_tank_high INTEGER,
                    sewage_feed_pump_trip_1 INTEGER,
                    sewage_feed_pump_trip_2 INTEGER,
                    air_blower_trip_1 INTEGER,
                    air_blower_trip_2 INTEGER,
                    filter_feedpump_trip_1 INTEGER,
                    filter_feedpump_trip_2 INTEGER,
                    decant_tank_high INTEGER,
                    sbr_tank_low INTEGER,
                    decant_pump_trip_1 INTEGER,
                    decant_pump_trip_2 INTEGER,
                    decant_tank_low INTEGER,
                    sewage_feed_pump_1 INTEGER,
                    sewage_feed_pump_2 INTEGER,
                    air_blower_1 INTEGER,
                    air_blower_2 INTEGER,
                    filter_feed_pump_1 INTEGER,
                    filter_feed_pump_2 INTEGER,
                    decant_pump_1 INTEGER,
                    decant_pump_2 INTEGER,
                    modbus_ok INTEGER,
                    recorded_at TEXT NOT NULL
                )
                """
            )
            cur.execute(
                "CREATE INDEX IF NOT EXISTS idx_wq_motor_dev_time ON waterquality_motor_logs (device_id, recorded_at DESC)"
            )

            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS device_version_waterquality (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    device_id TEXT,
                    version TEXT,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.commit()
            _DB_INITIALIZED = True
        finally:
            conn.close()
    return target_path


def _insert_row(db_path: str, table: str, fields: list[str], values: list[Any]) -> None:
    placeholders = ", ".join(["?"] * len(fields))
    columns = ", ".join(fields)
    conn = sqlite3.connect(db_path, timeout=10)
    try:
        conn.execute(f"INSERT INTO {table} ({columns}) VALUES ({placeholders})", values)
        conn.commit()
    finally:
        conn.close()


def process_utl_mqtt_message(
    topic: str,
    payload: dict[str, Any],
    db_path: Optional[str] = None,
) -> bool:
    """Persist an incoming UTL MQTT JSON message into utl.db."""
    target_path = ensure_utl_db(db_path)
    now_str = _utc_now_str()

    if topic.endswith("-data"):
        fields = [
            "device_id", "ph", "conductivity", "turbidity", "tss", "bod",
            "cod", "chlorine", "tds", "orp", "inlet_flow", "outlet_flow",
            "total_inlet_flow", "total_outlet_flow",
        ]
        values = [payload.get(f) for f in fields]
        if values[0] is None:
            values[0] = "98203928"
        _insert_row(target_path, "readings_waterquality", fields + ["recorded_at"], values + [now_str])
        return True

    if topic.endswith("-mfm376"):
        fields = [
            "device_id", "v_avg_ln", "v12", "v23", "v31", "v_avg_ll",
            "i1", "i2", "i3", "i_avg", "kw1", "kw2", "kw3", "pf_avg", "modbus_ok",
        ]
        values = []
        for f in fields:
            val = payload.get(f)
            if f == "modbus_ok" and val is not None:
                val = int(bool(val))
            values.append(val)
        if values[0] is None:
            values[0] = "98203928"
        _insert_row(target_path, "mfm376_logs", fields + ["recorded_at"], values + [now_str])
        return True

    if topic.endswith("-motor-status"):
        fields = [
            "device_id", "motor_auto_mode", "equalization_tank_low", "sbr_tank_high",
            "treated_water_tank_low", "treated_water_tank_high", "sewage_feed_pump_trip_1",
            "sewage_feed_pump_trip_2", "air_blower_trip_1", "air_blower_trip_2",
            "filter_feedpump_trip_1", "filter_feedpump_trip_2", "decant_tank_high",
            "sbr_tank_low", "decant_pump_trip_1", "decant_pump_trip_2", "decant_tank_low",
            "sewage_feed_pump_1", "sewage_feed_pump_2", "air_blower_1", "air_blower_2",
            "filter_feed_pump_1", "filter_feed_pump_2", "decant_pump_1", "decant_pump_2",
            "modbus_ok",
        ]
        values = []
        for f in fields:
            val = payload.get(f)
            if f != "device_id" and val is not None:
                val = int(bool(val))
            values.append(val)
        if values[0] is None:
            values[0] = "98203928"
        _insert_row(target_path, "waterquality_motor_logs", fields + ["recorded_at"], values + [now_str])
        return True

    if topic.endswith("-version"):
        device_id = payload.get("device_id") or "98203928"
        version = payload.get("version")
        _insert_row(
            target_path,
            "device_version_waterquality",
            ["device_id", "version", "updated_at"],
            [device_id, version, now_str],
        )
        return True

    return False


def query_utl_db(query: str, params: tuple = (), db_path: Optional[str] = None) -> Optional[list[dict]]:
    """Query utl.db using %s or ? placeholders and return list[dict] with parsed datetimes."""
    target_path = ensure_utl_db(db_path)
    sqlite_query = query.replace("%s", "?")
    sqlite_params = []
    for p in params:
        if isinstance(p, datetime):
            if p.tzinfo is not None:
                p = p.astimezone(timezone.utc).replace(tzinfo=None)
            sqlite_params.append(p.strftime("%Y-%m-%d %H:%M:%S.%f"))
        else:
            sqlite_params.append(p)

    conn = sqlite3.connect(target_path, timeout=10)
    try:
        cur = conn.cursor()
        cur.execute(sqlite_query, tuple(sqlite_params))
        colnames = [desc[0] for desc in cur.description] if cur.description else []
        rows = cur.fetchall()
        cur.close()
        result = []
        for r in rows:
            row_dict = dict(zip(colnames, r))
            for ts_col in ("recorded_at", "updated_at"):
                if ts_col in row_dict and row_dict[ts_col] is not None:
                    row_dict[ts_col] = _parse_ts(row_dict[ts_col])
            result.append(row_dict)
        return result
    except Exception as err:
        print(f"UTL SQLite query error: {err}")
        return None
    finally:
        conn.close()


def start_utl_mqtt_subscriber(on_message_saved: Optional[Callable[[str], None]] = None) -> None:
    """Start non-blocking background MQTT subscriber for UTL topics."""
    ensure_utl_db()
    try:
        import paho.mqtt.client as mqtt
    except ImportError:
        print("UTL MQTT: paho-mqtt not installed; subscriber disabled")
        return

    broker_host = os.getenv("UTL_MQTT_HOST", "host.docker.internal")
    broker_port = int(os.getenv("UTL_MQTT_PORT", "1883"))
    mqtt_user = os.getenv("UTL_MQTT_USER", "waterquality_device")
    mqtt_pass = os.getenv("UTL_MQTT_PASS", "WaterQuality@123")

    def _run():
        if hasattr(mqtt, "CallbackAPIVersion"):
            client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION1)
        else:
            client = mqtt.Client()

        if mqtt_user:
            client.username_pw_set(mqtt_user, mqtt_pass)
        client.reconnect_delay_set(min_delay=2, max_delay=30)

        def on_connect(cli, userdata, flags, rc):
            if rc == 0:
                print(f"UTL MQTT: Connected to {broker_host}:{broker_port}")
                for topic in UTL_TOPICS:
                    cli.subscribe(topic)
            else:
                print(f"UTL MQTT: Connection failed with rc={rc}")

        def on_message(cli, userdata, msg):
            try:
                payload = json.loads(msg.payload.decode("utf-8"))
                if isinstance(payload, dict) and process_utl_mqtt_message(msg.topic, payload):
                    if on_message_saved:
                        on_message_saved(msg.topic)
            except Exception as err:
                print(f"UTL MQTT: Failed processing {msg.topic}: {err}")

        client.on_connect = on_connect
        client.on_message = on_message

        hosts_to_try = [broker_host]
        if broker_host == "host.docker.internal":
            hosts_to_try.append("127.0.0.1")

        for host in hosts_to_try:
            try:
                client.connect_async(host, broker_port, keepalive=60)
                client.loop_start()
                print(f"UTL MQTT: Background subscriber started (target {host}:{broker_port})")
                return
            except Exception as err:
                print(f"UTL MQTT: Could not start subscriber for {host}:{broker_port}: {err}")

    threading.Thread(target=_run, name="utl-mqtt-init", daemon=True).start()
