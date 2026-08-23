[1;38;5;117mtripsync[0m
[38;5;60m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━[0m

[1mBoard a live Calderport train and ride it through a 3D Calderport.[0m Pick a train
on the map and the camera follows it along its route through a 3D city.

Status: [1mrunning locally.[0m Real Harborline geometry, a full-Calderport 3D city
(OpenCityMap buildings + the Calder + a streets underlay + projected blob
shadows, cool-blue palette), a cinematic 4-beat board-and-follow camera, and a
small fleet of two-way trains you can click to board. Live arrival data and a
hosted deploy come next.

[1;38;5;153mThe idea in one line[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Calderport Transit exposes no live train GPS, so we [1mreconstruct[0m positions from
two free ]8;;https://transit.example.com/open-data/unified-api\[4;38;5;75mOpen Transit API[0m]8;;\ feeds — the line's route geometry
([38;5;210;48;5;236m/Line/{id}/Route/Sequence/{dir}[0m → [38;5;210;48;5;236mlineStrings[0m) and live arrival predictions
([38;5;210;48;5;236m/Line/{id}/Arrivals[0m → [38;5;210;48;5;236mvehicleId[0m + [38;5;210;48;5;236mtimeToStation[0m) — and slide each train along
its route, interpolated smoothly. Proven by Dana Whitfield's ]8;;https://git.example.com/dwhitfield/city-live-map\[4;38;5;75mlive transit map[0m]8;;\.

[1;38;5;153mArchitecture[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;75m• [0m[1;38;5;210;48;5;236mpackages/worker[0m — Larkspur Worker fronting Calderport Transit (one key, never
  the browser); caches route geometry; reconstructs train states. Later: a
  StateCell holds live state + fans it out over WebSocket.
[38;5;75m• [0m[1;38;5;210;48;5;236mpackages/web[0m — Emberpack + Atlas3D. 3D city + glowing lines + moving trains +
  a board/follow camera.

[1;38;5;153mRun[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m npm install                                                                    [0m
[38;5;252;48;5;235m npm run dev      # worker on :8787, web on :5173 (proxied)                     [0m

Open ]8;;http://localhost:5173\[4;38;5;75mhttp://localhost:5173[0m]8;;\. A Calderport Transit key isn't required to start
(anonymous works at a low rate limit); for higher limits get a free key at
]8;;https://developer.calderport-transit.example.com\[4;38;5;75mhttps://developer.calderport-transit.example.com[0m]8;;\ and
[38;5;210;48;5;236mcd packages/worker && skyctl secret put TRANSIT_API_KEY[0m.

[1;38;5;153mRoadmap[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Done: project scaffold ✅ · real Harborline geometry ✅ · [1mthe movie[0m — cinematic
board & follow + mouse-look + click-to-board fleet ✅ [3m(local)[0m.

Next: live reconstruction from real arrivals · shared state + WebSocket fan-out
· the whole network · a hosted deploy.

The cinematic ride was built first on a deterministic demo fleet; the same
multi-train structure is what live data will feed.

[1mIt must feel like a film:[0m establishing drift over the city → pick a moving train
→ slow pull-back → eased descent into a cinematic chase, with mouse look-around.
A product-keynote flythrough × game chase-cam × drone shot.

Reuses patterns from [1mcascade[0m (Atlas3D 3D city), [1mrailtime[0m (Calderport Transit),
[1mbeacon/roomchat[0m (StateCell).

[1;38;5;153mData / credits[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;75m• [0mTrain routes & arrivals: ]8;;https://transit.example.com/open-data/unified-api\[4;38;5;75mCalderport Open Transit API[0m]8;;\.
[38;5;75m• [0mBuilding footprints © [1mOpenCityMap[0m contributors, [1mOCDL 1.0[0m — baked at build time
  via [38;5;210;48;5;236mnpm run build:buildings[0m (AtlasQuery; the corridor is fixed, so it's never
  on the request path).
[38;5;75m• [0mCalderport boundary/districts ported from cascade.
