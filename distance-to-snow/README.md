# Distance to snow

How far away is the nearest snow? Pick a town or use your location, and the site gives the distance and direction to snow on the ground now, or to likely snow on each of the next seven days. The map shows depth or chance for the whole world.

It is a plain static site: no build step, API keys or server code. A visitor's location is never sent anywhere.

## Run it

```bash
python3 -m http.server 8000 --directory distance-to-snow   # http://localhost:8000
```

Any static host will do. "Use my location" needs `https://` (or localhost).

## Update the snow

The forecast covers seven days, so **run this once a day**, then redeploy:

```bash
pip install -r tools/requirements.txt
python tools/update_snow.py
```

It downloads about 130 MB and takes under a minute. That day's forecast is usually complete by about 09:00 UTC; before then the script uses the previous day's. If nobody runs it, the site drops days as they pass, shows the date of the snow depth in place of "Lying now", and says when the forecast has run out.

`tools/build_static.py` rebuilds town names and outlines. It is rarely needed.

## How the numbers are made

| Shown | Source |
| --- | --- |
| Snow on the ground | ECMWF analysis: water content ÷ snow density. 1 cm or more counts. |
| Chance of snow | Share of ECMWF's 50 ensemble runs with at least 1 cm of new snow that day (UTC) |
| Typical fall / could reach | Middle run / 90th percentile run, taking 1 mm of water as 1 cm of snow |
| "Likely" | 50% or more |
| Distance | Great circle to the centre of the nearest 0.25° land square that qualifies |

A square is roughly 25 km across, so single summits can be missed and distances are good to about 15 km.

Data files are gzipped bytes, one layer after another, each 601 rows (90°N to 60°S) by 1440 columns (from 180°W). `snow.bin`: height (÷25 m, 255 = sea), depth, then chance for each day. `amounts.bin`: seven days each of typical fall, could reach, and chance of 10 cm. Depths and amounts are stored as `20 × log2(1 + cm)`.

## Credits

Contains modified ECMWF open data (CC BY 4.0) and GeoNames data (CC BY 4.0). Outlines: Natural Earth. Map library: Leaflet. Typeface: Overpass. Keep the credit line on the page.
