#!/usr/bin/env python3
"""Build the daily snow files in data/ from ECMWF open data and the US satellite snow analysis (IMS).

    pip install -r tools/requirements.txt
    python tools/update_snow.py

Reads only the fields it needs, by byte range: about 1.5 GB, a few minutes. Files are written only
once everything has been read, so a failed run leaves the old data alone.

Forecast squares are 25 km averages, so mountains are worked out separately. For the highest point in
each square (data/peaks.bin) the air is cooled by 6.5 C per 1,000 m of extra height, and the rain and
snow in each six hours are split again at that temperature. Snow depth on the tops is a running total of
the season's falls and melt, kept in tools/season.npz so that each run only adds the new days.

For the UK and Ireland the first two days or so come from HARMONIE, on a 2 km grid: see harmonie.py.
"""
import gzip, http.client, json, os, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import eccodes
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.warp import reproject

import harmonie

HOSTS = ["https://storage.googleapis.com/ecmwf-open-data",
         "https://data.ecmwf.int/forecasts",
         "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com"]
OUT = Path(__file__).resolve().parent.parent / "data"
DAYS = 7
SOON = range(3, 49, 3)             # three-hour steps used for "snowing now"
NY, NX, ROWS = 721, 1440, 601      # 0.25 degree world, kept from 90N to 60S
SEASON = Path(__file__).resolve().parent / "season.npz"
HISTORY = 3                        # days of recent weather used to judge the snow surface
PARTS = np.array([0, .5, 1], "f4")  # foot of the mountain, halfway, top
SPIN_UP = 240                      # days to look back when there is no season file
LAPSE = 6.5e-3                     # C per metre
MELT = 4.0                         # mm of water per C above freezing per day
SNOW_RATIO = 10                    # 1 mm of melted water = 1 cm of fresh snow


def fetch(path, start=None, length=None):
    err = None
    for attempt in range(9):
        host = HOSTS[attempt % len(HOSTS)]
        req = urllib.request.Request(f"{host}/{path}")
        if start is not None:
            req.add_header("Range", f"bytes={start}-{start + length - 1}")
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                body = r.read()
            if length is None or len(body) == length:
                return body
            err = f"{len(body)} bytes, wanted {length}"
        except (OSError, http.client.HTTPException) as e:
            err = e
        time.sleep(attempt ** 1.5 * 0.5)
    raise RuntimeError(f"{path}: {err}")


def exists(paths, hosts):
    """True if one of the hosts has every path."""
    def has(url):
        for _ in range(2):
            try:
                urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=15)
                return True
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return False
            except OSError:
                pass
        return False
    with ThreadPoolExecutor(8) as pool:
        return any(all(pool.map(has, [f"{h}/{p}" for p in paths])) for h in hosts)


def base(run, step, stream, kind):
    return f"{run:%Y%m%d}/{run:%H}z/ifs/0p25/{stream}/{run:%Y%m%d%H}0000-{step}h-{stream}-{kind}"


def index(b, params):
    rows = [json.loads(l) for l in fetch(b + ".index").decode().splitlines() if l.strip()]
    return [r for r in rows if r["param"] in params and r["levtype"] == "sfc"]


def field(b, row):
    h = eccodes.codes_new_from_message(fetch(b + ".grib2", row["_offset"], row["_length"]))
    try:
        assert (eccodes.codes_get(h, "Ni"), eccodes.codes_get(h, "Nj")) == (NX, NY)
        assert eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees") == 90
        west = eccodes.codes_get(h, "longitudeOfFirstGridPointInDegrees")
        a = eccodes.codes_get_values(h).reshape(NY, NX).astype("f4")
    finally:
        eccodes.codes_release(h)
    # column 0 is always 180W, whatever the file's own origin
    return np.roll(a, int(round((west + 180) * 4)) % NX, axis=1)[:ROWS]


def newest_ground():
    """Time of the latest midnight or midday analysis that is online."""
    now = datetime.now(timezone.utc)
    half = now.replace(minute=0, second=0, microsecond=0, hour=now.hour // 12 * 12)
    for hosts in (HOSTS[:1], HOSTS[1:]):         # the first mirror copes best with many requests
        for g in (half - timedelta(hours=12 * k) for k in range(4)):
            if exists([base(g, h, "oper", "fc") + x for h in (0, *SOON) for x in (".index", ".grib2")], hosts):
                return g
    sys.exit("No recent snow depth analysis.")


def ground_fields(params, when=None):
    b = base(when or newest_ground(), 0, "oper", "fc")
    return {r["param"]: field(b, r) for r in index(b, params)}


def snow_share(t):
    """How much of the precipitation falls as snow at t degrees C: all at 0.3, none at 2.3."""
    return np.clip((2.3 - t) / 2, 0, 1)


def read_peaks():
    rows = [l.split("\t") for l in gzip.decompress((OUT / "peaks.bin").read_bytes()).decode().splitlines()]
    cell, high, ground = (np.array([float(r[k]) for r in rows]) for k in (0, 3, 4))
    return cell.astype(int), (high - ground).astype("f4"), ground, *(np.array([float(r[k]) for r in rows]) for k in (1, 2))


def pack(water, fall, temp, share=None):
    """One six-hour step of snowfall, rain and melt. `fall` in mm of water, `temp` in C. Returns water, snowfall."""
    share = snow_share(temp) if share is None else share
    warm = np.maximum(temp, 0)
    new = fall * share
    # rain melts snow too: each mm brings its own heat
    return np.maximum(water + new - MELT * warm / 4 - (fall - new) * warm / 80, 0), new


class Points:
    """Everywhere snow is tracked: three heights on each mountain, then the ground of every land square."""
    def __init__(self, cell, rise, land):
        self.peaks, self.cell = len(cell), cell
        self.ground = np.flatnonzero(land)
        self.where = np.concatenate([np.tile(cell, 3), self.ground])
        self.drop = np.concatenate([(LAPSE * rise[None] * PARTS[:, None]).ravel(), np.zeros(len(self.ground))]).astype("f4")
        self.high = slice(0, 3 * self.peaks)                          # the mountain part of a list of points
        self.low = slice(3 * self.peaks, None)

    def read(self, grid):
        return grid.ravel()[self.where]


class Sharp:
    """HARMONIE for the UK and Ireland, at the places in `at`: `who` is their numbers there, and `low` marks the ordinary ground."""
    def __init__(self, pool, at, now, run, soon, height, ground, lat, lon):
        y, x = np.divmod(at.ground, NX)
        lat, lon = np.concatenate([np.tile(lat, 3), 90 - y / 4]), np.concatenate([np.tile(lon, 3), x / 4 - 180])
        level = np.concatenate([(ground + at.drop[at.high].reshape(3, -1) / LAPSE).ravel(), height.ravel()[at.ground]])
        self.who = np.flatnonzero(harmonie.islands(lat, lon))
        self.low = self.who >= 3 * at.peaks
        self.cells = at.where[self.who[self.low]]                    # the squares, and where each summit is in the list
        self.top = np.flatnonzero((self.who >= 2 * at.peaks) & ~self.low)
        self.summits = self.who[self.top] - 2 * at.peaks
        h = harmonie.Harmonie(pool, lat[self.who], lon[self.who], level[self.who], self.low)
        hours = [now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=k) for k in range(-18, 61)]
        self.single, self.run = h.single(now, sorted({*soon, *hours, *(run + timedelta(hours=k) for k in range(0, DAYS * 24 + 1, 6))}))
        self.likely, self.newest = h.likely(now, [run + timedelta(hours=k) for k in range(6, DAYS * 24 + 1, 6)])
        self.last = max(self.likely)


def season(pool, at, until, lying):
    """Replay the season's weather to midnight UTC on `until`. The ground's own snow is then set to `lying`,
    the measured amount: only the mountains need a running total.

    Returns the water lying (mm) and, for each of the last HISTORY days, (snowfall mm, warmest C, mean C).
    The saved file stops HISTORY days early so that those days are always replayed."""
    keep = until - timedelta(HISTORY)
    day, water = until - timedelta(SPIN_UP), None
    if SEASON.exists():
        z = np.load(SEASON)
        saved = datetime.fromisoformat(str(z["day"]))
        if z["water"].shape == (3, at.peaks) and day <= saved <= keep:
            day, water = saved, np.concatenate([z["water"].astype("f4").ravel(), np.zeros(len(at.ground), "f4")])
    if water is None:
        water = np.zeros(len(at.where), "f4")
    print(f"season: replaying {(until - day).days} days", flush=True)

    def one(d):
        rain, temp = [], []
        for step in (6, 12, 18, 24):
            b = base(d, step, "oper", "fc")
            got = {r["param"]: at.read(field(b, r)) for r in index(b, {"tp", "2t"})}
            rain.append(got["tp"] * 1000); temp.append(got["2t"] - 273.15 - at.drop)
        return np.maximum(np.diff(np.stack(rain), axis=0, prepend=0), 0), temp

    days, recent, stored = [day + timedelta(k) for k in range((until - day).days)], [], None
    for d, (fall, temp) in zip(days, pool.map(one, days)):
        if d == keep:
            stored = water[at.high].reshape(3, -1).copy()
        snowed = np.zeros_like(water)
        for f, t in zip(fall, temp):
            water, new = pack(water, f, t)
            snowed += new
        recent = (recent + [(snowed, np.max(temp, axis=0), np.mean(temp, axis=0))])[-HISTORY:]
    water[at.low] = lying
    return water, recent, (keep, stored)


def falling(pool, when, cell, rise, land, sharp=None):
    """Snowfall in each three hours after `when`, on the ground and on the tops, in fiftieths of a cm."""
    def one(step):
        b = base(when, step, "oper", "fc")
        got = {r["param"]: field(b, r) for r in index(b, {"sf", "tp", "2t"})}
        zero = np.zeros((ROWS, NX), "f4")
        return got.get("sf", zero), got.get("tp", zero).ravel()[cell], got["2t"].ravel()[cell] - 273.15 - LAPSE * rise

    out, steps = [], list(pool.map(one, (0, *SOON)))
    small = lambda cm: np.clip(np.rint(cm * 50), 0, 255)
    times = [when + timedelta(hours=h) for h in (0, *SOON)]
    for (sf0, tp0, t0), (sf1, tp1, t1), a, b in zip(steps, steps[1:], times, times[1:]):
        ground = np.maximum(sf1 - sf0, 0) * 1000 * SNOW_RATIO / 10
        top = np.maximum(tp1 - tp0, 0) * 1000 * snow_share((t0 + t1) / 2) * SNOW_RATIO / 10
        if sharp and a in sharp.single and b in sharp.single:
            (r0, s0, c0), (r1, s1, c1) = sharp.single[a], sharp.single[b]
            snow, rain = np.maximum(s1 - s0, 0), np.maximum(r1 - r0, 0)
            ground.ravel()[sharp.cells] = snow[sharp.low] * SNOW_RATIO / 10
            top[sharp.summits] = np.maximum(snow, rain * snow_share((c0 + c1) / 2))[sharp.top] * SNOW_RATIO / 10
        out += [spread(small(ground), land).ravel(), small(np.maximum(top, ground.ravel()[cell])).astype("u1")]
    return np.concatenate(out)


def temperatures(pool, when, run, land, sharp=None):
    """Air temperature 2 m above each square's average ground, one file each: at the end of each three hours after
    `when` (now0, now1...), then the coldest and the mildest of each day (day0, day1...).
    Whole degrees C + 100, each value less the one to its west."""
    def read(at, step):
        grid = next(field(b, r) for b in [base(at, step, "oper", "fc")] for r in index(b, {"2t"})) - 273.15
        if sharp and at + timedelta(hours=step) in sharp.single:
            grid = grid.copy()
            grid.ravel()[sharp.cells] = sharp.single[at + timedelta(hours=step)][2][sharp.low]
        return grid
    soon = list(pool.map(lambda h: read(when, h), SOON))
    week = np.stack(list(pool.map(lambda h: read(run, h), range(0, DAYS * 24 + 1, 6))))
    days = [week[d * 4:d * 4 + 5] for d in range(DAYS)]
    near = land.copy()                                   # the sea is left out, apart from the coast
    for _ in range(2):
        near = near | np.roll(near, 1, 1) | np.roll(near, -1, 1)
        near[1:] |= near[:-1].copy(); near[:-1] |= near[1:].copy()

    def pack8(*grids):
        b = np.where(near, np.clip(np.rint(np.stack(grids)) + 100, 1, 255), 0).astype("u1")
        return gzip.compress(np.diff(b, axis=2, prepend=np.zeros((*b.shape[:2], 1), "u1")).astype("u1").tobytes(), 9, mtime=0)
    return {**{f"air/now{k}.bin": pack8(t) for k, t in enumerate(soon)}, **{f"air/day{k}.bin": pack8(d.min(0), d.max(0)) for k, d in enumerate(days)}}


def by_hour(pool, run, cell, rise, sharp):
    """Rain and snow through each day for the UK and Ireland, from single forecasts: by the hour while HARMONIE covers the whole day,
    then ECMWF's steps of three hours, and of six on the last day. Returns what goes in meta.json, and the file: the squares' numbers,
    the summits' numbers (4 bytes each), then rain (mm) and snow (cm) for each step and place, as 20 times the square root."""
    where, drop = np.concatenate([sharp.cells, cell[sharp.summits]]), LAPSE * np.concatenate([np.zeros(len(sharp.cells)), rise[sharp.summits]])
    hill = np.arange(len(where)) >= len(sharp.cells)
    rows = np.concatenate([np.flatnonzero(sharp.low), sharp.top])

    def split(wet, snow, warm):
        """On a mountain the snow goes by the temperature up there."""
        wet, snow = np.maximum(wet, 0), np.maximum(snow, 0)
        snow = np.where(hill, np.maximum(snow, wet * snow_share(warm)), np.minimum(snow, wet))
        return np.maximum(wet - snow, 0), snow * SNOW_RATIO / 10

    def one(step):
        b = base(run, step, "oper", "fc")
        got = {r["param"]: field(b, r).ravel()[where] for r in index(b, {"sf", "tp", "2t"})}
        none = np.zeros(len(where), "f4")
        return got.get("tp", none) * 1000, got.get("sf", none) * 1000, got["2t"] - 273.15 - drop
    steps = [*range(0, 145, 3), *range(150, DAYS * 24 + 1, 6)]
    wide = dict(zip(steps, pool.map(one, steps)))
    fine = {(t - run) // timedelta(hours=1): [x[rows] for x in v] for t, v in sharp.single.items()}
    begin = (sharp.run - run) // timedelta(hours=1)

    def step(a, b):
        """Rain and snow between two hours of the forecast."""
        if all(h in fine for h in range(a, b + 1)):
            parts = [split(*(fine[h + 1][k] - fine[h][k] for k in (0, 1)), (fine[h][2] + fine[h + 1][2]) / 2) for h in range(a, b)]
            return sum(p[0] for p in parts), sum(p[1] for p in parts)
        return split(*(wide[b][k] - wide[a][k] for k in (0, 1)), (wide[a][2] + wide[b][2]) / 2)

    days, out = [], []
    for d in range(DAYS):
        first, last = max(d * 24, begin), d * 24 + 24
        size = 1 if first < last and all(h in fine for h in range(first, last + 1)) else 3 if last <= 144 else 6
        first = first if size == 1 else d * 24
        out += [step(a, a + size) for a in range(first, last, size)]
        days.append([first - d * 24, size, (last - first) // size])
    small = lambda k: np.clip(np.rint(20 * np.sqrt(np.stack([o[k] for o in out]))), 0, 255).astype("u1").tobytes()
    return ({"squares": len(sharp.cells), "summits": len(sharp.summits), "days": days},
            sharp.cells.astype("<u4").tobytes() + sharp.summits.astype("<u4").tobytes() + small(0) + small(1))


def judge(water, recent):
    """Depth and new snow (cm), then warmest in 2 days, warmest in 3 days and the last day's mean (C)."""
    new = np.minimum(sum(r[0] for r in recent), water)
    # settled snow is about 30% water; snow from the last three days about 14%
    depth, new = (water - new) / 3 + new * .7, new * .7
    warm2, warm3, mean = np.maximum(recent[-1][1], recent[-2][1]), np.max([r[1] for r in recent], axis=0), recent[-1][2]
    return depth, new, warm2, warm3, mean


def rate(depth, new, warm2, warm3, mean):
    """One byte: rating (0 to 5) x 16 + kind of snow, numbered as KINDS in app.js."""
    score = np.select([depth >= 60, depth >= 30, depth >= 10], [2, 1.5, 1], .5)            # cover, up to 2
    score = score + np.select([new >= 20, new >= 10, new >= 5], [1.5, 1, .5], 0)            # new snow, up to 1.5
    score = score + np.select([warm2 <= -3, warm2 <= 0, warm2 <= 2], [1.5, 1, .5], 0)       # cold, up to 1.5
    score = np.where(depth < 1, 0, np.clip(np.floor(score + .5), 1, 5))
    score = np.where(depth < 10, np.minimum(score, 2), score)                               # thin cover is never good
    kind = np.select([depth < 1, mean > .5, (new >= 10) & (warm2 <= -2), (new >= 5) & (warm2 <= 1),
                      (warm3 > 1) & (mean < -1), warm3 <= 0], [0, 1, 2, 3, 4, 5], 6)
    score = np.where(kind == 1, np.minimum(score, 2), np.where(kind == 4, np.minimum(score, 3), score))  # wet; icy
    return (score * 16 + kind).astype("u1")


def satellite(now):
    """Snow cover seen from space, northern half of the world, 0.05 degrees. True = snow."""
    for back in range(6):
        d = now - timedelta(back)
        url = f"https://noaadata.apps.nsidc.org/NOAA/G02156/1km/{d:%Y}/ims{d:%Y%j}_00UTC_1km_v1.3.asc.gz"
        raw = None
        for attempt in range(5):                 # only a map that isn't there is worth giving up on
            try:
                raw = urllib.request.urlopen(url, timeout=60).read()
                break
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    break
            except (OSError, http.client.HTTPException):
                pass
            time.sleep(2 + 3 * attempt)
        if raw is None:
            continue
        rows = [l for l in gzip.decompress(raw).split(b"\n") if len(l) >= 24576 and l[:1].isdigit()]
        a = np.stack([np.frombuffer(l[:24576], "u1") for l in rows])[::-1] - 48
        assert a.shape == (24576, 24576), a.shape
        crs = "+proj=stere +lat_0=90 +lat_ts=60 +lon_0=-80 +a=6378137 +rf=291.505347349177 +units=m"
        out = []
        for want in ((4,), (2, 4)):
            dst = np.zeros((1800, 7200), "f4")
            reproject(np.isin(a, want).astype("f4"), dst, src_crs=crs, dst_crs="EPSG:4326",
                      src_transform=from_origin(-12288000, 12288000, 1000, 1000),
                      dst_transform=from_origin(-180, 90, .05, .05), resampling=Resampling.average, num_threads=4)
            out.append(dst)
        return (out[0] >= .25 * out[1]) & (out[0] > .02), d.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(1)  # drawn the evening before
    sys.exit("No recent satellite snow cover.")


def main_hours(parts):
    """When in the day most of the snow falls, one byte per point: 0 for no snow, otherwise 1 + 4 * first quarter + quarters - 1.
    `parts` is mm of water by forecast, quarter of the day and point. Forecasts with 1 cm or more count equally, so
    that a few very snowy ones don't decide it; where none has that much, any with a dusting do. The answer is the shortest run of quarters with 70% of the snow."""
    total = parts.sum(1)
    counts = total >= 1
    counts |= ~counts.any(0) & (total >= .05)
    share = np.zeros(parts.shape[1:], "f4")
    for m in range(len(parts)):
        share += np.where(counts[m], parts[m] / np.maximum(total[m], 1e-6), 0)
    share /= np.maximum(counts.sum(0), 1)
    best = np.zeros(share.shape[1], "u1")
    for many in (1, 2, 3, 4):
        runs = np.stack([share[q:q + many].sum(0) for q in range(5 - many)])
        first = runs.argmax(0)
        fits = (best == 0) & (runs.max(0) >= .7 - 1e-4)
        best[fits] = (1 + 4 * first + many - 1)[fits]
    return best


def tops_forecast(pool, run, at, members, daily, water, recent, depth, sharp=None):
    """New snow (cm) per day, member and height (halfway, top), the rating byte per day and point,
    when the snow falls per day and point (see main_hours), and the depth (cm) lying at the end of each day,
    in the middle run: first starting from `depth`, the snow lying now, then as if the ground were bare now.
    `daily` is each member's new snow on the ground of each summit's square. With `sharp`, HARMONIE's amounts replace the
    members' own for as long as they last, and the new snow (cm) on its ground squares is returned too, by day and member."""
    def one(job):
        step, n = job
        b = base(run, step, "enfo", "ef")
        return {p: at.read(field(b, r)) for p, r in lists[step][n].items()}

    steps = list(range(0, DAYS * 24 + 1, 6))
    lists = {}
    for step, rows in zip(steps, pool.map(lambda s: index(base(run, s, "enfo", "ef"), {"tp", "2t"}), steps)):
        lists[step] = {}
        for r in rows:
            if r["type"] == "pf":
                lists[step].setdefault(r["number"], {})[r["param"]] = r
    many = len(members)
    out = np.zeros((DAYS, many, 2, at.peaks), "f4")
    water = np.repeat(water[None], many, axis=0)                     # every run carries its own snow forward
    recent = [tuple(np.broadcast_to(x, water.shape) for x in r) for r in recent]
    # the same again from bare ground. What the first has beyond this is what is left of today's snow
    fresh, fell_since = np.zeros_like(water), []
    thick = np.where(water[0] > 0, depth / np.maximum(water[0], 1e-6), 0)     # cm per mm of water in today's snow
    middle = lambda x: np.partition(x, many // 2, axis=0)[many // 2]
    lying = []
    ratings, hours, islands, old = [], [], [], None
    for step in steps:
        new = list(pool.map(one, [(step, n) for n in members]))
        better = sharp.likely.get(run + timedelta(hours=step)) if sharp else None
        if better:
            rain, snow, mildness = better
            mildness = harmonie.shuffle(mildness, np.stack([x["2t"][sharp.who] for x in new]))
            for m in range(many):
                new[m]["2t"][sharp.who] = mildness[m] + 273.15 + at.drop[sharp.who]
        if old:
            if step % 24 == 6:
                snowed, warm, mean = np.zeros_like(water), np.full_like(water, -99), np.zeros_like(water)
                parts = np.zeros((many, 4, water.shape[1]), "f4")

            if better:
                rain = harmonie.shuffle(rain, np.stack([np.maximum(b["tp"] - a.get("tp", 0), 0)[sharp.who] for a, b in zip(old, new)]) * 1000)
                mild = np.stack([(a["2t"] + b["2t"])[sharp.who] / 2 for a, b in zip(old, new)]) - 273.15 - at.drop[sharp.who]
                part = snow_share(mild)
                # on ordinary ground HARMONIE says itself how much is snow
                snow = harmonie.shuffle(snow[:, sharp.low], (rain * (part + .01))[:, sharp.low])
                part[:, sharp.low] = np.clip(snow / np.maximum(rain[:, sharp.low], 1e-6), 0, 1)
                rain[:, sharp.low] = np.maximum(rain[:, sharp.low], snow)

            def carry(m):
                a, b = old[m], new[m]
                fall = np.maximum(b["tp"] - a.get("tp", 0), 0) * 1000
                temp = (a["2t"] + b["2t"]) / 2 - 273.15 - at.drop
                share = snow_share(temp)
                if better:
                    fall[sharp.who], share[sharp.who] = rain[m], part[m]
                water[m], fell = pack(water[m], fall, temp, share)
                fresh[m], _ = pack(fresh[m], fall, temp, share)
                snowed[m] += fell
                parts[m, step // 6 % 4 - 1] = fell
                np.maximum(warm[m], temp, out=warm[m])
                mean[m] += temp / 4
            list(pool.map(carry, range(many)))
            if step % 24 == 0:
                out[step // 24 - 1] = snowed[:, at.peaks:3 * at.peaks].reshape(many, 2, -1)
                hours.append(main_hours(parts))
                if sharp and run + timedelta(hours=step - 18) <= sharp.last:
                    islands.append(snowed[:, sharp.who[sharp.low]] * SNOW_RATIO / 10)
                recent = recent[1:] + [(snowed, warm, mean)]
                # the middle run decides
                ratings.append(rate(*(middle(x) for x in judge(water, recent))))
                fell_since = (fell_since + [snowed])[-HISTORY:]
                newest = np.minimum(sum(fell_since), fresh)
                bare = (fresh - newest) / 3 + newest * .7                     # as in judge
                packed = 1 / 3 + (thick - 1 / 3) * np.where(thick > 1 / 3, .8 ** (step // 24), 1)   # loose snow settles
                lying.append(np.stack([middle(bare + (water - fresh) * packed), middle(bare)]))
        old = new
    # never less snow up high than the model already gives the ground below
    if islands:
        spot = np.full(ROWS * NX, -1); spot[sharp.cells] = np.arange(len(sharp.cells))
        spot = spot[at.cell]
        for d, cm in enumerate(islands):
            daily[d][:, spot >= 0] = cm[:, spot[spot >= 0]]
    return np.maximum(out * SNOW_RATIO / 10, daily[:, :, None]), np.stack(ratings), np.stack(hours), np.stack(lying), islands


def log8(cm):
    """Centimetres to one byte: steps of about 3.5%."""
    return np.clip(np.rint(20 * np.log2(1 + np.maximum(cm, 0))), 0, 255).astype("u1")


def spread(a, land):
    """Give sea cells near the coast their land neighbours' value, and zero the rest."""
    a, have = np.where(land, a, 0).astype("f4"), land.copy()
    for _ in range(3):
        total, n = np.zeros_like(a), np.zeros_like(a)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                w = np.roll(have, (dy, dx), (0, 1))
                total += np.roll(a, (dy, dx), (0, 1)) * w
                n += w
        a = np.where(have, a, total / np.maximum(n, 1))
        have |= n > 0
    return np.rint(a).astype("u1")


def main():
    now = datetime.now(timezone.utc)
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    # Midnight runs only, so each 24 hours of the forecast is one calendar day (UTC)
    # and only runs whose every step has arrived: mirrors fill up over an hour or two
    files = lambda r: [base(r, h, "enfo", "ef") + x for h in range(0, DAYS * 24 + 1, 6) for x in (".index", ".grib2")]
    run = next((r for hosts in (HOSTS[:1], HOSTS[1:]) for r in (today, today - timedelta(1)) if exists(files(r), hosts)), None)
    if run is None:
        sys.exit("No complete ensemble run for today or yesterday.")
    when = newest_ground()
    cell, rise, foot, *place = read_peaks()
    print(f"ensemble {run:%F %Hz}, ground {when:%F %Hz}, {len(cell)} summits", flush=True)

    with ThreadPoolExecutor(12) as pool:
        seen_job = pool.submit(satellite, now)
        g = ground_fields({"sd", "rsn", "lsm", "z"}, when)
        land = g["lsm"] >= 0.5
        depth = g["sd"] * 1000 / np.maximum(g["rsn"], 50) * 100      # cm of actual snow
        height = np.clip(np.rint(g["z"] / 9.80665 / 25), 0, 254).astype("u1")
        height[~land] = 255                                          # 255 marks sea

        at = Points(cell, rise, land)
        try:
            sharp = Sharp(pool, at, now, run, [when + timedelta(hours=h) for h in (0, *SOON)], g["z"] / 9.80665, foot, *place)
            print(f"HARMONIE {sharp.newest:%F %Hz} for {len(sharp.cells)} squares and {len(sharp.top)} summits, to {sharp.last:%F %Hz}", flush=True)
        except Exception as e:                                       # the ECMWF forecast does for everywhere without it
            sharp = None
            print(f"::warning::No HARMONIE forecast for the UK and Ireland today: {type(e).__name__} {e}", flush=True)
        soon = falling(pool, when, cell, rise, land, sharp)
        air = temperatures(pool, when, run, land, sharp)
        hourly = None
        if sharp:
            try:
                hourly = by_hour(pool, run, cell, rise, sharp)
            except Exception as e:                                   # an extra: the rest carries on without it
                print(f"::warning::No rain and snow by the hour today: {type(e).__name__} {e}", flush=True)
        first, extra = [height, spread(log8(depth), land)], {"mid": [], "high": []}
        days = []
        before, members, daily = None, None, []
        for day in range(1, DAYS + 1):
            b = base(run, day * 24, "enfo", "ef")
            rows = sorted((r for r in index(b, {"sf"}) if r["type"] == "pf"), key=lambda r: int(r["number"]))
            who = [r["number"] for r in rows]
            members = members or who
            assert who == members and len(who) >= 40, f"members changed at day {day}"
            total = np.stack(list(pool.map(lambda r: field(b, r), rows)))
            cm = (total - before if before is not None else total) * 1000 * SNOW_RATIO / 10  # m of water to cm of snow
            before = total
            daily.append(cm.reshape(len(who), -1)[:, cell])
            ranked = np.sort(cm, axis=0)
            days.append([np.rint((cm >= 1).mean(0) * 100), ranked[len(who) // 2], ranked[int(len(who) * .9)]])
        print("ground forecast done", flush=True)

        lying = np.minimum(g["sd"].ravel()[at.ground] * 1000, 60000)
        water, recent, (kept_day, kept) = season(pool, at, run, lying)
        now_snow = judge(water, recent)
        # on the ground, go by the measured depth
        now_snow = (np.concatenate([now_snow[0][at.high], depth.ravel()[at.ground]]), *now_snow[1:])
        tops, ahead, hours, lying_ahead, islands = tops_forecast(pool, run, at, members, np.stack(daily), water, recent, now_snow[0], sharp)
        for d, (chance, mid, high) in enumerate(days):
            if d < len(islands):
                ranked = np.sort(islands[d], axis=0)
                chance.ravel()[sharp.cells] = np.rint((ranked >= 1).mean(0) * 100)
                mid.ravel()[sharp.cells], high.ravel()[sharp.cells] = ranked[len(members) // 2], ranked[int(len(members) * .9)]
            first.append(spread(chance, land))
            extra["mid"].append(spread(log8(mid), land))
            extra["high"].append(spread(log8(high), land))
        print("summit forecast done", flush=True)
        seen, seen_day = seen_job.result()

    ranked = np.sort(tops[:, :, 1], axis=1)
    pc = lambda x: np.rint(x * 100).astype("u1")
    cold = np.clip(np.rint(now_snow[4]) + 100, 0, 255).astype("u1")
    marks = np.vstack([rate(*now_snow)[None], ahead])                # now, then each day ahead
    # foot, halfway and top: depth, new snow, temperature (+100), rating now, rating for each day ahead
    snow_kind = [x[at.high] for x in (log8(now_snow[0]), log8(now_snow[1]), cold)] + [marks[:, at.high].ravel()]
    # the same for the ground, less the depth that snow.bin already has, as whole grids
    ground_kind = np.zeros((3 + DAYS, ROWS * NX), "u1")
    ground_kind[:, at.ground] = np.vstack([log8(now_snow[1][at.low])[None], cold[None, at.low], marks[:, at.low]])
    # when each day's snow falls, on the ground and then on the tops
    ground_hours = np.zeros((DAYS, ROWS * NX), "u1")
    ground_hours[:, at.ground] = hours[:, at.low]
    # snow lying at the end of each day, a file a day: the ground, halfway up and the tops, from today's snow and then from bare ground
    def lying_file(day):
        grid = np.zeros((2, ROWS * NX), "u1")
        grid[:, at.ground] = log8(day[:, at.low])
        both = [np.concatenate([spread(g.reshape(ROWS, NX), land).ravel(), log8(d[at.peaks:3 * at.peaks])]) for g, d in zip(grid, day)]
        return gzip.compress(np.concatenate(both).tobytes(), 9, mtime=0)
    peaks = [log8(now_snow[0][2 * at.peaks:3 * at.peaks])[None],
             pc((tops[:, :, 0] >= 1).mean(1)), pc((tops[:, :, 1] >= 1).mean(1)),
             log8(ranked[:, len(members) // 2]), log8(ranked[:, int(len(members) * .9)])]

    meta = {"run": run.isoformat(), "ground": when.isoformat(), "satellite": seen_day.isoformat(), "peaks": len(cell), "falling": len(SOON), "built": now.isoformat(timespec="seconds"),
            "days": [(run + timedelta(d)).strftime("%Y-%m-%d") for d in range(DAYS)],
            "members": len(members), "harmonie": sharp and {"run": sharp.newest.isoformat(), "until": sharp.last.isoformat()}, "hourly": hourly and hourly[0], "rows": ROWS, "cols": NX, "step": 0.25, "north": 90, "west": -180}
    (OUT / "air").mkdir(parents=True, exist_ok=True)
    (OUT / "lying").mkdir(exist_ok=True)
    (OUT / "falling").mkdir(exist_ok=True)
    blobs = {"snow.bin": gzip.compress(np.stack(first).tobytes(), 9, mtime=0),
             "amounts.bin": gzip.compress(np.stack(extra["mid"] + extra["high"]).tobytes(), 9, mtime=0),
             "tops.bin": gzip.compress(np.concatenate(peaks).tobytes(), 9, mtime=0),
             "ratings.bin": gzip.compress(np.concatenate(snow_kind).tobytes(), 9, mtime=0),
             "ground.bin": gzip.compress(ground_kind.tobytes(), 9, mtime=0),
             **{f"falling/now{k}.bin": gzip.compress(s.tobytes(), 9, mtime=0) for k, s in enumerate(soon.reshape(len(SOON), -1))},
             "hours.bin": gzip.compress(ground_hours.tobytes() + hours[:, 2 * at.peaks:3 * at.peaks].tobytes(), 9, mtime=0),
             **air, **{f"lying/day{k}.bin": lying_file(d) for k, d in enumerate(lying_ahead)},
             **({"hourly.bin": gzip.compress(hourly[1], 9, mtime=0)} if hourly else {}),
             "seen.bin": gzip.compress(np.packbits(seen).tobytes(), 9, mtime=0),
             "meta.json": json.dumps(meta, indent=1).encode()}
    for name, body in blobs.items():
        tmp = OUT / (name + ".tmp")
        tmp.write_bytes(body)
        os.replace(tmp, OUT / name)
        print(name, f"{len(body) / 1024:.0f} KB")
    np.savez_compressed(SEASON, day=kept_day.isoformat(), water=np.rint(np.minimum(kept, 60000)).astype("u2"))


if __name__ == "__main__":
    main()
