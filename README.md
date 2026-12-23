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

Open the local URL printed by Vite. Do not expose the development server to
other hosts: the Arena B Vite pin has a [known dev-server advisory](https://github.com/advisories/GHSA-p4f5-76q4-ffq7).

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
