#!/usr/bin/env python3
"""Build data/snow.bin, data/amounts.bin and data/meta.json from ECMWF open data.

    pip install -r tools/requirements.txt
    python tools/update_snow.py

Downloads about 130 MB (only the snowfall fields, by byte range) and takes about a minute.
Files are written only once everything has been read, so a failed run leaves the old data alone.
"""
import gzip, json, os, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import eccodes
import numpy as np

HOSTS = ["https://storage.googleapis.com/ecmwf-open-data",
         "https://data.ecmwf.int/forecasts",
         "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com"]
OUT = Path(__file__).resolve().parent.parent / "data"
DAYS = 7
NY, NX, ROWS = 721, 1440, 601      # 0.25 degree world, kept from 90N to 60S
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
    six = now.replace(minute=0, second=0, microsecond=0, hour=now.hour // 6 * 6)
    # The midnight and midday analyses
    ground = next((g for g in (six - timedelta(hours=6 * k) for k in range(6)) if g.hour % 12 == 0
                   and exists(base(g, 0, "oper", "fc") + ".index")), None)
    if ground is None:
        sys.exit("No recent snow depth analysis.")
    print(f"ensemble {run:%F %Hz}, ground {ground:%F %Hz}", flush=True)

    with ThreadPoolExecutor(12) as pool:
        b = base(ground, 0, "oper", "fc")
        rows = {r["param"]: r for r in index(b, {"sd", "rsn", "lsm", "z"})}
        g = dict(zip(rows, pool.map(lambda r: field(b, r), rows.values())))
        land = g["lsm"] >= 0.5
        depth = g["sd"] * 1000 / np.maximum(g["rsn"], 50) * 100      # cm of actual snow
        height = np.clip(np.rint(g["z"] / 9.80665 / 25), 0, 254).astype("u1")
        height[~land] = 255                                          # 255 marks sea

        first = [height, spread(log8(depth), land)]
        second = {"mid": [], "high": [], "heavy": []}
        before, members = None, None
        for day in range(1, DAYS + 1):
            b = base(run, day * 24, "enfo", "ef")
            rows = sorted((r for r in index(b, {"sf"}) if r["type"] == "pf"), key=lambda r: int(r["number"]))
            who = [r["number"] for r in rows]
            if members is None:
                members = who
            assert who == members and len(who) >= 40, f"members changed at day {day}"
            total = np.stack(list(pool.map(lambda r: field(b, r), rows)))
            cm = (total - before if before is not None else total) * 1000 * SNOW_RATIO / 10  # m of water to cm of snow
            before = total
            first.append(spread(np.rint((cm >= 1).mean(0) * 100), land))
            second["heavy"].append(spread(np.rint((cm >= 10).mean(0) * 100), land))
            ranked = np.sort(cm, axis=0)
            second["mid"].append(spread(log8(ranked[len(who) // 2]), land))
            second["high"].append(spread(log8(ranked[int(len(who) * .9)]), land))
            print(f"day {day}: {(first[-1][land] >= 50).mean():.0%} of land likely to see snow", flush=True)

    meta = {"run": run.isoformat(), "ground": ground.isoformat(), "built": now.isoformat(timespec="seconds"),
            "days": [(run + timedelta(d)).strftime("%Y-%m-%d") for d in range(DAYS)],
            "members": len(members), "rows": ROWS, "cols": NX, "step": 0.25, "north": 90, "west": -180}
    OUT.mkdir(exist_ok=True)
    blobs = {"snow.bin": gzip.compress(np.stack(first).tobytes(), 9, mtime=0),
             "amounts.bin": gzip.compress(np.stack(second["mid"] + second["high"] + second["heavy"]).tobytes(), 9, mtime=0),
             "meta.json": json.dumps(meta, indent=1).encode()}
    for name, body in blobs.items():
        tmp = OUT / (name + ".tmp")
        tmp.write_bytes(body)
        os.replace(tmp, OUT / name)
        print(name, f"{len(body) / 1024:.0f} KB")


main()
