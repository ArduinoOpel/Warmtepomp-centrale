"""Spotify account resume points via read-only OAuth 2.0 PKCE.
All OAuth secrets and refresh tokens remain in the private add-on data directory.
"""
import base64
import hashlib
import json
import logging
import os
import pathlib
import re
import secrets
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

LOG=logging.getLogger("warmtepompcentrale.spotify")
REDIRECT="http://127.0.0.1:8888/callback"
SCOPE="user-read-playback-position"
CLIENT_ID=re.compile(r"^[A-Fa-f0-9]{32}$")
SPOTIFY_ID=re.compile(r"^[A-Za-z0-9]{10,64}$")
TOKEN_URL="https://accounts.spotify.com/api/token"
API="https://api.spotify.com/v1"

class SpotifyError(Exception):
    pass

class SpotifyAccount:
    def __init__(self,path):
        self.path=pathlib.Path(path)
        self.lock=threading.RLock()
        self.pending=None
        self.credentials={}
        self.cache={}
        self.retry_after=0
        try:
            self.credentials=json.loads(self.path.read_text())
            if not isinstance(self.credentials,dict):self.credentials={}
        except FileNotFoundError:pass
        except (OSError,ValueError):
            LOG.warning("Spotify-koppeling kon niet worden geladen.")
            self.credentials={}

    def _save(self):
        self.path.parent.mkdir(parents=True,exist_ok=True)
        fd,tmp=tempfile.mkstemp(prefix=".spotify-",dir=self.path.parent)
        try:
            with os.fdopen(fd,"w",encoding="utf-8") as file:
                json.dump(self.credentials,file,separators=(",",":"))
                file.flush();os.fsync(file.fileno())
            os.replace(tmp,self.path)
        finally:
            if os.path.exists(tmp):os.unlink(tmp)

    def status(self):
        with self.lock:
            return {"connected":bool(self.credentials.get("refresh_token")),
                    "client_id":self.credentials.get("client_id",""),
                    "redirect_uri":REDIRECT,
                    "retry_after":max(0,int(self.retry_after-time.time()))}

    def begin(self,client_id):
        if not isinstance(client_id,str) or not CLIENT_ID.fullmatch(client_id):
            raise ValueError("Vul de 32 tekens van je Spotify Client ID in.")
        verifier=secrets.token_urlsafe(64)
        digest=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        state=secrets.token_urlsafe(32)
        with self.lock:
            self.pending={"client_id":client_id,"verifier":verifier,"state":state,"expires":time.time()+900}
        url="https://accounts.spotify.com/authorize?"+urllib.parse.urlencode({
            "client_id":client_id,"response_type":"code","redirect_uri":REDIRECT,
            "code_challenge_method":"S256","code_challenge":digest,"state":state,"scope":SCOPE,"show_dialog":"true"})
        return {"authorization_url":url,"redirect_uri":REDIRECT}

    def _token_request(self,data):
        req=urllib.request.Request(TOKEN_URL,data=urllib.parse.urlencode(data).encode(),headers={"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"})
        try:
            with urllib.request.urlopen(req,timeout=12) as res:return json.load(res)
        except urllib.error.HTTPError as error:
            if error.code==400:raise SpotifyError("Spotify-aanmelding verlopen of geweigerd. Begin opnieuw.") from None
            if error.code==429:raise SpotifyError("Spotify beperkt de aanvragen tijdelijk. Probeer straks opnieuw.") from None
            raise SpotifyError("Spotify-aanmelding niet gelukt. Controleer Client ID en redirect-URI.") from None
        except (OSError,ValueError):
            raise SpotifyError("Spotify is tijdelijk niet bereikbaar.") from None

    def _install(self,client_id,result,existing_refresh=None):
        token=result.get("access_token")
        refresh=result.get("refresh_token") or existing_refresh
        scopes=result.get("scope")
        if not token or not refresh or (scopes is not None and SCOPE not in str(scopes).split()):
            raise SpotifyError("Spotify heeft geen toestemming voor luisterposities gegeven.")
        self.credentials={"client_id":client_id,"access_token":token,"refresh_token":refresh,
                          "expires":time.time()+max(30,int(result.get("expires_in",3600)))}
        self._save()

    def finish(self,callback):
        if not isinstance(callback,str) or len(callback)>8192:raise ValueError("Ongeldige terugkeer-URL")
        try:parsed=urllib.parse.urlsplit(callback.strip())
        except ValueError:raise ValueError("Plak de volledige URL uit de adresbalk.") from None
        if (parsed.scheme,parsed.netloc,parsed.path)!=("http","127.0.0.1:8888","/callback"):
            raise ValueError("Plak de volledige URL die begint met "+REDIRECT)
        params=urllib.parse.parse_qs(parsed.query)
        with self.lock:
            pending=self.pending
            if not pending or pending["expires"]<=time.time():raise SpotifyError("Aanmelding verlopen. Begin opnieuw.")
            state=params.get("state",[""])[0]
            if not secrets.compare_digest(pending["state"],state):raise ValueError("Deze terugkeer-URL hoort niet bij de huidige aanmelding.")
            if params.get("error"):
                self.pending=None
                raise SpotifyError("Je hebt Spotify geen toestemming gegeven.")
            code=params.get("code",[""])[0]
            if not code:raise ValueError("Er staat geen autorisatiecode in de URL.")
            self.pending=None
            result=self._token_request({"grant_type":"authorization_code","client_id":pending["client_id"],"code":code,
                                        "redirect_uri":REDIRECT,"code_verifier":pending["verifier"]})
            self._install(pending["client_id"],result)
            self.cache.clear()
            self.retry_after=0
            return self.status()

    def disconnect(self):
        with self.lock:
            self.credentials={};self.pending=None;self.cache.clear();self.retry_after=0
            self._save()
            return self.status()

    def _token(self,force=False):
        if not self.credentials.get("refresh_token"):raise SpotifyError("Koppel eerst je Spotify-account.")
        if not force and self.credentials.get("access_token") and self.credentials.get("expires",0)-time.time()>60:
            return self.credentials["access_token"]
        client_id=self.credentials["client_id"]
        old=self.credentials["refresh_token"]
        result=self._token_request({"grant_type":"refresh_token","refresh_token":old,"client_id":client_id})
        self._install(client_id,result,old)
        return self.credentials["access_token"]

    def _get(self,path):
        # Only internal catalogue URLs are passed here; never accept an arbitrary URL.
        if self.retry_after>time.time():raise SpotifyError("Spotify beperkt de aanvragen tijdelijk.")
        token=self._token()
        for attempt in range(2):
            req=urllib.request.Request(API+path,headers={"Authorization":"Bearer "+token,"Accept":"application/json"})
            try:
                with urllib.request.urlopen(req,timeout=10) as res:return json.load(res)
            except urllib.error.HTTPError as error:
                if error.code==401 and attempt==0:
                    token=self._token(force=True);continue
                if error.code==429:
                    try:delay=max(1,int(error.headers.get("Retry-After","30")))
                    except ValueError:delay=30
                    self.retry_after=time.time()+delay
                    raise SpotifyError("Spotify beperkt de aanvragen tijdelijk.") from None
                if error.code==403:raise SpotifyError("Spotify weigert toegang. Controleer Premium, app-toegang en toestemming.") from None
                if error.code==404:return None
                raise SpotifyError("Spotify-luisterstatus tijdelijk niet beschikbaar.") from None
            except (OSError,ValueError):
                raise SpotifyError("Spotify-luisterstatus tijdelijk niet beschikbaar.") from None
        raise SpotifyError("Spotify-aanmelding verlopen.")

    def _remember(self,item):
        if not isinstance(item,dict):return
        uri=item.get("id")
        if not isinstance(uri,str) or not SPOTIFY_ID.fullmatch(uri):return
        resume=item.get("resume_point")
        row={"known":False}
        if isinstance(resume,dict):
            fully=resume.get("fully_played")
            pos=resume.get("resume_position_ms")
            duration=item.get("duration_ms")
            if fully is True or (fully is False and type(pos) is int and pos>=0):
                row={"known":True,"fully_played":fully,"position_ms":pos if type(pos) is int and pos>=0 else 0,
                     "duration_ms":duration if type(duration) is int and duration>0 else None}
        self.cache[uri]=(time.time(),row)

    def resume_points(self,ids,show=None,force=False):
        """One account, no local listened marks. Cache only actual Spotify responses."""
        if not isinstance(ids,list) or len(ids)>100 or any(not isinstance(i,str) or not SPOTIFY_ID.fullmatch(i) for i in ids):
            raise ValueError("Ongeldige episode-ID's")
        if show is not None and (not isinstance(show,str) or not SPOTIFY_ID.fullmatch(show)):
            raise ValueError("Ongeldige podcast-ID")
        with self.lock:
            if not self.credentials.get("refresh_token"):
                return {"connected":False,"items":{},"error":"Koppel je Spotify-account om de luisterstatus te zien."}
            ids=list(dict.fromkeys(ids))
            if force is True and self.retry_after<=time.time():
                for eid in ids:self.cache.pop(eid,None)
            # Prune expired cache; no locally inferred listening data persists.
            now=time.time()
            self.cache={key:value for key,value in self.cache.items() if now-value[0]<600}
            needed=lambda:[i for i in ids if i not in self.cache or time.time()-self.cache[i][0]>45]
            error=None
            try:
                # A show page carries all resume points in one request. Reuse up to
                # three pages; typically HA shows only its newest 50 episodes.
                if show and needed():
                    for offset in (0,50,100):
                        if not needed():break
                        result=self._get(f"/shows/{show}/episodes?limit=50&offset={offset}")
                        if not isinstance(result,dict):break
                        for item in result.get("items") or []:self._remember(item)
                        if not result.get("next"):break
                # Older development-mode apps cannot use the removed multi-episode
                # endpoint. Fetch a bounded set individually, honoring Retry-After.
                for eid in needed()[:15]:
                    item=self._get("/episodes/"+eid)
                    if item is None:self.cache[eid]=(time.time(),{"known":False})
                    else:self._remember(item)
            except SpotifyError as exc:
                error=str(exc)
            result={}
            for eid in ids:
                value=self.cache.get(eid)
                if value and time.time()-value[0]<=45:result[eid]=value[1]
            return {"connected":True,"items":result,"error":error,"remaining":len(needed()),
                    "retry_after":max(0,int(self.retry_after-time.time()))}
