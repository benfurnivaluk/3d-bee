# Shire horse 3D anatomy

An interactive anatomy of a black Shire mare with four white feet: hair, muscles, skeleton, tendons, organs, vessels, nerves and hooves.

- `web/` is the finished page. Serve the folder with any static server and open `index.html`; it loads three.js 0.147 from jsDelivr.
- `build/` holds the shapes, written as distance fields. `npm install && node build/bake.mjs && node build/hair.mjs` rebuilds `web/data-*.js` and `web/rig.js`. Bakes are cached per part in `build/.cache`.
- `build/gait.mjs` solves the walk. Run it alone to print the joint angles and the hoof error.
- `build/shot.cjs` renders test pictures and needs Playwright and `npm install --no-save three@0.147.0`.

It is a teaching model whose shapes are estimated by eye. It is not for veterinary use.
