"""The sharper forecast for the UK and Ireland: HARMONIE, on a 2 km grid, for about the next two days.

Danish Meteorological Institute open data, CC BY 4.0. Used by update_snow.py, which goes on without it if anything
here fails. Two products are read, only the rows over the islands and only the fields needed (about 700 MB):

  the ensemble's percentiles  rain, snow and temperature for each six hours: the least, the middle, the most...
  the single best forecast    snow and temperature every three hours, for "snowing now" and the temperatures

The percentiles say how likely each amount is in each six hours, but not how one six hours goes with the next. That
comes from the ECMWF members: in each six hours the member with the most rain takes HARMONIE's largest amount, the
next takes the next, and so on (a Schaake shuffle). Everything after that is worked out as for the rest of the world.
"""
import gzip, http.client, struct, threading, time
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import getproxies

import numpy as np
from rasterio.warp import transform

BASE = "https://dmi-opendata.s3.eu-north-1.amazonaws.com/forecastdata"
COUNTRIES = Path(__file__).resolve().parent.parent / "data/countries.bin"
LEVELS = (0, 10, 25, 50, 75, 90, 100)
RAIN, SNOW, WARMTH, HEIGHT = (1, 52), (1, 128), (0, 0), (3, 4)          # GRIB category and number
NX, NY, STEP = 1906, 1606, 2000
CRS = "+proj=lcc +lat_1=55.5 +lat_2=55.5 +lat_0=55.5 +lon_0=-8 +R=6371229 +units=m"
LAPSE = 6.5e-3


def islands(lat, lon):
    """The UK, Ireland and the small islands between, clear of France."""
    return (lat > 49.7) & (lat < 61.1) & (lon > -11) & (lon < 1.95) & ~((lat < 51.1) & (lon > 1.4)) & ~((lat < 50) & (lon > -5))


class Missing(Exception):
    pass


own = threading.local()


def ask(url, first=None, last=None, method="GET"):
    """Part of a file, or its size. Each thread keeps its connection open: there are many small reads."""
    where = urlsplit(url)
    for attempt in range(4):
        try:
            if getattr(own, "link", None) is None:
                proxy = urlsplit(getproxies().get("https", ""))
                own.link = http.client.HTTPSConnection(proxy.hostname or where.hostname, proxy.port or 443, timeout=40)
                if proxy.hostname:
                    own.link.set_tunnel(where.hostname, 443)
            own.link.request(method, where.path, headers={} if first is None else {"Range": f"bytes={first}-{last}"})
            r = own.link.getresponse()
            body = r.read()
            if r.status in (403, 404):
                raise Missing(url)
            if r.status == (200 if first is None else 206) and (first is None or len(body) == last - first + 1):
                return body if method == "GET" else int(r.headers["Content-Length"])
        except (OSError, http.client.HTTPException):
            pass
        if getattr(own, "link", None) is not None:
            own.link.close()
        own.link = None
        time.sleep(1 + 2 * attempt)
    raise OSError(f"no answer: {url}")


def messages(url, until=()):
    """What is in a GRIB2 file, from the first bytes of each message, as far as the last of the fields in `until`."""
    size, at, out = ask(url, method="HEAD"), 0, []
    while at < size:
        h = ask(url, at, min(size, at + 1500) - 1)
        if h[:4] != b"GRIB":
            raise ValueError("not a GRIB message")
        m, p = {"at": at}, 16
        at += struct.unpack(">Q", h[8:16])[0]
        while p + 5 < len(h):
            n, kind = struct.unpack(">IB", h[p:p + 5])
            s = h[p:p + n]
            if kind == 3:
                m["grid"] = struct.unpack(">II", s[30:38])
            elif kind == 4:
                form, = struct.unpack(">H", s[7:9])
                m.update(what=(s[9], s[10]), start=struct.unpack(">I", s[18:22])[0], surface=s[22], level=struct.unpack(">I", s[24:28])[0],
                         percent=s[34] if form in (6, 10) else None)
            elif kind == 5:
                form, ref, e, d, bits = struct.unpack(">HfHHB", s[9:20])
                signed = lambda v: -(v & 0x7FFF) if v & 0x8000 else v
                m.update(form=form, ref=ref, scale=2.0 ** signed(e), ten=10.0 ** signed(d), bits=bits)
            elif kind == 6:
                m["whole"] = s[5] == 255
                m["data"] = m["at"] + p + n + 5
                break
            p += n
        out.append(m)
        if until and set(until) <= {m["what"] for m in out}:
            break
    return out


class Harmonie:
    """points: lat, lon and height (m) of everywhere wanted, and for each whether it stands for a whole quarter-degree square."""
    def __init__(self, pool, lat, lon, height, square):
        self.pool, self.lat, self.lon, self.height, self.square = pool, lat, lon, height, square
        x0, y0 = (v[0] for v in transform("EPSG:4326", CRS, [334.578 - 360], [39.671]))
        x, y = (np.array(v) for v in transform("EPSG:4326", CRS, lon, lat))
        self.col, self.row = np.rint((x - x0) / STEP).astype(int), np.rint((y - y0) / STEP).astype(int)
        self.top, self.end = self.row.min() - 12, self.row.max() + 13
        # which 2 km points are on land in each square
        c, r = np.meshgrid(np.arange(NX), np.arange(self.top, self.end))
        plon, plat = (np.array(v).reshape(c.shape) for v in transform(CRS, "EPSG:4326", (x0 + c * STEP).ravel(), (y0 + r * STEP).ravel()))
        raw = gzip.decompress(COUNTRIES.read_bytes())
        lands = np.frombuffer(raw, "u1", offset=raw.index(10) + 1).reshape(1500, 3600)
        land = lands[np.clip(((90 - plat) * 10).astype(int), 0, 1499), ((plon + 180) * 10).astype(int) % 3600] > 0
        self.pixels = [None] * len(lat)
        for k in np.flatnonzero(square):
            inside = (abs(plat - lat[k]) <= .125) & (abs(plon - lon[k]) <= .125)
            on = inside & land
            self.pixels[k] = np.flatnonzero((on if on.any() else inside).ravel())
        self.ground = None

    def read(self, url, m):
        if m.get("form") != 0 or m.get("grid") != (NX, NY) or not m.get("whole") or m["bits"] not in (0, 8, 16, 24, 32):
            raise ValueError("HARMONIE files are laid out differently now")
        wide, rows = m["bits"] // 8, self.end - self.top
        if not wide:
            return np.full((rows, NX), m["ref"] / m["ten"], "f4")
        a = m["data"] + self.top * NX * wide
        raw = np.frombuffer(ask(url, a, a + rows * NX * wide - 1), "u1").reshape(rows * NX, wide)
        whole = np.zeros(rows * NX, "f8")
        for k in range(wide):
            whole = whole * 256 + raw[:, k]
        return ((m["ref"] + whole * m["scale"]) / m["ten"]).reshape(rows, NX).astype("f4")

    def sample(self, field):
        """A square's average over its land; the nearest point for a mountain."""
        flat = field.ravel()
        out = field[self.row - self.top, self.col]
        for k in np.flatnonzero(self.square):
            out[k] = flat[self.pixels[k]].mean()
        return out

    def warmth(self, field):
        """Kelvin on the 2 km ground, to C at the height of each point."""
        return self.sample(field) - 273.15 - LAPSE * (self.height - self.ground)

    def file(self, kind, run, when):
        return f"{BASE}/HARMONIE_DINI_{kind}/HARMONIE_DINI_{kind}_{run:%Y-%m-%dT%H0000Z}_{when:%Y-%m-%dT%H0000Z}.grib"

    def there(self, kind, run, when):
        try:
            return ask(self.file(kind, run, when), method="HEAD") > 0
        except Missing:
            return False

    def single(self, now, times):
        """{time: (rain and snow so far in mm, snow so far, C)} from the newest finished single forecast, and the time it started."""
        runs = [now.replace(minute=0, second=0, microsecond=0, hour=now.hour // 3 * 3) - timedelta(hours=3 * k) for k in range(1, 6)]
        run = next(r for r in runs if self.there("SF", r, r + timedelta(hours=60)))
        times = [t for t in times if run <= t <= run + timedelta(hours=60)]

        def one(t):
            url = self.file("SF", run, t)
            found = messages(url, (WARMTH, RAIN, SNOW, HEIGHT))
            pick = lambda what, level=0: next(m for m in found if m["what"] == what and m["level"] in (level, 2 ** 32 - 1))
            if self.ground is None and t == times[0]:
                self.ground = self.sample(self.read(url, pick(HEIGHT))) / 9.80665
            snow = self.sample(self.read(url, pick(SNOW))) if t > run else np.zeros(len(self.lat), "f4")
            rain = self.sample(self.read(url, pick(RAIN))) if t > run else snow
            return rain, snow, self.sample(self.read(url, next(m for m in found if m["what"] == WARMTH and m["surface"] == 103 and m["level"] == 2 and m["start"] == (t - run) // timedelta(hours=1))))
        first = one(times[0])                               # the ground's height comes from this one
        got = dict(zip(times, [first, *self.pool.map(one, times[1:])]))
        return {t: (r, s, k - 273.15 - LAPSE * (self.height - self.ground)) for t, (r, s, k) in got.items()}, run

    def likely(self, now, ends):
        """{end of six hours: (rain, snow, C at the end), each by level and point} for as far as the ensemble goes, and its newest run."""
        hour = now.replace(minute=0, second=0, microsecond=0)
        # a run's files arrive over an hour or so: take the newest that is all there
        newest = next(r for r in (hour - timedelta(hours=k) for k in range(2, 14)) if self.there("EPS_PERCENTILES", r, r + timedelta(hours=54)))
        jobs = []
        for e in ends:
            run = min(newest, e - timedelta(hours=6))
            if e <= newest + timedelta(hours=54):
                jobs.append((run, e))
        listed = list(self.pool.map(lambda j: messages(self.file("EPS_PERCENTILES", *j)), jobs))
        parts = []
        for (run, e), found in zip(jobs, listed):
            lead = (e - run) // timedelta(hours=1)
            for what, start in ((RAIN, lead - 6), (SNOW, lead - 6), (WARMTH, lead)):
                for p in LEVELS:
                    m = next(m for m in found if m["what"] == what and m["percent"] == p and m["start"] == start and (what != WARMTH or m["level"] == 2))
                    parts.append((e, self.file("EPS_PERCENTILES", run, e), m, what))
        fields = list(self.pool.map(lambda j: self.warmth(self.read(j[1], j[2])) if j[3] == WARMTH else np.maximum(self.sample(self.read(j[1], j[2])), 0), parts))
        out, n = {}, len(LEVELS)
        for k, (_, e) in enumerate(jobs):
            rain, snow, warm = (np.sort(np.stack(fields[(3 * k + j) * n:(3 * k + j + 1) * n]), axis=0) for j in range(3))
            if not (np.isfinite(rain).all() and np.isfinite(snow).all() and rain.max() < 400 and -45 < warm.min() and warm.max() < 45):
                raise ValueError("HARMONIE amounts look wrong")
            out[e] = rain, snow, warm
        return out, newest


def shuffle(levels, members):
    """HARMONIE's amounts (level, point) shared out in the order of the ECMWF members' (member, point)."""
    many = len(members)
    place = (np.argsort(np.argsort(members, axis=0, kind="stable"), axis=0) + .5) / many * 100
    at = np.array(LEVELS, "f4")
    k = np.clip(np.searchsorted(at, place, side="right") - 1, 0, len(at) - 2)
    part, cols = (place - at[k]) / (at[k + 1] - at[k]), np.arange(levels.shape[1])
    return (levels[k, cols] * (1 - part) + levels[k + 1, cols] * part).astype(members.dtype)
