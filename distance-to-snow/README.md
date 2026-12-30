# Distance to snow

How far away is the nearest snow, mountains included? Pick a town or a peak, or use your location, and the site gives the distance and direction to snow on the ground now, or to likely snow on each of the next seven days. The map shows depth or chance for the whole world.

It is a plain static site: no build step, API keys or server code. A visitor's location stays in their browser unless they open the Google Maps link.

## Run it

```bash
python3 -m http.server 8000 --directory distance-to-snow   # http://localhost:8000
```

Any static host will do. The site asks for the visitor's location as it opens, and falls back to their last place, then a guess from their time zone. Location needs `https://` (or localhost).

## Update the snow

The forecast covers seven days, so **run this once a day**, then redeploy:

```bash
pip install -r tools/requirements.txt
python tools/update_snow.py
```

It reads about 1.5 GB and takes a minute or two. It also updates `tools/season.npz`, the running snow total for each summit: keep that file between runs (without it, the script replays the last 240 days, which adds about half a minute). That day's forecast is usually complete by about 09:00 UTC; before then, or while mirrors are still filling, the script uses the previous day's. If nobody runs it, the site drops days as they pass, shows the date of the snow depth in place of "Lying now", and says when the forecast has run out.

`tools/build_static.py` rebuilds town names and outlines. It is rarely needed.

### Daily job

`.github/workflows/snow-data.yml` does this every day at about 09:40 UTC, with a second try at about 13:20. `tools/check_data.py` stops data that looks wrong, so the site keeps the old data instead. The timer only runs from the default branch (`main`), and saves to the branch in `SITE_BRANCH`.

Each day replaces the previous day's data commit, so the branch's last commit can change. Fetch before you work on it.

## How the numbers are made

| Shown | Source |
| --- | --- |
| Snowing now | ECMWF's newest single forecast (not the ensemble) for the current three hours: 0.2 cm or more. Covers 48 hours, so it disappears if the data isn't refreshed. |
| Snow lying, low ground | ECMWF analysis: water content ÷ snow density. 1 cm or more counts. |
| Snow the average misses | Flat squares with no lying snow in the analysis count if IMS sees snow in a fifth of them. Depth shown as unknown. |
| Snow lying, tops | Season's snowfall minus melt at summit height, assuming settled snow is 30% water and snow under three days old 14%. Counts if the IMS satellite map shows snow within a few km; otherwise needs 20 cm (5 cm south of the equator, where there is no satellite map). |
| Chance of snow, low ground | Share of ECMWF's 50 ensemble runs with at least 1 cm of new snow that day (UTC) |
| Chance of snow, tops | The same, with each six hours of rain and snow split again at summit temperature (6.5 °C colder per 1,000 m) |
| Amounts | Middle run and 90th percentile run, taking 1 mm of water as 1 cm of snow |
| Rating | 0 to 5 on the ground everywhere, and at the foot, halfway and top of each mountain, from depth, new snow in three days and warmth in two. The points are in `rate()` in `tools/update_snow.py`. |
| "Likely" | 50% or more |
| Distance | Great circle to the nearest qualifying summit, or centre of a 0.25° land square, whichever is closer |

A square is roughly 25 km across. Only its highest point is treated as a summit, so lower hills nearby can hold snow a little closer than shown.

### Nearest snow list

The four closest places that are properly apart (at least 15 km, or a tenth of the distance), plus the closest snow the satellite has confirmed and the closest on low ground if those aren't already there. Tapping one makes it the main answer.

### By road

The page links to Google Maps for the road route. It can also show driving distances itself: set `ROUTER` in `app.js` to an OSRM server and a "By road" switch appears. It sends the visitor's place (rounded to about 1 km) and up to 50 snowy places, so say so in the page's privacy text and give the credits the server asks for.

This was first built on `https://routing.openstreetmap.de/routed-car`, and works with it. That server is run by volunteers (FOSSGIS). Its rules allow commercial use only as a minor part of a site, and about 10 requests a minute across all visitors, so don't use it for a busy or earning site.

### Check against the satellite

Northern Hemisphere squares with a summit, 28 December 2026: does "snow lying" match IMS, which is independent of the estimate?

| | 25 km average | Summit estimate (5 cm+) |
| --- | --- | --- |
| Europe | 82% | 88% |
| Western US | 80% | 82% (88% at 1 cm+) |
| All | 93% | 92% (94% at 1 cm+) |

These are for 27 December 2026. A day later the Western US was lower (75% for the average, 86% for the estimate at 1 cm+). Depths have not been checked against mountain stations, and tropical peaks and glaciers are the least reliable.

## Airport reports

`_worker.js` runs on Cloudflare Pages and serves `/api/airports`: the US Aviation Weather Center's file of the latest report from every airport, fetched at most every five minutes. The page keeps the ones where snow is falling and drops any over 90 minutes old. On hosts that can't run it, such as GitHub Pages, the page leaves this part out. To try it locally, run `npx wrangler pages dev .` in this folder.

## The three sections

"On the ground", "Snowing now" and "Forecast" each have their own distance, map and lists (`view` in `app.js` is -1, -2 or a day). The forecast opens on the first day snow is likely at the chosen place.

## Snow in other countries

The answer, the three sections and the main lists are about the visitor's own country. Snow abroad is kept in its own block, "Outside the United Kingdom", with the closest place in each of the five nearest other countries. If there is no snow at home, the answer is the nearest abroad and says so. Borders are Natural Earth's, to about 10 km; a town picked by name brings its own country.

## Safety advice

The site shows where snow is and must not read as an invitation to travel, so keep wording neutral. A warning sits beside every answer, with safety advice for driving and walking lower down. It is general advice, written into `index.html`.

## Old copies in browsers

The domain's Cloudflare settings tell browsers to keep files for four hours. After changing `app.js`, `style.css`, `pages.css` or `analytics.js`, raise the `?v=` number on it in `index.html` and `tools/build_pages.mjs`, then run `node tools/build_pages.mjs`. The data is checked for a newer copy on every visit (`cache: 'no-cache'` in `app.js`).

## Visitor counts

`analytics.js` loads Google Analytics (property "Distance to Snow", `G-0C74CC9GXD`) on snowbyme.neonpyro.co.uk only, and only after a visitor accepts. Keep Enhanced Measurement off in Analytics: its outbound click events would send the Google Maps link, which holds the visitor's rough location.

## Data files

Gzipped bytes, one layer after another. Depths and amounts are stored as `20 × log2(1 + cm)`.

- `snow.bin`: 601 rows (90°N to 60°S) × 1440 columns (from 180°W). Height (÷25 m, 255 = sea), depth, then chance for each day.
- `amounts.bin`: same grid. Middle amount for each day, then high amount for each day.
- `peaks.bin`: one summit per line: grid cell, latitude, longitude, height, average ground height, name. The page reads `summits.bin` and `towns.bin`, which `tools/pack_names.py` makes from this and `places.bin`.
- `tops.bin`: one value per summit, in that order. Depth, then for each day: chance halfway up, chance on top, middle amount, high amount.
- `airports.bin`: code and name of each airport that sends reports.
- `countries.bin`: a line of country codes, then a 0.1° grid from 90N to 60S saying which one each square is in (1 is the first, 0 is none).
- `ratings.bin`: one value per summit, each at three heights (foot, halfway, top). Depth, new snow in three days, mean temperature (°C + 100) and rating now, then rating for each day. A rating byte is score × 16 + kind of snow (`KINDS` in `app.js`).
- `ground.bin`: grids like `snow.bin` for ordinary ground. New snow in three days, mean temperature (°C + 100), rating now, then rating for each day.
- `falling/nowN.bin`: one for each three hours after the `ground` time in `meta.json`: a grid like `snow.bin`'s, then one value per summit. Snowfall in fiftieths of a cm.
- `hourly.bin`: rain and snow through each day in the UK and Ireland, from single forecasts. The layout is at `by_hour` in `tools/update_snow.py`; `hourly` in `meta.json` has the first hour, step length and number of steps of each day.
- `seen.bin`: satellite snow, one bit per 0.05° square, 90°N to the equator.
- `air/nowN.bin`: air temperature at the end of each three hours after the `ground` time, a grid like `snow.bin`'s. `air/dayN.bin`: the low, then the high, of each day. Whole °C + 100, 0 = open sea, each value less the one to its west. Only the file in use is fetched.
- `detail/ROW_COL.bin`: the close-up map, one file for each 10° square with land (row 0 is 90 to 80°N, column 0 is 180 to 170°W; `detail.txt` says which exist). Heights every 2 km, coasts, borders, lakes, rivers and villages. The format is at the top of `tools/build_detail.py`. Used from zoom 6.
- `relief.bin`: average height per 0.1° square, for the hill shading further out.
- `terrain.bin`: highest ground per 0.1° square, ÷35 m.

`tools/build_detail.py` rebuilds `detail/`, `detail.txt` and `relief.bin`. `tools/build_mountains.py` rebuilds `peaks.bin` and `terrain.bin`; after running it, delete `tools/season.npz` and run the update.

## Credits

Contains modified ECMWF open data (CC BY 4.0) and GeoNames data (CC BY 4.0). Satellite snow: US National Ice Center, IMS (NSIDC G02156). Heights: USGS GMTED2010. Outlines: Natural Earth. Map library: Leaflet. Typeface: Archivo. Keep the credit line on the page.

## Adverts

One Google AdSense unit, off until `ADS` at the top of `analytics.js` has the account (`ca-pub-…`) and the unit's number.
It loads only after a visitor accepts, never uses their interests, and sits between the nearest list and "Outside …",
away from the safety advice. AdSense also needs its line in `ads.txt` on the main domain, not on this subdomain.

## Pages for each place

`tools/build_pages.mjs` writes a page for each town and mountain listed at its top (`/near/manchester`, `/on/ben-nevis`), plus
`/places` and `/sitemap.xml`. They are saved in `data/pages/` and `_redirects` gives them their short addresses.
`check_data.py` runs it after each daily refresh. It runs `app.js` itself, so the pages and the map always agree;
`app.js` has to keep its `{ … start(); }` shape. The pages use `analytics.js` too, but it only says "A town page" or
"A mountain page", never which, because the site promises that a visitor's place isn't sent. The link to the map passes the place in
the part of the address after `#`, which `app.js` removes before anything else can read it.
