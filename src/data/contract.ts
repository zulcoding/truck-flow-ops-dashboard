export const CAMERA_IDS = ["In", "Out", "Buffer PTZ"] as const;
export type CameraId = (typeof CAMERA_IDS)[number];
export const AREA_IDS = [1, 2, 3, 4] as const;
export type AreaId = (typeof AREA_IDS)[number];
export const DIRECTIONS = ["inbound", "outbound"] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const LOAD_CLASSES = ["container", "empty", "ambiguous"] as const;
export type LoadClass = (typeof LOAD_CLASSES)[number];

// The synthetic site has four shared parallel areas. Each accepts both directions.
export const AREAS = {
  1: { primary: "In", observers: ["Out", "Buffer PTZ"] },
  2: { primary: "Out", observers: ["In", "Buffer PTZ"] },
  3: { primary: "Buffer PTZ", observers: ["In", "Out"] },
  4: { primary: "In", observers: ["Out", "Buffer PTZ"] },
} as const satisfies Record<AreaId, { primary: CameraId; observers: readonly CameraId[] }>;

export type PtzState = "reference-valid" | "moved";
export const PTZ_REFERENCE_DEGREES = 142;
export const PTZ_TOLERANCE_DEGREES = 3;
export function ptzStateForAngle(angle: number): PtzState {
  return Number.isFinite(angle) && Math.abs(angle - PTZ_REFERENCE_DEGREES) <= PTZ_TOLERANCE_DEGREES
    ? "reference-valid" : "moved";
}

type FixedView = { cameraId: Exclude<CameraId, "Buffer PTZ">; ptzState: null };
type PtzView<State extends PtzState> = { cameraId: "Buffer PTZ"; ptzState: State };

type CrossingFields = {
  id: string;
  occurredAtMs: number;
  areaId: AreaId;
  direction: Direction;
  loadClass: LoadClass;
  confidence: number;
  plateLabel: string;
};

export type CrossingEvent = CrossingFields & (FixedView | PtzView<"reference-valid">);
export type CrossingCandidate = CrossingEvent | (CrossingFields & PtzView<"moved">);

function includes<T>(values: readonly T[], value: unknown): value is T {
  return values.some(candidate => candidate === value);
}

function isNonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isTimestampMs(value: unknown): value is number {
  return isNonnegativeInteger(value) && value <= 8.64e15;
}

// Only the area's primary emits a canonical crossing; observer views cannot double count it.
export function isCrossingEvent(value: unknown): value is CrossingEvent {
  if (!value || typeof value !== "object") return false;
  const { id, occurredAtMs, areaId, direction, loadClass, confidence, plateLabel, cameraId, ptzState } = value as Record<string, unknown>;
  return includes(AREA_IDS, areaId) && includes(DIRECTIONS, direction) && includes(LOAD_CLASSES, loadClass)
    && cameraId === AREAS[areaId].primary && ptzState === (cameraId === "Buffer PTZ" ? "reference-valid" : null)
    && typeof id === "string" && id.length > 0 && typeof plateLabel === "string"
    && isTimestampMs(occurredAtMs)
    && typeof confidence === "number" && confidence >= 0 && confidence <= 1;
}

export type LoadCounts = Readonly<Record<LoadClass, number> & { total: number }>;

export function aggregateCrossings(candidates: Iterable<unknown>): LoadCounts {
  const counts = { container: 0, empty: 0, ambiguous: 0 };
  for (const candidate of candidates) {
    if (isCrossingEvent(candidate)) counts[candidate.loadClass]++;
  }
  return { ...counts, total: counts.container + counts.empty + counts.ambiguous };
}

export type Coverage = { validSamples: number; expectedSamples: number; percent: number | null };

// Coverage is usable observation opportunities / expected opportunities for a camera/area window.
// No opportunities (null) is distinct from an observed window with none usable (0%).
export function computeCoverage(validSamples: number, expectedSamples: number): Coverage {
  if (!isNonnegativeInteger(validSamples) || !isNonnegativeInteger(expectedSamples) || validSamples > expectedSamples) {
    throw new RangeError("Expected nonnegative integer sample counts with valid <= expected");
  }
  return { validSamples, expectedSamples, percent: expectedSamples === 0 ? null : validSamples / expectedSamples * 100 };
}

export type Latency = {
  medianMs: number | null;
  p95Ms: number | null;
  absoluteLagMs: number | null; // End-to-end lag is unknown without synchronized source timestamps.
};
export type HealthState = "ok" | "degraded" | "down" | "no-data";

type HealthMetrics = {
  decodeFps: number;
  uniqueInferenceFps: number;
  reconnects: number;
  bitrateMbps: number;
  droppedFrames: number;
  latency: Latency;
  coverageByArea: Readonly<Record<AreaId, Coverage>>;
};

type HealthFor<Id extends CameraId> = HealthMetrics & { cameraId: Id } & (Id extends "Buffer PTZ"
  ? { ptzState: "reference-valid"; state: HealthState } | { ptzState: "moved"; state: "no-data" }
  : { ptzState: null; state: HealthState });

export type CameraHealthSnapshot = {
  atMs: number;
  cameras: { readonly [Id in CameraId]: HealthFor<Id> };
};

export interface MonitoringFeed {
  readonly startMs: number;
  readonly history: readonly CrossingEvent[];
  // Crossings start at tick 1 (after history); health tick 0 is the initial snapshot.
  crossingsAt(tick: number, ptzState: PtzState): readonly CrossingEvent[];
  healthAt(tick: number, ptzState: PtzState): CameraHealthSnapshot;
}
