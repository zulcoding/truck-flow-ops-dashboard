import type { ShadowArea, ShadowCamera, ShadowSnapshot, ShadowTrack } from "./shadowSnapshot.ts";

export const SHADOW_RUN = {
  window: "23 Dec 2026 · 19:01–19:11 WIB",
  durationSeconds: 600,
  calibration: "cal-20261223-r1",
  latencyMs: { median: 8.21, p95: 12.31 },
  frameAgeMs: { median: 3.64, p95: 36.25 },
  cpuCores: 1.013,
  gpuMiB: 257,
} as const;

function camera(inferenceFps: number, tracks: ShadowTrack[]): ShadowCamera {
  return {
    decodeFps: 25, inferenceFps, reconnects: 0, health: "ok", tracks,
    // Only the run-wide distributions were supplied. Don't assign them to individual cameras.
    latencyMs: { median: null, p95: null },
    frameAgeMs: { median: null, p95: null },
  };
}

function track(id: string, label: string, confidence: number, x: number, y: number, width: number, height: number): ShadowTrack {
  return { id, label, confidence, bbox: { x, y, width, height } };
}

function area(id: string, camera: ShadowArea["camera"], direction: ShadowArea["direction"], role: ShadowArea["role"], counter: number,
  [x1, y1, x2, y2]: [number, number, number, number]): ShadowArea {
  return { id, camera, direction, role, counter, line: { start: { x: x1, y: y1 }, end: { x: x2, y: y2 } } };
}

// Metrics, crossing totals and camera assignments come from the sustained run.
// Track boxes and line positions are illustrative, not a calibration export.
export const SHADOW_REPLAY: ShadowSnapshot = {
  generatedAt: "2026-12-23T12:11:00Z",
  source: "Sustained substream shadow run",
  cameras: {
    "102": camera(25.01, [track("demo-102-1", "truck_container", 0.93, 0.25, 0.23, 0.25, 0.33)]),
    "202": camera(24.55, [track("demo-202-1", "truck_empty", 0.89, 0.55, 0.38, 0.27, 0.35)]),
    "502": camera(25.00, [track("demo-502-1", "truck_container", 0.86, 0.38, 0.38, 0.25, 0.31)]),
  },
  areas: [
    area("A1", "102", "inbound", "primary", 2, [0.12, 0.69, 0.43, 0.60]), // sar_in/left
    area("A2", "202", "outbound", "primary", 20, [0.43, 0.48, 0.12, 0.57]), // sar_out/left
    area("A3", "202", "inbound", "observer", 17, [0.58, 0.65, 0.90, 0.56]), // sar_out/right
    area("A4", "102", "outbound", "observer", 13, [0.58, 0.64, 0.90, 0.55]), // sar_in/right
  ],
  counters: { in: { primary: 2, observer: 17 }, out: { primary: 20, observer: 13 } },
};
