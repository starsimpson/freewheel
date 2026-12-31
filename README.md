# freewheel

A bicycle spoke length calculator with crisp, to-scale diagrams — verify the dish
and the lacing **before** you cut. In the spirit of [*Freespoke*](https://kstoerz.com/freespoke/).

It's a static site: all calculations run in your browser. The optional sign-in syncs your
bench through Supabase; nothing else is sent anywhere.

## Features

- Spoke length per side from the standard triangle
  `L = √(R² + r² + f² − 2·R·r·cos θ) − ½·hole`.
- A **to-scale dish cross-section** showing the bracing triangle and flange offsets.
- A **lacing overview** per flange (full crossing pattern).
- A **zoomed hub detail** per flange that draws the spoke heads (head-in / head-out)
  so you can *see* whether a head fouls its crossing neighbour.
- **Head clearance**: the gap to the head each spoke passes on its own face of the flange,
  `g − ½·head − ½·elbow gauge`.
- Radial to 5×, crow's foot, 2:1 (either side, both lacings) and straight-pull.
- Asymmetric and offset-drilled rims, with a flip control.
- **Order lengths**: nearest mm, and the 2 mm stock lengths either side.
- Derived numbers: bracing angle, tension distribution, flange exit, wrap and total rim angles.
- Refuses builds that can't exist instead of printing a length for them.
- Shareable permalinks — the full wheel spec lives in the URL hash.

## Develop locally

Serve the folder (the Rims and Hubs pages need http):

```sh
python3 -m http.server 8770
# then visit http://localhost:8770/
```

The spoke math lives in `spokecalc.js` (no DOM, shared by the page and the tests).
Run the test suite: published examples, a cross-check against wheels built hole by hole
from 3-D coordinates, and the bench merge rules:

```sh
npm test
```

## Deploy

Configured for [Render](https://render.com) as a static site via `render.yaml`.
In the Render dashboard: **New → Blueprint**, point it at this repo, and it will pick
up the blueprint automatically. Any static host (GitHub Pages, Netlify, Cloudflare
Pages) works too — just publish the repo root.
