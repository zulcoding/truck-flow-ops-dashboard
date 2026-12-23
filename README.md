# Truck Flow Ops Dashboard

Synthetic-only dashboard demo for truck-flow monitoring at three checkpoints:
In, Out, and Buffer PTZ. All operational metrics, events, alerts, and visuals
are simulated. The `stream://` labels are display-only placeholders; the app
connects to no camera, backend, or external media service.

## Run locally

Use Node.js 22 and npm:

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Vite is pinned to 7.3.8, which fixes
[the dev-server advisory affecting 7.3.7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7).

To check and preview a production build:

```sh
npm run typecheck
npm run build
npm run preview
```

The build produces a self-contained `dist/index.html`. CI runs install,
typecheck, and build on pushes and pull requests; it does not deploy.

**Deploy/publish: HOLD** pending owner approval. See [PLAN.md](PLAN.md) for
future slices.
