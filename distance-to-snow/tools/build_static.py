#!/usr/bin/env python3
"""Rebuild data/places.bin, data/map.json, data/countries.bin and data/airports.bin. Only needed to refresh town names or borders."""
import gzip, io, json, urllib.request, zipfile
from pathlib import Path

import pack_names

OUT = Path(__file__).resolve().parent.parent / "data"
GEO = "https://download.geonames.org/export/dump/"
get = lambda u: urllib.request.urlopen(u, timeout=60).read()

ENGLISH = {("Köln", "DE"): "Cologne", ("Hannover", "DE"): "Hanover", ("Gent", "BE"): "Ghent"}
MISPLACED = {("Waikowhai", "NZ")}      # an Auckland suburb that GeoNames puts in the Southern Alps


def places():
    regions = {l.split("\t")[0]: l.split("\t")[1] for l in get(GEO + "admin1CodesASCII.txt").decode().splitlines()}
    rows = []
    raw = zipfile.ZipFile(io.BytesIO(get(GEO + "cities5000.zip"))).read("cities5000.txt").decode()
    for line in raw.splitlines():
        c = line.split("\t")
        if c[7] in ("PPLX", "PPLH", "PPLQ", "PPLW"):     # suburbs and abandoned places
            continue
        if (c[1], c[8]) in MISPLACED:
            continue
        rows.append((int(c[14]), ENGLISH.get((c[1], c[8]), c[1]), c[8], regions.get(f"{c[8]}.{c[10]}", ""), float(c[4]), float(c[5])))
    rows.sort(reverse=True)
    text = "\n".join(f"{n}\t{cc}\t{r}\t{la:.2f}\t{lo:.2f}\t{p}" for p, n, cc, r, la, lo in rows)
    (OUT / "places.bin").write_bytes(gzip.compress(text.encode(), 9, mtime=0))
    print(len(rows), "places")


def outlines():
    t = json.loads(get("https://unpkg.com/world-atlas@2.0.2/countries-50m.json"))
    (sx, sy), (ox, oy) = t["transform"]["scale"], t["transform"]["translate"]
    arcs = []
    for a in t["arcs"]:
        x = y = 0
        pts = []
        for dx, dy in a:
            x += dx; y += dy
            pts.append([round(y * sy + oy, 2), round(x * sx + ox, 2)])
        arcs.append(pts)
    uses = {}

    def walk(o):
        for i in o:
            if isinstance(i, list): walk(i)
            else: uses[i if i >= 0 else ~i] = uses.get(i if i >= 0 else ~i, 0) + 1
    for g in t["objects"]["countries"]["geometries"]: walk(g.get("arcs", []))
    ring = lambda ids: [p for k, i in enumerate(ids) for p in (arcs[i] if i >= 0 else arcs[~i][::-1])[1 if k else 0:]]
    land = []
    for g in t["objects"]["land"]["geometries"]:
        for poly in (g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]]):
            land += [ring(r) for r in poly]
    borders = [a for i, a in enumerate(arcs) if uses.get(i, 0) > 1]
    (OUT / "map.json").write_text(json.dumps({"land": land, "borders": borders}, separators=(",", ":")))
    print(len(land), "land rings,", len(borders), "borders")



def countries():
    """Which country each tenth of a degree is in, from 90N to 60S: a line of codes, then a grid of 1-based numbers."""
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    info = [l.split("\t") for l in get(GEO + "countryInfo.txt").decode().splitlines() if l and l[0] != "#"]
    iso = {l[2]: l[0] for l in info}
    named = {"Kosovo": "XK", "N. Cyprus": "CY", "Somaliland": "SO"}
    t = json.loads(get("https://unpkg.com/world-atlas@2.0.2/countries-10m.json"))
    (sx, sy), (ox, oy) = t["transform"]["scale"], t["transform"]["translate"]
    arcs = []
    for a in t["arcs"]:
        x = y = 0
        pts = []
        for dx, dy in a:
            x += dx; y += dy
            pts.append((x * sx + ox, y * sy + oy))
        arcs.append(pts)
    ring = lambda ids: [p for k, i in enumerate(ids) for p in (arcs[i] if i >= 0 else arcs[~i][::-1])[1 if k else 0:]]

    def unwrap(points):
        """Follow a shape over the date line instead of jumping back round the world (Fiji, Russia)."""
        out, turn = [points[0]], 0
        for (x0, _), (x, y) in zip(points, points[1:]):
            turn += 360 if x - x0 < -180 else -360 if x - x0 > 180 else 0
            out.append((x + turn, y))
        return out
    codes, shapes = [], []
    for g in t["objects"]["countries"]["geometries"]:
        cc = iso.get(str(g.get("id", "")).zfill(3)) or named.get(g["properties"]["name"])
        if not cc or not g.get("arcs"):
            print("skipped", g["properties"]["name"])
            continue
        if cc not in codes:
            codes.append(cc)
        polys = g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]]
        for poly in polys:
            rings = [unwrap(ring(r)) for r in poly]
            for turn in (-360, 0, 360) if max(x for x, _ in rings[0]) > 180 or min(x for x, _ in rings[0]) < -180 else (0,):
                shapes.append(({"type": "Polygon", "coordinates": [[(x + turn, y) for x, y in r] for r in rings]}, codes.index(cc) + 1))
    draw = lambda touched: rasterize(shapes, (1500, 3600), transform=from_origin(-180, 90, .1, .1), all_touched=touched, dtype="uint8")
    exact, coast = draw(False), draw(True)       # coasts are widened a little, borders are not
    grid = (exact + coast * (exact == 0)).astype("uint8")
    (OUT / "countries.bin").write_bytes(gzip.compress("\t".join(codes).encode() + b"\n" + grid.tobytes(), 9, mtime=0))
    print(len(codes), "countries")


def airports():
    """Names of the airports that send weather reports: code, name."""
    raw = json.loads(gzip.decompress(get("https://aviationweather.gov/data/cache/stations.cache.json.gz")))
    full = lambda n: n.split(",")[0].strip().replace("Arpt", "Airport").replace("Intl", "International")
    rows = sorted({s["icaoId"]: full(s["site"]) for s in raw if s["icaoId"] and s["site"] and "METAR" in s["siteType"]}.items())
    (OUT / "airports.bin").write_bytes(gzip.compress("\n".join("\t".join(r) for r in rows).encode(), 9, mtime=0))
    print(len(rows), "airports")


if __name__ == "__main__":
    places()
    pack_names.main()
    outlines()
    countries()
    airports()
