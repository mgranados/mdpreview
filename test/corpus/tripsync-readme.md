# tripsync

**Board a live Calderport train and ride it through a 3D Calderport.** Pick a train on the map and the camera follows it along its route through a 3D city.

Status: **running locally.** Real Harborline geometry, a full-Calderport 3D city (OpenCityMap buildings + the Calder + a streets underlay + projected blob shadows, cool-blue palette), a cinematic 4-beat board-and-follow camera, and a small fleet of two-way trains you can click to board. Live arrival data and a hosted deploy come next.

## The idea in one line
Calderport Transit exposes no live train GPS, so we **reconstruct** positions from two free [Open Transit API](https://transit.example.com/open-data/unified-api) feeds — the line's route geometry (`/Line/{id}/Route/Sequence/{dir}` → `lineStrings`) and live arrival predictions (`/Line/{id}/Arrivals` → `vehicleId` + `timeToStation`) — and slide each train along its route, interpolated smoothly. Proven by Dana Whitfield's [live transit map](https://git.example.com/dwhitfield/city-live-map).

## Architecture
- **`packages/worker`** — Larkspur Worker fronting Calderport Transit (one key, never the browser); caches route geometry; reconstructs train states. Later: a StateCell holds live state + fans it out over WebSocket.
- **`packages/web`** — Emberpack + Atlas3D. 3D city + glowing lines + moving trains + a board/follow camera.

## Run
```sh
npm install
npm run dev      # worker on :8787, web on :5173 (proxied)
```
Open http://localhost:5173. A Calderport Transit key isn't required to start (anonymous works at a low rate limit); for higher limits get a free key at https://developer.calderport-transit.example.com and `cd packages/worker && skyctl secret put TRANSIT_API_KEY`.

## Roadmap

Done: project scaffold ✅ · real Harborline geometry ✅ · **the movie** —
cinematic board & follow + mouse-look + click-to-board fleet ✅ *(local)*.

Next: live reconstruction from real arrivals · shared state + WebSocket fan-out ·
the whole network · a hosted deploy.

The cinematic ride was built first on a deterministic demo fleet; the same
multi-train structure is what live data will feed.

**It must feel like a film:** establishing drift over the city → pick a moving train → slow pull-back → eased descent into a cinematic chase, with mouse look-around. A product-keynote flythrough × game chase-cam × drone shot.

Reuses patterns from **cascade** (Atlas3D 3D city), **railtime** (Calderport Transit), **beacon/roomchat** (StateCell).

## Data / credits
- Train routes & arrivals: [Calderport Open Transit API](https://transit.example.com/open-data/unified-api).
- Building footprints © **OpenCityMap** contributors, **OCDL 1.0** — baked at build time via `npm run build:buildings` (AtlasQuery; the corridor is fixed, so it's never on the request path).
- Calderport boundary/districts ported from cascade.
