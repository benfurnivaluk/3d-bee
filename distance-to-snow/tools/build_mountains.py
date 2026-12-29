#!/usr/bin/env python3
"""Build data/peaks.bin (the highest point in each forecast square, with its name) and
data/terrain.bin (highest ground in each 0.1 degree square). Mountains don't move: run once.

    pip install -r tools/requirements.txt rasterio
    python tools/build_mountains.py FOLDER      # downloads about 700 MB into FOLDER
"""
import gzip, io, sys, urllib.request, zipfile
from pathlib import Path

import numpy as np
import rasterio

import pack_names
from update_snow import NX, ROWS, ground_fields

OUT = Path(__file__).resolve().parent.parent / "data"
MIN_RISE = 200        # metres a summit must stand above its square's average to be listed
SOURCES = {"mx30.zip": "https://edcintl.cr.usgs.gov/downloads/sciweb1/shared/topo/downloads/GMTED/Grid_ZipFiles/mx30_grd.zip",
           "all.zip": "https://download.geonames.org/export/dump/allCountries.zip"}


def dist(la1, lo1, la2, lo2):
    return 111.2 * np.hypot(la1 - la2, ((lo1 - lo2 + 180) % 360 - 180) * np.cos(np.radians(la1)))


def main(folder):
    for name, url in SOURCES.items():
        if not (folder / name).exists():
            print("downloading", name, flush=True)
            urllib.request.urlretrieve(url, folder / name)
    if not (folder / "mx30_grd").exists():
        zipfile.ZipFile(folder / "mx30.zip").extractall(folder)
    with rasterio.open(folder / "mx30_grd") as d:       # 30 arc-second squares, each holding its highest point
        a, t = d.read(1).astype("i2"), d.transform
    n = 120
    west, north = round(t.c), round(t.f)
    assert west == -180 and a.shape[1] == 43200, (t, a.shape)
    full = np.zeros((150 * n, 43200), "i2")              # 90N to 60S
    top = (90 - north) * n
    full[top:top + a.shape[0]] = np.maximum(a, 0)[:150 * n - top]
    del a

    coarse = full.reshape(1500, 12, 3600, 12).max((1, 3))
    (OUT / "terrain.bin").write_bytes(gzip.compress(np.clip(np.rint(coarse / 35), 0, 255).astype("u1").tobytes(), 9, mtime=0))

    g = ground_fields({"z", "lsm"})
    ground, land = g["z"] / 9.80665, g["lsm"] >= 0.5
    # squares are centred on the forecast grid points, so shift by half a square (15 pixels)
    s = np.roll(np.pad(full, ((15, 15), (0, 0))), 15, axis=1)[:ROWS * 30]
    s = s.reshape(ROWS, 30, NX, 30).transpose(0, 2, 1, 3).reshape(ROWS, NX, 900)
    where, high = s.argmax(2), s.max(2).astype("f4")
    r, c = np.nonzero(land & (high - ground >= MIN_RISE))
    w = where[r, c]
    lat = 90 - (r * 30 + w // 30 - 15 + .5) / n
    lon = -180 + (c * 30 + w % 30 - 15 + .5) / n
    lon = (lon + 180) % 360 - 180
    high = high[r, c]
    print(len(r), "summits", flush=True)

    near = {}
    with zipfile.ZipFile(folder / "all.zip").open("allCountries.txt") as f:
        for line in io.TextIOWrapper(f, encoding="utf-8"):
            if "\tT\t" not in line:
                continue
            v = line.split("\t")
            if v[6] == "T" and v[7] in ("PK", "MT", "VLC", "HLL", "MTS", "RDGE"):
                la, lo = float(v[4]), float(v[5])
                h = float(v[15] or v[16] or 0)
                near.setdefault((int(la * 20 // 1), int(lo * 20 // 1)), []).append((la, lo, h, v[7], v[1]))
    names = []
    for la, lo, h in zip(lat, lon, high):
        best, score = "", 5.0
        for i in range(-1, 2):
            for j in range(-2, 3):
                for pla, plo, ph, kind, name in near.get((int(la * 20 // 1) + i, int(lo * 20 // 1) + j), ()):
                    d = dist(la, lo, pla, plo)
                    # closest wins, but a name whose own height is far off is probably another hill
                    q = d + abs(ph - h) / 100 + (1.5 if kind in ("MTS", "RDGE", "HLL") else 0)
                    if d < 5 and q < score:
                        best, score = name, q
        names.append(best)
    text = "\n".join(f"{i}\t{la:.2f}\t{lo:.2f}\t{h:.0f}\t{g:.0f}\t{nm}" for i, la, lo, h, g, nm in
                     zip(r * NX + c, lat, lon, high, ground[r, c], names))
    (OUT / "peaks.bin").write_bytes(gzip.compress(text.encode(), 9, mtime=0))
    print(sum(map(bool, names)), "named")
    pack_names.main()
    for f in ("peaks.bin", "terrain.bin"):
        print(f, (OUT / f).stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
