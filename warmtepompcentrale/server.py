"""Authenticated Home Assistant Ingress server. No independent control loop."""
import datetime as dt
import json
import logging
import math
import mimetypes
import os
import pathlib
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from spotify_account import SpotifyAccount, SpotifyError
from wp_statistics import Statistics, ROLES as STATISTIC_ROLES

WEB = pathlib.Path(__file__).parent / "web"
TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
BASE = "http://supervisor/core/api"
# The drawing uses internal roles, not Home Assistant entity IDs.
# The catalog maps each role to the corresponding existing option key via a
# stable fingerprint. Only /data/options.json supplies actual entity IDs.
CATALOG = json.loads((WEB / "entities.json").read_text(encoding="utf-8"))
CONFIG_IDS = set(CATALOG)
PLAYER = "media_player.wp_role_sonos"
SPOTIFY = "media_player.wp_role_spotify"
LIGHT = "light.wp_role_room_light"
RADIO = {
    "x-rincon-mp3radio://icecast-qmusicnl-cdp.triple-it.nl/Joe_nl.mp3",
    "x-rincon-mp3radio://playerservices.streamtheworld.com/api/livestream-redirect/SRGSTR08.mp3",
}
LOG = logging.getLogger("warmtepompcentrale")
LOCK = threading.Lock()
CACHE = {"states": {}, "updated": 0.0, "last_attempt": 0.0, "online": False}
FORECAST = {}
SPOTIFY_ACCOUNT = SpotifyAccount(os.environ.get("WP_SPOTIFY_ACCOUNT", "/data/spotify_account.json"))
STATIC = {"index.html", "app.js", "thermostat.js", "patch.js", "drawing.js", "style.css", "popups.json", "central-bar.js", "central-bar.css"}
ENTITY_RE = re.compile(r"^[a-z][a-z0-9_]*\.[a-z0-9_]+$")

def read_options(path=None):
    path = pathlib.Path(path or os.environ.get("WP_OPTIONS_PATH", "/data/options.json"))
    options = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    if not isinstance(options, dict):
        raise ValueError("Ongeldige add-onconfiguratie")
    return options

def option_fingerprint(key):
    # FNV-1a, stable across Python and JavaScript. Not used for security.
    value = 2166136261
    for byte in key.encode("utf-8"):
        value = ((value ^ byte) * 16777619) & 0xFFFFFFFF
    return f"{value:08x}"

def load_entity_map(path=None):
    options = read_options(path)
    groups = {}
    for group in {item["group"] for item in CATALOG.values()}:
        values = options.get(group, {})
        if not isinstance(values, dict):
            raise ValueError("Ongeldige configuratiegroep: " + group)
        groups[group] = {option_fingerprint(k): v for k, v in values.items()}
    result = {}
    for role, item in CATALOG.items():
        actual = groups[item["group"]].get(item["key"])
        if actual is None or actual in ("", "uit"):
            result[role] = None
        elif (isinstance(actual, str) and ENTITY_RE.fullmatch(actual)
              and actual.split(".", 1)[0] == role.split(".", 1)[0]):
            result[role] = actual
        else:
            raise ValueError("Ongeldige entiteit of domein voor " + role)
    return result

ENTITY_MAP = load_entity_map()
DISPLAY_MODE = read_options().get("weergave", "auto")
LINK_ENERGIE = read_options().get("link_energie", "auto")
LINK_WONING = read_options().get("link_woning", "auto")
if DISPLAY_MODE not in ("auto", "licht", "statisch", "volledig"):
    DISPLAY_MODE = "auto"
LIVE_ENTITY_MAP = dict(ENTITY_MAP)
# One-time compatibility mapping for saved legacy defaults. Explicit custom options always win.
ROOM_MIGRATIONS = json.loads((pathlib.Path(__file__).parent / "room_migrations.json").read_text(encoding="utf-8"))
DISCOVERED_MAP = {}

def actual_entity(entity):
    if not isinstance(entity, str) or not ENTITY_RE.fullmatch(entity):
        raise ValueError("Entiteit niet gekoppeld")
    actual = LIVE_ENTITY_MAP.get(entity) if entity in ENTITY_MAP else DISCOVERED_MAP.get(entity)
    if not actual:
        raise ValueError("Entiteit niet gekoppeld")
    return actual

def allowed_entity(entity):
    try:
        actual_entity(entity)
        return True
    except ValueError:
        return False

def mapped_states(records):
    global DISCOVERED_MAP, LIVE_ENTITY_MAP
    actual = {s["entity_id"]: s for s in records if isinstance(s, dict) and isinstance(s.get("entity_id"), str)}
    effective = dict(ENTITY_MAP)
    for role, change in ROOM_MIGRATIONS.items():
        # Only replace an exact old default if the explicitly configured replacement exists.
        current = effective.get(role)
        replacement = change["new"]
        if current == change["old"] and replacement in actual:
            effective[role] = replacement
    configured_targets = {v for v in effective.values() if v}
    result = {}
    discovered = {}
    for role, target in effective.items():
        if target and target in actual:
            result[role] = dict(actual[target], entity_id=role)
    # Derive additional sensor prefixes from configured real IDs only.
    # No household-specific prefixes are embedded in the code.
    prefixes = set()
    for prefix in ("sensor.wp_role_daikin_", "sensor.wp_role_regeling_", "sensor.wp_role_traffic_"):
        for role, target in ENTITY_MAP.items():
            if role.startswith(prefix) and target:
                suffix = role[len(prefix):]
                if suffix and target.endswith("_" + suffix):
                    prefixes.add((target[:-len(suffix)], prefix))
    for entity, state in actual.items():
        if entity in configured_targets or not ENTITY_RE.fullmatch(entity):
            continue
        role = None
        for source, prefix in sorted(prefixes, key=lambda pair: -len(pair[0])):
            if entity.startswith(source):
                role = prefix + entity[len(source):]
                break
        if not role and entity.startswith("weather."):
            role = "weather.wp_role_discovery_" + option_fingerprint(entity)
        if role and role not in ENTITY_MAP and role not in discovered:
            discovered[role] = entity
            result[role] = dict(state, entity_id=role)
    LIVE_ENTITY_MAP = effective
    DISCOVERED_MAP = discovered
    return result

def ha(path, data=None, timeout=8):
    if not TOKEN:
        raise RuntimeError("SUPERVISOR_TOKEN ontbreekt")
    req = urllib.request.Request(BASE + path, headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"}, data=None if data is None else json.dumps(data).encode(), method="GET" if data is None else "POST")
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.load(response)

STATISTICS = Statistics(ha, ENTITY_MAP, read_options().get("dagstatistieken", {}))

def states():
    # One shared full refresh for all open browsers; no background player polling.
    with LOCK:
        now = time.monotonic()
        if now - CACHE["last_attempt"] >= 0.85:
            CACHE["last_attempt"] = now
            try:
                result = ha("/states")
                CACHE["states"] = mapped_states(result)
                CACHE["updated"] = time.time()
                CACHE["online"] = True
            except Exception:
                CACHE["online"] = False
        result = dict(CACHE["states"])
        entity_map = {**LIVE_ENTITY_MAP, **DISCOVERED_MAP}
        if STATISTICS.enabled:
            for role in STATISTIC_ROLES:
                result.pop(role, None)
                entity_map[role] = None
            result.update(STATISTICS.snapshot())
        return {"states": result, "updated": CACHE["updated"], "online": CACHE["online"], "entity_map": entity_map, "display_mode": DISPLAY_MODE, "link_energie": LINK_ENERGIE, "link_woning": LINK_WONING}

def forecast(entity, kind):
    if not allowed_entity(entity) or not entity.startswith("weather.") or kind not in ("daily", "hourly"):
        raise ValueError("Ongeldige weersverwachting")
    key = entity, kind
    with LOCK:
        item = FORECAST.get(key)
        if item and time.time() - item[0] < 1800:
            return item[1]
    target = actual_entity(entity)
    result = ha("/services/weather/get_forecasts?return_response", {"entity_id":target,"type":kind})
    response = result.get("service_response", result) if isinstance(result,dict) else {}
    response = {entity: response[target]} if isinstance(response, dict) and target in response else {}
    with LOCK:
        FORECAST[key] = (time.time(), response)
    return response

def spotify_uri(value):
    """Allow Spotify catalogue identifiers only; never arbitrary URLs."""
    if not isinstance(value,str):
        return None
    match = re.fullmatch(r"spotify:(track|album|playlist|artist|episode|show):([A-Za-z0-9]{10,64})", value)
    return value if match else None

def spotify_browse(provider, content_id="", content_type=""):
    if provider not in ("spotify", "sonos"):
        raise ValueError("Onbekende mediabron")
    if len(content_id)>2048 or len(content_type)>128 or any(ord(x)<32 for x in content_id+content_type):
        raise ValueError("Ongeldige media-aanvraag")
    if bool(content_id)!=bool(content_type):
        raise ValueError("Onvolledige media-aanvraag")
    entity = actual_entity(SPOTIFY if provider=="spotify" else PLAYER)
    data = {"entity_id":entity}
    if content_id:
        data.update(media_content_id=content_id,media_content_type=content_type)
    result = ha("/services/media_player/browse_media?return_response", data, timeout=20)
    response = result.get("service_response", result) if isinstance(result,dict) else {}
    tree = response.get(entity)
    if not isinstance(tree,dict):
        raise RuntimeError("Geen mediabrowser beschikbaar")
    return tree

def service(domain, action, entity, params):
    # The standalone fallback controls only those entities and actions in the existing dashboard.
    if not isinstance(params,dict):
        raise ValueError("Ongeldige parameters")
    target = actual_entity(entity)
    data = {"entity_id":target}
    if domain == "light" and entity == LIGHT:
        if action in ("toggle","turn_off") and not params:
            pass
        elif action == "turn_on" and set(params) <= {"brightness_pct","color_temp_kelvin"}:
            for key, value in params.items():
                lo, hi = (1,100) if key == "brightness_pct" else (1000,10000)
                if type(value) not in (int,float) or not lo <= value <= hi:
                    raise ValueError("Waarde buiten bereik")
                data[key] = int(value)
        else:
            raise ValueError("Deze lichtactie is niet toegestaan")
    elif domain == "media_player" and entity == PLAYER:
        if action in ("media_play_pause","media_play","media_pause","media_stop","media_next_track","media_previous_track") and not params:
            pass
        elif action == "volume_set" and set(params) == {"volume_level"} and type(params["volume_level"]) in (int,float) and 0 <= params["volume_level"] <= 1:
            data.update(params)
        elif action == "volume_mute" and set(params) == {"is_volume_muted"} and type(params["is_volume_muted"]) is bool:
            data.update(params)
        elif action == "select_source" and set(params) == {"source"} and isinstance(params["source"],str):
            live = ha("/states/" + target)
            if params["source"] not in (live.get("attributes",{}).get("source_list") or []):
                raise ValueError("Onbekende Sonos-bron")
            data.update(params)
        elif action == "play_media" and set(params) == {"media_content_id","media_content_type"} and params["media_content_id"] in RADIO and params["media_content_type"] == "track":
            data.update(params)
        elif action == "play_media" and set(params) == {"media_content_id","media_content_type"} and spotify_uri(params["media_content_id"]):
            # Sonos accepts these Spotify URIs. Map the exact catalogue type
            # to Sonos instead of accepting arbitrary media types from clients.
            uri = spotify_uri(params["media_content_id"])
            kind = uri.split(":")[1]
            data.update(media_content_id=uri, media_content_type="playlist" if kind=="playlist" else "music")
        else:
            raise ValueError("Deze muziekactie is niet toegestaan")
    elif domain in ("climate","number","switch") and allowed_entity(entity) and entity.startswith(domain+"."):
        # Match only original room controls and the existing explicit number/switch entities.
        if domain == "climate" and (entity not in CONFIG_IDS or not entity.startswith("climate.wp_role_room_")):
            raise ValueError("Niet gekoppelde thermostaat")
        if domain != "climate" and entity not in CONFIG_IDS:
            raise ValueError("Niet gekoppelde bediening")
        live=ha("/states/"+target)
        attr=live.get("attributes",{})
        if live.get("state") in ("unknown","unavailable"):
            raise ValueError("Entiteit niet beschikbaar")
        if domain=="climate" and action=="set_temperature" and set(params)=={"temperature"}:
            n=params["temperature"]
            if type(n) not in (int,float) or not attr.get("min_temp",float("inf")) <= n <= attr.get("max_temp",float("-inf")):
                raise ValueError("Temperatuur buiten bereik")
            data.update(params)
        elif domain=="climate" and action=="set_hvac_mode" and set(params)=={"hvac_mode"} and params["hvac_mode"] in attr.get("hvac_modes",[]):
            data.update(params)
        elif domain=="number" and action=="set_value" and set(params)=={"value"} and type(params["value"]) in (int,float) and attr.get("min",float("inf"))<=params["value"]<=attr.get("max",float("-inf")):
            data.update(params)
        elif domain=="switch" and action in ("turn_on","turn_off") and not params:
            pass
        else:
            raise ValueError("Deze actie is niet toegestaan")
    else:
        raise ValueError("Deze bediening is niet toegestaan")
    result = ha("/services/" + domain + "/" + action, data)
    with LOCK:
        CACHE["last_attempt"] = 0.0
    return result

def history(entity,hours):
    if STATISTICS.enabled and entity in STATISTIC_ROLES:
        return STATISTICS.history(entity, hours)
    if not allowed_entity(entity) or hours not in (6,24,72,168):
        raise ValueError("Ongeldige historieaanvraag")
    entity=actual_entity(entity)
    end=dt.datetime.now(dt.timezone.utc)
    start=end-dt.timedelta(hours=hours)
    path="/history/period/"+urllib.parse.quote(start.isoformat(),safe="") + "?" + urllib.parse.urlencode({"filter_entity_id":entity,"end_time":end.isoformat(),"minimal_response":"", "no_attributes":""})
    result=ha(path, timeout=20)
    return [{"state":e.get("state"),"time":e.get("last_changed") or e.get("last_updated")} for e in (result[0] if result else [])]

def finite_temp(value):
    if type(value) not in (int, float) or not math.isfinite(value):
        return None
    return value

def thermostat_history(entity, hours):
    if entity not in CONFIG_IDS or not entity.startswith("climate.wp_role_room_") or hours not in (6, 24, 72, 168):
        raise ValueError("Ongeldige thermostaat of periode")
    target = actual_entity(entity)
    end = dt.datetime.now(dt.timezone.utc)
    start = end - dt.timedelta(hours=hours)
    path = "/history/period/" + urllib.parse.quote(start.isoformat(), safe="") + "?" + urllib.parse.urlencode({
        "filter_entity_id": target, "end_time": end.isoformat(), "significant_changes_only": "0"
    })
    result = ha(path, timeout=30)
    raw = []
    for record in (result[0] if result else []):
        try:
            when = dt.datetime.fromisoformat((record.get("last_updated") or record.get("last_changed")).replace("Z", "+00:00")).astimezone(dt.timezone.utc)
        except (ValueError, TypeError, AttributeError):
            continue
        if when > end:
            continue
        attrs = record.get("attributes") or {}
        if record.get("state") in ("unavailable", "unknown"):
            attrs = {}
        raw.append([max(when, start).timestamp()*1000, finite_temp(attrs.get("current_temperature")), finite_temp(attrs.get("temperature"))])
    raw.sort(key=lambda p: p[0])
    points = []
    for p in raw:
        if points and p[0] == points[-1][0]:
            points[-1] = p
        elif not points or p[1:] != points[-1][1:]:
            points.append(p)
    if points and points[-1][0] < end.timestamp()*1000:
        points.append([end.timestamp()*1000, *points[-1][1:]])
    sampled = len(points) > 1600
    if sampled:
        # Keep target changes and availability transitions before sampling room readings.
        essential = {0, len(points)-1}
        for i in range(1, len(points)):
            if points[i][2] != points[i-1][2] or (points[i][1] is None) != (points[i-1][1] is None):
                essential.update((i-1, i))
        if len(essential) < 1600:
            remaining = 1600 - len(essential)
            candidates = [i for i in range(len(points)) if i not in essential]
            essential.update(candidates[int(j*len(candidates)/remaining)] for j in range(remaining))
            points = [points[i] for i in sorted(essential)]
        else:
            points = [points[round(i*(len(points)-1)/1599)] for i in range(1600)]
    return {"start": start.timestamp()*1000, "end": end.timestamp()*1000, "points": points, "sampled": sampled}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        # Never log ingress path or request data.
        pass
    def allowed(self):
        return self.client_address[0] == "172.30.32.2"
    def send(self,status,data,mime="application/json",cache="no-store"):
        if not isinstance(data,bytes):
            data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control",cache)
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","same-origin")
        # No tokens in browser; allow original inline SVG styles and local modules.
        self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://i.scdn.co https://image-cdn-ak.spotifycdn.com https://mosaic.scdn.co https://image-cdn-fa.spotifycdn.com; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError):
            pass
    def do_GET(self):
        if not self.allowed(): return self.send(403,{"error":"Alleen via Home Assistant Ingress"})
        url=urllib.parse.urlsplit(self.path); path=url.path.lstrip("/"); q=urllib.parse.parse_qs(url.query)
        try:
            if path=="api/states": return self.send(200,states())
            if path=="api/thermostat/history":
                return self.send(200,thermostat_history(q.get("entity",[""])[0],int(q.get("hours",["24"])[0])))
            if path=="api/history":
                return self.send(200,history(q.get("entity",[""])[0],int(q.get("hours",["24"])[0])))
            if path=="api/spotify/account": return self.send(200,SPOTIFY_ACCOUNT.status())
            if path=="api/spotify/browse":
                return self.send(200,spotify_browse(q.get("provider",["spotify"])[0],q.get("id",[""])[0],q.get("type",[""])[0]))
            if path=="api/forecast":
                return self.send(200,forecast(q.get("entity",[""])[0],q.get("type",["daily"])[0]))
            path=path or "index.html"
            if path not in STATIC and not (re.fullmatch(r"asset_[0-9a-f]{16}\.(?:png|webp|svg)",path) and (WEB/path).is_file()): return self.send(404,{"error":"Niet gevonden"})
            mime=mimetypes.guess_type(path)[0] or "application/octet-stream"
            return self.send(200,(WEB/path).read_bytes(),mime+"; charset=utf-8", "no-cache")
        except ValueError as exc:
            self.send(400,{"error":str(exc)})
        except Exception as exc:
            LOG.warning("HA-aanvraag mislukt: %s",type(exc).__name__)
            self.send(502,{"error":"Home Assistant tijdelijk niet bereikbaar"})
    def do_POST(self):
        if not self.allowed(): return self.send(403,{"error":"Alleen via Home Assistant Ingress"})
        if self.path not in ("/api/service","/api/spotify/connect","/api/spotify/finish","/api/spotify/disconnect","/api/spotify/resume") or self.headers.get("X-WP-Request")!="1" or not self.headers.get("Content-Type","").startswith("application/json"):
            return self.send(403,{"error":"Ongeldige aanvraag"})
        try:
            size=int(self.headers.get("Content-Length","0"))
            if not 0<size<=8192: raise ValueError("Ongeldige grootte")
            req=json.loads(self.rfile.read(size))
            if self.path=="/api/spotify/connect":
                return self.send(200,SPOTIFY_ACCOUNT.begin(req.get("client_id")))
            if self.path=="/api/spotify/finish":
                return self.send(200,SPOTIFY_ACCOUNT.finish(req.get("callback")))
            if self.path=="/api/spotify/disconnect":
                return self.send(200,SPOTIFY_ACCOUNT.disconnect())
            if self.path=="/api/spotify/resume":
                return self.send(200,SPOTIFY_ACCOUNT.resume_points(req.get("ids"),req.get("show"),req.get("force") is True))
            self.send(200,service(req.get("domain"),req.get("service"),req.get("entity"),req.get("data",{})))
        except SpotifyError as exc:
            self.send(400,{"error":str(exc)})
        except (ValueError,TypeError,AttributeError) as exc:
            self.send(400,{"error":str(exc) if self.path.startswith("/api/spotify/") else "Ongeldige bediening"})
        except Exception as exc:
            LOG.warning("HA-bediening mislukt: %s",type(exc).__name__)
            self.send(502,{"error":"Bediening niet bevestigd door Home Assistant"})

if __name__=="__main__":
    logging.basicConfig(level=logging.INFO,format="%(asctime)s %(levelname)s %(message)s")
    LOG.info("Warmtepompcentrale 1.1.3 - Ingress op 8099")
    STATISTICS.start()
    ThreadingHTTPServer(("0.0.0.0",8099),Handler).serve_forever()
