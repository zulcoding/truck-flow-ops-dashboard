import {
  AREA_IDS, AREAS, CAMERA_IDS, DIRECTIONS, computeCoverage, isCrossingEvent, isTimestampMs,
  type AreaId, type CameraHealthSnapshot, type CameraId, type CrossingCandidate,
  type CrossingEvent, type LoadClass, type MonitoringFeed, type PtzState,
} from "./contract.ts";
import { DAY_MS, HOUR_MS, wibDayStartMs } from "./wib.ts";

export { DAY_MS, HOUR_MS, WIB_OFFSET_MS } from "./wib.ts";
export const CROSSING_INTERVAL_MS = 5200;
export const HEALTH_INTERVAL_MS = 1400;
const DEMO_START_MS = Date.UTC(2026, 11, 23, 7, 22, 8);

// Display labels only; no streams or network resources are opened.
export const SYNTHETIC_STREAM_LABELS = {
  In: "stream://checkpoint-in",
  Out: "stream://checkpoint-out",
  "Buffer PTZ": "stream://buffer-ptz",
} as const satisfies Record<CameraId, string>;

// Small local PRNG for reproducible fixtures, not for security use.
function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), state | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 0x100000000;
  };
}

type Random = ReturnType<typeof seededRandom>;
const pick = <T>(items: readonly T[], random: Random): T => items[Math.floor(random() * items.length)];

function makeCandidate(id: string, plateNumber: number, occurredAtMs: number, areaId: AreaId, loadClass: LoadClass, ptzState: PtzState, random: Random): CrossingCandidate {
  const fields = {
    id, occurredAtMs, areaId, loadClass,
    direction: pick(DIRECTIONS, random),
    confidence: (78 + Math.floor(random() * 21)) / 100,
    plateLabel: `DEMO-${String(plateNumber).padStart(2, "0")}`,
  };
  const cameraId = AREAS[areaId].primary;
  return cameraId === "Buffer PTZ" ? { ...fields, cameraId, ptzState } : { ...fields, cameraId, ptzState: null };
}

// Preserve the demo's day-shaped flow profile and starting counts with actual fixture events.
const HOURLY_WEIGHTS = [12, 8, 6, 9, 17, 27, 46, 69, 90, 102, 94, 83, 63, 74, 93, 81, 86, 69, 54, 41, 31, 23, 17, 13];
const WEIGHTED_HOURS = HOURLY_WEIGHTS.flatMap((weight, hour) => Array<number>(weight).fill(hour));
const BASELINE = {
  In: { container: 312, empty: 148, ambiguous: 0 },
  Out: { container: 289, empty: 162, ambiguous: 0 },
  "Buffer PTZ": { container: 241, empty: 132, ambiguous: 0 },
} as const satisfies Record<CameraId, Record<LoadClass, number>>;
const HEALTH_BASELINE = {
  In: { decodeFps: 24.8, medianMs: 38, bitrateMbps: 6.8, droppedFrames: 3, reconnects: 0 },
  Out: { decodeFps: 23.1, medianMs: 44, bitrateMbps: 5.1, droppedFrames: 14, reconnects: 2 },
  "Buffer PTZ": { decodeFps: 21.4, medianMs: 49, bitrateMbps: 5.9, droppedFrames: 5, reconnects: 1 },
} as const;

function createHistory(startMs: number, random: Random): CrossingEvent[] {
  const candidates: CrossingCandidate[] = [];
  const midnightMs = wibDayStartMs(startMs);
  for (const cameraId of CAMERA_IDS) {
    const areas = AREA_IDS.filter(areaId => AREAS[areaId].primary === cameraId);
    for (const loadClass of ["container", "empty"] as const) {
      for (let i = 0; i < BASELINE[cameraId][loadClass]; i++) {
        const timestamp = midnightMs + pick(WEIGHTED_HOURS, random) * HOUR_MS + Math.floor(random() * HOUR_MS);
        const occurredAtMs = timestamp >= startMs ? timestamp - DAY_MS : timestamp;
        const number = candidates.length + 1;
        candidates.push(makeCandidate(`demo-history-${number}`, number, occurredAtMs, pick(areas, random), loadClass, "reference-valid", random));
      }
    }
  }
  return candidates.filter(isCrossingEvent).sort((a, b) => a.occurredAtMs - b.occurredAtMs);
}

function isPtzState(value: unknown): value is PtzState {
  return value === "reference-valid" || value === "moved";
}

export function createSyntheticFeed(seed: number, startMs = DEMO_START_MS): MonitoringFeed & { readonly source: "synthetic" } {
  if (!isTimestampMs(startMs)) throw new RangeError("Invalid synthetic feed start timestamp");
  const history = createHistory(startMs, seededRandom(seed));
  return {
    source: "synthetic",
    startMs,
    history,
    crossingsAt(tick, ptzState) {
      if (!Number.isSafeInteger(tick) || tick < 1 || !isPtzState(ptzState)) return [];
      const random = seededRandom(seed ^ Math.imul(tick, 0x9e3779b1));
      const areaId = pick(AREA_IDS, random);
      const roll = random();
      const candidate = makeCandidate(`demo-live-${tick}`, history.length + tick, startMs + tick * CROSSING_INTERVAL_MS,
        areaId, roll < 0.05 ? "ambiguous" : roll < 0.58 ? "container" : "empty", ptzState, random);
      return isCrossingEvent(candidate) ? [candidate] : [];
    },
    healthAt(tick, ptzState) {
      if (!Number.isSafeInteger(tick) || tick < 0 || !isPtzState(ptzState)) throw new RangeError("Invalid synthetic health input");
      const atMs = startMs + tick * HEALTH_INTERVAL_MS;
      if (!isTimestampMs(atMs)) throw new RangeError("Invalid synthetic health timestamp");
      const random = seededRandom(seed ^ Math.imul(tick, 0x85ebca6b) ^ 0x1b873593);
      const sample = (cameraId: CameraId, noData = false) => {
        const nominal = HEALTH_BASELINE[cameraId];
        const variation = (range: number) => tick === 0 ? 0 : (random() - 0.5) * range;
        const decodeFps = nominal.decodeFps + variation(2.4);
        const medianMs = Math.round(nominal.medianMs + variation(8));
        const p95Ms = medianMs + 14 + Math.round(variation(8));
        const coverage = () => {
          const usable = 90 + Math.floor(random() * 11);
          return computeCoverage(noData ? 0 : usable, 100);
        };
        const uniqueInferenceFps = decodeFps - 3 - random() * 2;
        return {
          decodeFps,
          uniqueInferenceFps: noData ? 0 : uniqueInferenceFps,
          reconnects: nominal.reconnects,
          bitrateMbps: nominal.bitrateMbps + variation(0.8),
          droppedFrames: nominal.droppedFrames + Math.round(variation(4)),
          latency: { medianMs: noData ? null : medianMs, p95Ms: noData ? null : p95Ms, absoluteLagMs: null },
          coverageByArea: { 1: coverage(), 2: coverage(), 3: coverage(), 4: coverage() },
        };
      };
      const bufferMetrics = sample("Buffer PTZ", ptzState === "moved");
      const buffer: CameraHealthSnapshot["cameras"]["Buffer PTZ"] = ptzState === "moved"
        ? { ...bufferMetrics, cameraId: "Buffer PTZ", ptzState, state: "no-data" }
        : { ...bufferMetrics, cameraId: "Buffer PTZ", ptzState, state: "ok" };
      return {
        atMs,
        cameras: {
          In: { ...sample("In"), cameraId: "In", ptzState: null, state: "ok" },
          Out: { ...sample("Out"), cameraId: "Out", ptzState: null, state: "degraded" },
          "Buffer PTZ": buffer,
        },
      };
    },
  };
}
