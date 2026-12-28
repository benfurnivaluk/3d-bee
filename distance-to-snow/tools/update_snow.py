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
"""
import gzip, json, os, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import eccodes
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.warp import reproject

HOSTS = ["https://storage.googleapis.com/ecmwf-open-data",
         "https://data.ecmwf.int/forecasts",
         "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com"]
OUT = Path(__file__).resolve().parent.parent / "data"
DAYS = 7
NY, NX, ROWS = 721, 1440, 601      # 0.25 degree world, kept from 90N to 60S
SEASON = Path(__file__).resolve().parent / "season.npz"
SPIN_UP = 240                      # days to look back when there is no season file
LAPSE = 6.5e-3                     # C per metre
MELT = 4.0                         # mm of water per C above freezing per day
SNOW_RATIO = 10                    # 1 mm of melted water = 1 cm of fresh snow


def fetch(path, start=None, length=None):
    err = None
    for attempt in range(6):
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
        except (urllib.error.URLError, OSError) as e:
            err = e
        time.sleep(attempt * 0.7)
    raise RuntimeError(f"{path}: {err}")


def exists(path):
    for host in HOSTS:
        try:
            urllib.request.urlopen(urllib.request.Request(f"{host}/{path}", method="HEAD"), timeout=15)
            return True
        except (urllib.error.URLError, OSError):
            pass
    return False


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
    for g in (half - timedelta(hours=12 * k) for k in range(4)):
        if exists(base(g, 0, "oper", "fc") + ".index"):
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
    return cell.astype(int), (high - ground).astype("f4")


def season(pool, cell, rise, until):
    """Millimetres of water lying as snow on each summit at midnight UTC on `until`."""
    day, water = until - timedelta(SPIN_UP), None
    if SEASON.exists():
        z = np.load(SEASON)
        saved = datetime.fromisoformat(str(z["day"]))
        if len(z["water"]) == len(cell) and day <= saved <= until:
            day, water = saved, z["water"].astype("f4")
    if water is None:
        water = np.zeros(len(cell), "f4")
    print(f"season: adding {(until - day).days} days", flush=True)

    def one(d):
        rain, temp = [], []
        for step in (6, 12, 18, 24):
            b = base(d, step, "oper", "fc")
            got = {r["param"]: field(b, r).ravel()[cell] for r in index(b, {"tp", "2t"})}
            rain.append(got["tp"] * 1000); temp.append(got["2t"] - 273.15 - LAPSE * rise)
        return np.diff(np.stack(rain), axis=0, prepend=0), np.stack(temp)

    days = [day + timedelta(k) for k in range((until - day).days)]
    for fall, temp in pool.map(one, days):
        for f, t in zip(np.maximum(fall, 0), temp):
            share = snow_share(t)
            warm = np.maximum(t, 0)
            # rain melts snow too: each mm brings its own heat
            water = np.maximum(water + f * share - MELT * warm / 4 - f * (1 - share) * warm / 80, 0)
    return water


def satellite(now):
    """Snow cover seen from space, northern half of the world, 0.05 degrees. True = snow."""
    for back in range(6):
        d = now - timedelta(back)
        try:
            raw = urllib.request.urlopen("https://noaadata.apps.nsidc.org/NOAA/G02156/1km/"
                                         f"{d:%Y}/ims{d:%Y%j}_00UTC_1km_v1.3.asc.gz", timeout=60).read()
        except (urllib.error.URLError, OSError):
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


def tops_forecast(pool, run, cell, rise, members, daily):
    """Per day, member and height (halfway, top): cm of new snow."""
    def one(job):
        step, n = job
        b = base(run, step, "enfo", "ef")
        rows = lists[step][n]
        return {p: field(b, r).ravel()[cell] for p, r in rows.items()}

    steps = list(range(0, DAYS * 24 + 1, 6))
    lists = {}
    for step, rows in zip(steps, pool.map(lambda s: index(base(run, s, "enfo", "ef"), {"tp", "2t"}), steps)):
        lists[step] = {}
        for r in rows:
            if r["type"] == "pf":
                lists[step].setdefault(r["number"], {})[r["param"]] = r
    out = np.zeros((DAYS, len(members), 2, len(cell)), "f4")
    old = None
    for step in steps:
        new = list(pool.map(one, [(step, n) for n in members]))
        if old:
            for m, (a, b) in enumerate(zip(old, new)):
                fall = np.maximum(b["tp"] - a.get("tp", 0), 0) * 1000
                temp = (a["2t"] + b["2t"]) / 2 - 273.15
                for lev, part in enumerate((.5, 1)):
                    out[(step - 1) // 24, m, lev] += fall * snow_share(temp - LAPSE * rise * part)
        old = new
    # never less snow up high than the model already gives the ground below
    return np.maximum(out * SNOW_RATIO / 10, daily[:, :, None])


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
    run = next((r for r in (today, today - timedelta(1))
                if exists(base(r, DAYS * 24, "enfo", "ef") + ".index")), None)
    if run is None:
        sys.exit("No complete ensemble run for today or yesterday.")
    when = newest_ground()
    cell, rise = read_peaks()
    print(f"ensemble {run:%F %Hz}, ground {when:%F %Hz}, {len(cell)} summits", flush=True)

    with ThreadPoolExecutor(12) as pool:
        seen_job = pool.submit(satellite, now)
        g = ground_fields({"sd", "rsn", "lsm", "z"}, when)
        land = g["lsm"] >= 0.5
        depth = g["sd"] * 1000 / np.maximum(g["rsn"], 50) * 100      # cm of actual snow
        height = np.clip(np.rint(g["z"] / 9.80665 / 25), 0, 254).astype("u1")
        height[~land] = 255                                          # 255 marks sea

        first, extra = [height, spread(log8(depth), land)], {"mid": [], "high": []}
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
            first.append(spread(np.rint((cm >= 1).mean(0) * 100), land))
            ranked = np.sort(cm, axis=0)
            extra["mid"].append(spread(log8(ranked[len(who) // 2]), land))
            extra["high"].append(spread(log8(ranked[int(len(who) * .9)]), land))
        print("ground forecast done", flush=True)

        tops = tops_forecast(pool, run, cell, rise, members, np.stack(daily))
        print("summit forecast done", flush=True)
        water = season(pool, cell, rise, today)
        seen, seen_day = seen_job.result()

    ranked = np.sort(tops[:, :, 1], axis=1)
    pc = lambda x: np.rint(x * 100).astype("u1")
    peaks = [log8(water / 3)[None],                                  # settled snow is about 30% water
             pc((tops[:, :, 0] >= 1).mean(1)), pc((tops[:, :, 1] >= 1).mean(1)),
             log8(ranked[:, len(members) // 2]), log8(ranked[:, int(len(members) * .9)])]

    meta = {"run": run.isoformat(), "ground": when.isoformat(), "satellite": seen_day.isoformat(), "peaks": len(cell), "built": now.isoformat(timespec="seconds"),
            "days": [(run + timedelta(d)).strftime("%Y-%m-%d") for d in range(DAYS)],
            "members": len(members), "rows": ROWS, "cols": NX, "step": 0.25, "north": 90, "west": -180}
    OUT.mkdir(exist_ok=True)
    blobs = {"snow.bin": gzip.compress(np.stack(first).tobytes(), 9, mtime=0),
             "amounts.bin": gzip.compress(np.stack(extra["mid"] + extra["high"]).tobytes(), 9, mtime=0),
             "tops.bin": gzip.compress(np.concatenate(peaks).tobytes(), 9, mtime=0),
             "seen.bin": gzip.compress(np.packbits(seen).tobytes(), 9, mtime=0),
             "meta.json": json.dumps(meta, indent=1).encode()}
    for name, body in blobs.items():
        tmp = OUT / (name + ".tmp")
        tmp.write_bytes(body)
        os.replace(tmp, OUT / name)
        print(name, f"{len(body) / 1024:.0f} KB")
    np.savez_compressed(SEASON, day=today.isoformat(), water=np.rint(np.minimum(water, 60000)).astype("u2"))


if __name__ == "__main__":
    main()
