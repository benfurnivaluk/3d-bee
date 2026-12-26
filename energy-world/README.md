# World energy in 3D

A full-screen, interactive 3D explorer of how the world's energy is produced and sourced. It is separate from the bee explorer: plain HTML and JavaScript modules, no build step.

- **Orbit:** a night-side Earth lit by 13,586 real power plants, with a ring showing the energy mix. Pick a source, a country or a year.
- **Inside:** nine animated cutaway power stations, each with a guided tour.

## Run it

```bash
npx serve energy-world      # any static server works; opening the file directly does not
```

three.js r180 is included in `js/three` with its import paths made relative. Only the typeface loads from outside (Google Fonts). `#solar` links to a source in orbit, `#inside-solar` to its power station.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | Interface, styles, source notes |
| `js/main.js` | Loading, rendering, camera, navigation |
| `js/globe.js` | Earth, plants, borders, fuel routes, mix ring |
| `js/scenes.js` | The nine power stations and their tour text |
| `js/kit.js` | Shared materials, particles, turbines, skies |
| `js/content.js` | Source names, colours, carbon figures, routes |
| `js/sound.js` | Optional synthesised sound |

## Data

| File | Source |
| --- | --- |
| `data/mix.json` | Our World in Data (Ember; Energy Institute), electricity by source, 1985 to 2025 |
| `data/plants.csv` | WRI Global Power Plant Database v1.3 (2021), CC BY 4.0, small plants removed |
| `data/borders.json` | Natural Earth 1:50m through `world-atlas` |
| `data/*.jpg` | NASA Blue Marble, Black Marble and topography, resized from the `three-globe` package |

The plant database stops in 2021, so newer solar and wind farms are missing from the globe. The percentages use 2025 data.
