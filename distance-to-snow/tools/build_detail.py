#!/usr/bin/env python3
"""Build data/detail/ROW_COL.bin (close-up heights, coasts, lakes and rivers, one file for each 10 degree square)
and data/relief.bin (the same heights for the whole world, coarser). Neither changes: run once.

    pip install -r tools/requirements.txt shapely
    python tools/build_detail.py FOLDER      # downloads about 300 MB into FOLDER

A file is 600 x 600 heights, then coordinates as 16-bit numbers. Heights are stored as sqrt(metres / 0.137),
each one as its difference from the one to its left. Coordinates come in runs: kind, count, then x, y pairs.
Last come the villages that places.bin leaves out (name, latitude, longitude), and the length of that text.
"""
import gzip, io, json, sys, urllib.request, zipfile
from pathlib import Path

import numpy as np
import rasterio
from shapely import clip_by_rect, make_valid
from shapely.geometry import LineString, Polygon, box, shape
from shapely.geometry.polygon import orient
from shapely.strtree import STRtree

OUT = Path(__file__).resolve().parent.parent / "data"
USGS = "https://edcintl.cr.usgs.gov/downloads/sciweb1/shared/topo/downloads/GMTED/Grid_ZipFiles/"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_"
SOURCES = {"mn30.zip": USGS + "mn30_grd.zip", "atlas.json": "https://unpkg.com/world-atlas@2.0.2/countries-10m.json",
           "lakes.json": NE + "lakes.geojson", "rivers.json": NE + "rivers_lake_centerlines.geojson",
           "villages.zip": "https://download.geonames.org/export/dump/cities500.zip"}
LAND, COAST, BORDER, LAKE, RIVER = range(5)
CELLS, SIDE = 600, 10                      # heights along one side of a square, and its size in degrees

pack = lambda h: np.clip(np.rint(np.sqrt(np.maximum(h, 0) / .137)), 0, 255).astype("u1")
delta = lambda q: np.diff(q, axis=1, prepend=np.zeros((len(q), 1), "u1")).astype("u1").tobytes()


def parts(g):
    """The plain polygons or lines in any shape."""
    if g.is_empty: return
    if hasattr(g, "geoms"):
        for x in g.geoms: yield from parts(x)
    else: yield g


def shapes(folder):
    """Every outline, as (kind, shape)."""
    t = json.loads((folder / "atlas.json").read_text())
    (sx, sy), (ox, oy) = t["transform"]["scale"], t["transform"]["translate"]
    arcs = [np.cumsum(np.array(a), 0) * (sx, sy) + (ox, oy) for a in t["arcs"]]
    ring = lambda ids: np.concatenate([(arcs[i] if i >= 0 else arcs[~i][::-1])[1 if k else 0:] for k, i in enumerate(ids)])
    uses = {}

    def walk(o):
        for i in o:
            if isinstance(i, list): walk(i)
            else: uses[i if i >= 0 else ~i] = uses.get(i if i >= 0 else ~i, 0) + 1
    for g in t["objects"]["countries"]["geometries"]: walk(g.get("arcs", []))

    def follow(a):
        """Outlines that cross the date line go straight on, with copies a world apart, instead of jumping back."""
        if a[:, 1].min() < -60 or not (np.abs(np.diff(a[:, 0])) > 180).any():
            return [a]
        d = np.diff(a[:, 0], prepend=a[0, 0])
        a = a + np.stack([np.cumsum(np.where(d > 180, -360, np.where(d < -180, 360, 0))), np.zeros(len(a))], 1)
        return [a + (t, 0) for t in (-360, 0, 360) if a[:, 0].min() + t < 180 and a[:, 0].max() + t > -180]
    edge = lambda a: np.all(np.abs(np.abs(a[:, 0]) - 180) < 1e-3)
    for i, n in uses.items():
        if not edge(arcs[i]): yield from (((BORDER if n > 1 else COAST), LineString(a)) for a in follow(arcs[i]))
    for g in t["objects"]["land"]["geometries"]:
        for poly in (g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]]):
            rings = [x for x in map(ring, poly) if len(x) > 3]          # a few are only a dot
            if not rings: continue
            outer = follow(rings[0])
            for a in outer:                                      # holes, such as the Caspian Sea, belong to each copy
                shift = a[0, 0] - rings[0][0, 0]
                yield from ((LAND, p) for p in parts(make_valid(Polygon(a, [h + (shift, 0) for h in rings[1:]]))) if p.geom_type == "Polygon")
    for f in json.loads((folder / "lakes.json").read_text())["features"]:
        yield from ((LAKE, p) for p in parts(make_valid(shape(f["geometry"]))) if p.geom_type == "Polygon")
    for f in json.loads((folder / "rivers.json").read_text())["features"]:
        if f["geometry"] and f["properties"]["featurecla"] == "River" and f["properties"]["scalerank"] <= 9:
            yield from ((RIVER, p) for p in parts(shape(f["geometry"])))


def villages(folder):
    """Places of 500 to 5,000 people by square, biggest first."""
    rows = {}
    for line in io.TextIOWrapper(zipfile.ZipFile(folder / "villages.zip").open("cities500.txt"), encoding="utf-8"):
        v = line.split("\t")
        la, lo, n = float(v[4]), float(v[5]), int(v[14])
        if n < 5000 and v[7] not in ("PPLX", "PPLH", "PPLQ", "PPLW"):
            rows.setdefault((int((90 - la) // SIDE), int((lo + 180) // SIDE)), []).append((-n, f"{v[1]}\t{la:.2f}\t{lo:.2f}"))
    return {k: "\n".join(t for _, t in sorted(x)) for k, x in rows.items()}


def main(folder):
    for name, url in SOURCES.items():
        if not (folder / name).exists():
            print("downloading", name, flush=True)
            urllib.request.urlretrieve(url, folder / name)
    if not (folder / "mn30_grd").exists():
        zipfile.ZipFile(folder / "mn30.zip").extractall(folder)
    with rasterio.open(folder / "mn30_grd") as d:
        a, north = np.maximum(d.read(1), 0).astype("i2"), round(d.transform.f)
        assert round(d.transform.c) == -180 and a.shape[1] == 43200
    full = np.zeros((18000, 43200), "i2")                # 90N to 60S, 30 arc-seconds
    full[(90 - north) * 120:][:len(a)] = a[:18000 - (90 - north) * 120]
    del a
    mean = lambda x, n: x.reshape(len(x) // n, n, x.shape[1] // n, n).mean((1, 3), dtype="f4")
    (OUT / "relief.bin").write_bytes(gzip.compress(delta(pack(mean(full, 12))), 9, mtime=0))

    small, every = villages(folder), list(shapes(folder))
    tree = STRtree([g for _, g in every])
    where = OUT / "detail"
    where.mkdir(exist_ok=True)
    for old in where.glob("*.bin"): old.unlink()
    have, total = [], 0
    for r in range(15):
        for c in range(36):
            west, top = c * SIDE - 180, 90 - r * SIDE
            exact, wide = box(west, top - SIDE, west + SIDE, top), box(west - .05, top - SIDE - .05, west + SIDE + .05, top + .05)
            runs = []

            def add(kind, pts):
                xy = np.asarray(pts)[:, :2]
                xy = np.rint(np.stack([xy[:, 0] - west + 1, top + 1 - xy[:, 1]], 1) / 12 * 65535).astype("i8")
                xy = xy[np.r_[True, np.any(np.diff(xy, axis=0), 1)]]
                for k in range(0, len(xy) - 1 or 1, 60000):
                    runs.append(np.r_[kind, len(xy[k:k + 60001]), xy[k:k + 60001].ravel()].astype("<u2").tobytes())
            for i in sorted(tree.query(wide)):
                kind, g = every[i]
                solid = kind in (LAND, LAKE)
                for p in parts(make_valid(clip_by_rect(g, *(wide if solid else exact).bounds))):
                    if solid and p.geom_type == "Polygon":
                        p = orient(p.simplify(.001))
                        for ring in (p.exterior, *p.interiors): add(kind, ring.coords)
                    elif not solid and p.geom_type == "LineString": add(kind, p.simplify(.001).coords)
            if not any(run[0] == LAND for run in runs):
                have.append("0")
                continue
            have.append("1")
            h = mean(full[r * 1200:(r + 1) * 1200, c * 1200:(c + 1) * 1200], 2)
            data = gzip.compress(delta(pack(h)) + b"".join(runs) + (text := small.get((r, c), "").encode()) + len(text).to_bytes(4, "little"), 9, mtime=0)
            (where / f"{r}_{c}.bin").write_bytes(data)
            total += len(data)
    (OUT / "detail.txt").write_text("".join(have))
    print(have.count("1"), "squares,", total >> 20, "MB; relief", (OUT / "relief.bin").stat().st_size >> 10, "KB")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
