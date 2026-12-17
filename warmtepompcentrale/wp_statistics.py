"""Internal read-only statistics from the configured Home Assistant recorder sources."""
import datetime as dt
import json
import logging
import math
import sqlite3
import threading
import time
import urllib.parse
from zoneinfo import ZoneInfo

LOG = logging.getLogger("warmtepompcentrale.statistieken")
UTC = dt.timezone.utc
PREFIX = "sensor.wp_role_wp_"
SOURCE_ROLES = {
    "compressor": "binary_sensor.wp_role_daikin_compressor",
    "valve": "sensor.wp_role_daikin_3_wegklep_functie",
    "electric": "sensor.wp_role_daikin_opgenomen_vermogen",
    "thermal": "sensor.wp_role_daikin_thermisch_vermogen_warmtepomp",
    "defrost": "binary_sensor.wp_role_daikin_ontdooien_actief_discrete_input",
}
NAMES = {
    "bedrijfstype_dagstatistieken": ("Bedrijfstype", ""),
    "ontdooicycli_vandaag_v7": ("Ontdooicycli vandaag", ""),
    "ontdooiduur_laatst_bevestigd": ("Laatste ontdooiduur", "min"),
    "ontdooitijd_laatst_bevestigd": ("Laatste ontdooieinde", ""),
    "ontdooiing_recorder": ("Laatste ontdooiing", ""),
    "ontdooistart_laatst_bevestigd": ("Laatste ontdooistart", ""),
}
for mode in ("cv", "ww"):
    for metric, label, unit in (
        ("elektrisch", "Elektrisch verbruik", "kWh"),
        ("thermisch", "Thermische energie", "kWh"),
        ("compressor_draaiuren", "Compressor draaiuren", "h"),
        ("compressor_starts", "Compressorstarts", ""),
    ):
        NAMES[metric + "_" + mode + "_vandaag"] = (label + " " + mode.upper() + " vandaag", unit)
    NAMES["dag_cop_" + mode] = ("Dag-COP " + mode.upper(), "")
    NAMES["elektrisch_vermogen_" + mode] = ("Elektrisch vermogen " + mode.upper(), "W")
    NAMES["thermisch_vermogen_" + mode] = ("Thermisch vermogen " + mode.upper(), "W")
ROLES = {PREFIX + key for key in NAMES}

def iso(ts):
    return dt.datetime.fromtimestamp(ts, UTC).isoformat()

def timestamp(value):
    try:
        return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    except (ValueError, TypeError, AttributeError):
        return None

def classify(value):
    s = str(value or "").lower().strip()
    if s == "ww" or any(word in s for word in ("tapwater", "warmwater", "warm water", "dhw", "boiler", "tank heating", "sww")):
        return "ww"
    if any(word in s for word in ("ruimteverwarming", "verwarming", "verwarmen", "heating", "cv", "buffer")):
        return "cv"
    return None

def power(record):
    if not record:
        return None
    try:
        n = float(record["state"])
        unit = str(record.get("attributes", {}).get("unit_of_measurement", "")).strip().lower()
        if not math.isfinite(n) or unit not in ("w", "kw"):
            return None
        return max(0, n * (1000 if unit == "kw" else 1))
    except (ValueError, TypeError, KeyError):
        return None

def state_of(record):
    return record.get("state") if record else None

def read_history(ha, sources, start, end):
    ids = sorted({v for v in sources.values() if v})
    result = {k: [] for k in sources}
    if not ids or end <= start:
        return result
    query = urllib.parse.urlencode({"filter_entity_id": ",".join(ids), "end_time": iso(end), "significant_changes_only": "0"})
    raw = ha("/history/period/" + urllib.parse.quote(iso(start), safe="") + "?" + query, timeout=45)
    by_id = {}
    for group in raw:
        if not group:
            continue
        entity = group[0].get("entity_id")
        if entity not in ids:
            continue
        records = []
        for record in group:
            ts = timestamp(record.get("last_updated") or record.get("last_changed"))
            if ts is not None and ts <= end:
                records.append((max(start, ts), record))
        by_id[entity] = sorted(records, key=lambda x: x[0])
    for key, entity in sources.items():
        result[key] = by_id.get(entity, [])
    return result

def empty_day(start):
    return {"start": start, "cursor": start, "values": {}, "totals": {m: {"seconds": 0.0, "starts": 0, "electric": 0.0, "thermal": 0.0} for m in ("cv", "ww")}, "known": {"compressor": 0.0, "valve": 0.0, "electric": 0.0, "thermal": 0.0}, "missing": 0.0}

def advance(day, events, end):
    """Integrate left-held measured W, grouping simultaneous valve and compressor changes."""
    start = day["cursor"]
    current = day["values"]
    batches = {}
    for key, records in events.items():
        if not records or records[0][0] > start:
            # No recorder baseline means the source is unknown, not zero.
            batches.setdefault(start, {})[key] = None
        for ts, record in records:
            if start <= ts <= end:
                batches.setdefault(ts, {})[key] = record
    batches.setdefault(end, {})
    prev = start
    for ts in sorted(batches):
        seconds = max(0, ts - prev)
        compressor = state_of(current.get("compressor"))
        mode = classify(state_of(current.get("valve")))
        ep, tp = power(current.get("electric")), power(current.get("thermal"))
        for key, valid in (("compressor", compressor in ("on", "off")), ("valve", mode is not None), ("electric", ep is not None), ("thermal", tp is not None)):
            if valid:
                day["known"][key] += seconds
        if compressor not in ("on", "off") or (compressor == "on" and (mode is None or ep is None or tp is None)):
            day["missing"] += seconds
        if compressor == "on" and mode:
            total = day["totals"][mode]
            total["seconds"] += seconds
            if ep is not None:
                total["electric"] += ep * seconds / 3600000
            if tp is not None:
                total["thermal"] += tp * seconds / 3600000
        current.update(batches[ts])
        next_mode = classify(state_of(current.get("valve")))
        if compressor == "off" and state_of(current.get("compressor")) == "on" and next_mode:
            day["totals"][next_mode]["starts"] += 1
        prev = ts
    day["cursor"] = end

def defrost_cycles(events, midnight, separation, last=None):
    """Count only OFF->ON and confirm duration only with a real ON->OFF."""
    prev = None
    started = None
    previous_start = None
    count = 0
    latest_start = None
    last = last or {}
    seen = False
    for ts, record in events:
        state = state_of(record)
        if state in ("on", "off"):
            seen = True
        if prev == "off" and state == "on":
            started = ts
            latest_start = ts
            if ts >= midnight and (previous_start is None or ts - previous_start >= separation):
                count += 1
            previous_start = ts
        elif prev == "on" and state == "off":
            if started is not None and ts >= started and ts >= last.get("end", 0):
                last = {"start": started, "end": ts, "duration": (ts - started)/60}
            started = None
        elif state not in ("on", "off"):
            started = None
        prev = state
    return (count if seen else None), last, latest_start

def metrics(day, defrost, ts):
    data = {}
    stamp = iso(ts)
    def emit(key, value, extra=None):
        label, unit = NAMES[key]
        attrs = {"friendly_name": label, "unit_of_measurement": unit, "bron": "Add-on · Recorder", "onvolledig": day["missing"] > 0}
        if extra:
            attrs.update(extra)
        role = PREFIX + key
        data[role] = {"entity_id": role, "state": "unavailable" if value is None else str(value), "attributes": attrs, "last_updated": stamp}
    cur = day["values"]
    mode = classify(state_of(cur.get("valve")))
    compressor = state_of(cur.get("compressor"))
    emit("bedrijfstype_dagstatistieken", mode.upper() if mode else "Onbekend")
    base_valid = day["known"]["compressor"] > 0 and day["known"]["valve"] > 0
    for m, totals in day["totals"].items():
        e = round(totals["electric"], 4) if base_valid and day["known"]["electric"] > 0 else None
        t = round(totals["thermal"], 4) if base_valid and day["known"]["thermal"] > 0 else None
        emit("elektrisch_" + m + "_vandaag", e)
        emit("thermisch_" + m + "_vandaag", t)
        emit("compressor_draaiuren_" + m + "_vandaag", round(totals["seconds"]/3600, 5) if base_valid else None)
        emit("compressor_starts_" + m + "_vandaag", totals["starts"] if base_valid else None)
        emit("dag_cop_" + m, round(t/e, 2) if e is not None and e > 0.01 and t is not None else None)
        for key, name in (("electric", "elektrisch"), ("thermal", "thermisch")):
            p = power(cur.get(key))
            emit(name + "_vermogen_" + m, round(p, 2) if p is not None and compressor == "on" and mode == m else 0 if p is not None and compressor in ("on", "off") else None)
    count, last, latest = defrost
    emit("ontdooicycli_vandaag_v7", count, {"onvolledig": count is None})
    emit("ontdooistart_laatst_bevestigd", iso(latest or last["start"]) if latest or last else None)
    emit("ontdooitijd_laatst_bevestigd", iso(last["end"]) if last else None)
    emit("ontdooiduur_laatst_bevestigd", round(last["duration"], 1) if last else None)
    emit("ontdooiing_recorder", last.get("end"), {"duur_min": round(last["duration"], 2) if last else None})
    return data

class Statistics:
    def __init__(self, ha, mapping, config, db_path="/data/warmtepomp_statistieken.sqlite"):
        self.ha = ha
        self.sources = {name: mapping.get(role) for name, role in SOURCE_ROLES.items()}
        self.enabled = config.get("modus", "intern") == "intern"
        self.interval = max(30, min(600, int(config.get("interval_seconden", 60))))
        self.separation = max(0, min(180, int(config.get("ontdooi_tussenruimte_minuten", 20)))) * 60
        self.lookback = max(1, min(30, int(config.get("ontdooi_historie_dagen", 7))))
        try:
            self.zone = ZoneInfo(config.get("tijdzone", "Europe/Amsterdam"))
        except (ValueError, KeyError):
            LOG.warning("Ongeldige statistiekentijdzone; Europe/Amsterdam gebruikt")
            self.zone = ZoneInfo("Europe/Amsterdam")
        self.key = json.dumps([self.sources, str(self.zone), self.separation], sort_keys=True)
        self.db_path = db_path
        self.lock = threading.Lock()
        self.current = {}
        self.day = None
        self.last = {}
        self.last_error = False

    def connect(self):
        con = sqlite3.connect(self.db_path, timeout=10)
        con.execute("CREATE TABLE IF NOT EXISTS checkpoints (config TEXT PRIMARY KEY, day TEXT, last TEXT)")
        con.execute("CREATE TABLE IF NOT EXISTS samples (config TEXT, time REAL, data TEXT, PRIMARY KEY(config,time))")
        return con

    def midnight(self, now):
        local = dt.datetime.fromtimestamp(now, self.zone)
        return local.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()

    def initialize(self):
        with self.connect() as con:
            row = con.execute("SELECT day,last FROM checkpoints WHERE config=?", (self.key,)).fetchone()
        if row:
            self.day, self.last = json.loads(row[0]), json.loads(row[1])

    def persist(self, data=None):
        ts = self.day["cursor"]
        with self.connect() as con:
            con.execute("INSERT OR REPLACE INTO checkpoints VALUES(?,?,?)", (self.key, json.dumps(self.day), json.dumps(self.last)))
            if data:
                con.execute("INSERT OR REPLACE INTO samples VALUES(?,?,?)", (self.key, ts, json.dumps({k:v["state"] for k,v in data.items()})))
            con.execute("DELETE FROM samples WHERE time < ?", (time.time()-7*86400,))

    def calculate(self, now):
        midnight = self.midnight(now)
        end = now - 20  # Recorder has time to commit; monotonic checkpoints prevent double counting.
        if end <= midnight:
            return
        if self.day is None or self.day["start"] != midnight or self.day["cursor"] > end:
            self.day = empty_day(midnight)
        power_sources = {k:v for k,v in self.sources.items() if k != "defrost"}
        while self.day["cursor"] < end:
            start = self.day["cursor"]
            stop = min(end, start + 3600)
            events = read_history(self.ha, power_sources, start, stop)
            advance(self.day, events, stop)
            self.persist()
        defrost_events = read_history(self.ha, {"defrost":self.sources["defrost"]}, midnight-self.lookback*86400, end)["defrost"]
        result = defrost_cycles(defrost_events, midnight, self.separation, self.last)
        self.last = result[1]
        data = metrics(self.day, result, end)
        self.persist(data)
        with self.lock:
            self.current = data

    def run(self):
        while True:
            try:
                self.initialize()
                break
            except Exception:
                LOG.warning("Statistiekenopslag nog niet beschikbaar")
                time.sleep(self.interval)
        while True:
            try:
                self.calculate(time.time())
                if self.last_error:
                    LOG.info("Statistieken hersteld")
                self.last_error = False
            except Exception as exc:
                if not self.last_error:
                    LOG.warning("Statistieken niet bijgewerkt: %s", type(exc).__name__)
                self.last_error = True
            time.sleep(self.interval)

    def start(self):
        if self.enabled:
            threading.Thread(target=self.run, name="wp-statistieken", daemon=True).start()

    def snapshot(self):
        with self.lock:
            data = self.current
            if not data:
                return {}
            stamp = timestamp(next(iter(data.values()))["last_updated"])
            if stamp is None or stamp < self.midnight(time.time()):
                return {}
            if time.time() - stamp > self.interval * 2 + 60:
                return {k:dict(v, attributes=dict(v["attributes"], onvolledig=True, bron="Add-on · Recorder (verouderd)")) for k,v in data.items()}
            return data

    def history(self, entity, hours):
        if not self.enabled or entity not in ROLES or hours not in (6,24,72,168):
            raise ValueError("Ongeldige statistiekenhistorie")
        with self.connect() as con:
            rows = con.execute("SELECT time,data FROM samples WHERE config=? AND time>=? ORDER BY time", (self.key,time.time()-hours*3600)).fetchall()
        return [{"time":iso(ts),"state":json.loads(raw).get(entity,"unavailable")} for ts,raw in rows]
