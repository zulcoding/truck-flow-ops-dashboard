# Truck Flow Ops Dashboard

Truck-flow dashboard with a built-in shadow replay and a separate **Synthetic
demo** view. The app never connects to a camera, NVR, RTSP stream, or external
media service. Only an explicitly supplied same-origin shadow JSON URL is
polled.

## Run locally

Use Node.js 22.12+ (latest 22.x recommended) and npm:

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Vite is pinned to 7.3.8, which fixes
[the dev-server advisory affecting 7.3.7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7).

To check and preview a production build:

```sh
npm test
npm run typecheck
npm run build
npm run preview
```

The build produces a self-contained `dist/index.html`. CI runs install, tests,
typecheck, and build on pushes and pull requests; it does not deploy. Tests use
Node’s built-in test runner and TypeScript type stripping, with no added dependencies.

## Synthetic data contract

[`src/data/contract.ts`](src/data/contract.ts) defines four parallel areas; each
allows inbound and outbound crossings. Each area’s primary camera emits its
crossings; observers contribute their own coverage, not extra counts. Counts
are derived from the three load classes: container, empty, and ambiguous.
A moved Buffer PTZ reports `no-data` and emits no crossings until it returns
to reference; previously valid crossings remain counted.

Camera health separates decode FPS from unique inference FPS and reports
reconnects, state, and median/p95 inference latency in milliseconds. Coverage
is the percentage of expected samples usable per camera and area (`null` when
there were no expected samples). Absolute lag is `null` because there is no
synchronized source clock. [`src/data/syntheticFeed.ts`](src/data/syntheticFeed.ts)
replays the same history and snapshots for the same seed, start time, tick,
and PTZ state. The dashboard uses a rolling 24-hour synthetic flow window.

## Shadow camera monitoring

Open the app without a `shadow` query parameter to see **REPLAY / SHADOW** for
102 SARIn, 202 SAROut, and 502 Buffer. Switch to **Synthetic demo** to use the
original simulated dashboard. Camera overlays can be turned off globally or by
area line. The replay is a static snapshot of the 23 Dec 2026, 19:01–19:11 WIB
run (600 s, `cal-20261223-r1`), not video or live monitoring. Track boxes and
line positions are illustrative. Camera assignments are from the run: 102
SARIn has IN primary on the left and OUT observer on the right; 202 SAROut has
OUT primary on the left and IN observer on the right. Buffer 502 had no polygon
or area line and shows tracks only. Latency and frame age in the replay are
run-wide; per-camera values are unavailable (`—`).

**Shadow crossings are not ground truth or production counts.** IN primary (2)
and observer (17) differ materially; the run also showed track fragmentation.
OUT primary (20) and observer (13) are also shown separately, never combined.

### Optional shadow JSON feed

Serve a JSON snapshot from the same origin as the app (for example, locally as
`public/shadow.json` under Vite) and open `/?shadow=/shadow.json`. Relative paths
resolve against the page URL. Only same-origin HTTP(S) is accepted; requests
omit credentials and reject redirects. The app requests an update on entry and
again five seconds after each attempt. A failed request or invalid JSON leaves
last valid data visible, labeled **DEGRADED · STALE**; without a valid snapshot
it shows **DEGRADED · NO DATA**. Snapshots more than 15 seconds old, or dated
ahead of the browser clock, are stale even if polling succeeds. Use a current
UTC `generatedAt` to test fresh telemetry; the example below is historical.

Example JSON (schema: [`src/data/shadowSnapshot.ts`](src/data/shadowSnapshot.ts)):

```json
{
  "generatedAt": "2026-12-23T12:11:00Z",
  "source": "Example shadow feed",
  "cameras": {
    "102": {
      "decodeFps": 25,
      "inferenceFps": 25.01,
      "latencyMs": { "median": null, "p95": null },
      "frameAgeMs": { "median": null, "p95": null },
      "reconnects": 0,
      "health": "ok",
      "tracks": [{ "id": "102-1", "label": "truck_container", "confidence": 0.93, "bbox": { "x": 0.25, "y": 0.23, "width": 0.25, "height": 0.33 } }]
    },
    "202": { "decodeFps": 25, "inferenceFps": 24.55, "latencyMs": { "median": null, "p95": null }, "frameAgeMs": { "median": null, "p95": null }, "reconnects": 0, "health": "ok", "tracks": [] },
    "502": { "decodeFps": null, "inferenceFps": null, "latencyMs": { "median": null, "p95": null }, "frameAgeMs": { "median": null, "p95": null }, "reconnects": null, "health": "no-data", "tracks": [] }
  },
  "areas": [
    { "id": "A1", "camera": "102", "direction": "inbound", "role": "primary", "line": { "start": { "x": 0.12, "y": 0.69 }, "end": { "x": 0.43, "y": 0.6 } }, "counter": 2 },
    { "id": "A2", "camera": "202", "direction": "outbound", "role": "primary", "line": { "start": { "x": 0.43, "y": 0.48 }, "end": { "x": 0.12, "y": 0.57 } }, "counter": 20 },
    { "id": "A3", "camera": "202", "direction": "inbound", "role": "observer", "line": { "start": { "x": 0.58, "y": 0.65 }, "end": { "x": 0.9, "y": 0.56 } }, "counter": 17 },
    { "id": "A4", "camera": "102", "direction": "outbound", "role": "observer", "line": { "start": { "x": 0.58, "y": 0.64 }, "end": { "x": 0.9, "y": 0.55 } }, "counter": 13 }
  ],
  "counters": { "in": { "primary": 2, "observer": 17 }, "out": { "primary": 20, "observer": 13 } }
}
```

- `generatedAt` is UTC ISO 8601 with seconds, optional three-digit milliseconds,
  and `Z`; `source` is a nonblank label of at most 120 characters.
- All three camera IDs and four unique area IDs are required. Track IDs are
  unique across a snapshot (namespace by camera if needed). IDs and track labels
  are nonblank and at most 48 characters. Confidence and geometry are normalized
  to `[0,1]` from the top-left; boxes have positive size and must fit in frame.
  Area endpoints must differ; their order sets the crossing arrow (clockwise
  perpendicular in image coordinates).
- Camera health is `ok`, `degraded`, `down`, or `no-data`. `no-data` carries no
  tracks. Numbers are finite and nonnegative, reconnects and counters are safe
  integers, and p95 is at least the median. Use `null` for unavailable camera
  metrics (both values in a percentile pair); `0` is an actual measurement.
- Direction is `inbound` or `outbound`; role is `primary` or `observer`.
  Each `counters` cell equals the sum of corresponding area counters for the
  same reporting window. Never add observer counts to primary counts.

The OCR service still needs to emit this JSON and, later, synchronized frame
images. Frame transport and OCR-server monitoring setup are outside this slice.

As of 24 Dec 2026, this repository is a replay/contract archive. Any live
monitoring service is operated separately, is not deployed from this
repository, and is not proven to emit this exact schema.

**Deploy/publish: HOLD** pending owner approval. See [PLAN.md](PLAN.md) for
future slices.
