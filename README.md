# Truck Flow Ops Dashboard

Synthetic-only dashboard demo for truck-flow monitoring at three checkpoints:
In, Out, and Buffer PTZ. All operational metrics, events, alerts, and visuals
are simulated. The `stream://` labels are display-only placeholders; the app
connects to no camera, backend, or external media service.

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

**Deploy/publish: HOLD** pending owner approval. See [PLAN.md](PLAN.md) for
future slices.
