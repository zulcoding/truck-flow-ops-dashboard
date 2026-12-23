import { DIRECTIONS, isTimestampMs, type Direction, type HealthState } from "./contract.ts";

export const SHADOW_CAMERAS = { "102": "SARIn", "202": "SAROut", "502": "Buffer" } as const;
export type ShadowCameraId = keyof typeof SHADOW_CAMERAS;
export const SHADOW_CAMERA_IDS = ["102", "202", "502"] as const;
export const SHADOW_ROLES = ["primary", "observer"] as const;
export type ShadowRole = (typeof SHADOW_ROLES)[number];

export type ShadowPercentiles = { median: number | null; p95: number | null };
export type ShadowTrack = {
  id: string;
  label: string;
  confidence: number;
  bbox: { x: number; y: number; width: number; height: number };
};
export type ShadowCamera = {
  decodeFps: number | null;
  inferenceFps: number | null;
  latencyMs: ShadowPercentiles;
  frameAgeMs: ShadowPercentiles;
  reconnects: number | null;
  health: HealthState;
  tracks: readonly ShadowTrack[];
};
type Point = { x: number; y: number };
export type ShadowArea = {
  id: string;
  camera: ShadowCameraId;
  direction: Direction;
  role: ShadowRole;
  // Ordered endpoints; the crossing arrow points along the clockwise perpendicular in image space.
  line: { start: Point; end: Point };
  counter: number;
};
export type ShadowSnapshot = {
  generatedAt: string;
  source: string;
  cameras: Readonly<Record<ShadowCameraId, ShadowCamera>>;
  areas: readonly [ShadowArea, ShadowArea, ShadowArea, ShadowArea];
  counters: Readonly<Record<"in" | "out", Readonly<Record<ShadowRole, number>>>>;
};

const HEALTH_STATES = ["ok", "degraded", "down", "no-data"] satisfies HealthState[];
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const includes = <T>(values: readonly T[], v: unknown): v is T => values.some(value => value === v);
const isLabel = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max && v.trim().length > 0;
const isMagnitude = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isCount = (v: unknown): v is number => isMagnitude(v) && Number.isSafeInteger(v);
const isUnit = (v: unknown): v is number => isMagnitude(v) && v <= 1;
const isPoint = (v: unknown): v is Point => isRecord(v) && isUnit(v.x) && isUnit(v.y);

function isGeneratedAt(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(v)) return false;
  const timestamp = Date.parse(v);
  return isTimestampMs(timestamp) && new Date(timestamp).toISOString() === (v.length === 20 ? v.replace("Z", ".000Z") : v);
}

function isPercentiles(v: unknown): v is ShadowPercentiles {
  return isRecord(v) && (v.median === null && v.p95 === null
    || isMagnitude(v.median) && isMagnitude(v.p95) && v.p95 >= v.median);
}

function isTrack(v: unknown): v is ShadowTrack {
  if (!isRecord(v) || !isLabel(v.id, 48) || !isLabel(v.label, 48) || !isUnit(v.confidence)) return false;
  const { bbox } = v;
  return isRecord(bbox) && isUnit(bbox.x) && isUnit(bbox.y) && isUnit(bbox.width) && isUnit(bbox.height)
    && bbox.width > 0 && bbox.height > 0 && bbox.x + bbox.width <= 1 && bbox.y + bbox.height <= 1;
}

function isCamera(v: unknown): v is ShadowCamera {
  if (!isRecord(v) || !includes(HEALTH_STATES, v.health) || !Array.isArray(v.tracks)) return false;
  return (v.decodeFps === null || isMagnitude(v.decodeFps)) && (v.inferenceFps === null || isMagnitude(v.inferenceFps))
    && isPercentiles(v.latencyMs) && isPercentiles(v.frameAgeMs) && (v.reconnects === null || isCount(v.reconnects))
    && (v.health !== "no-data" || v.tracks.length === 0) && Array.from(v.tracks).every(isTrack);
}

function isArea(v: unknown): v is ShadowArea {
  if (!isRecord(v) || !isLabel(v.id, 48) || !includes(SHADOW_CAMERA_IDS, v.camera) || !includes(DIRECTIONS, v.direction)
    || !includes(SHADOW_ROLES, v.role) || !isCount(v.counter) || !isRecord(v.line)) return false;
  const { start, end } = v.line;
  return isPoint(start) && isPoint(end) && (start.x !== end.x || start.y !== end.y);
}

export function isShadowSnapshot(v: unknown): v is ShadowSnapshot {
  if (!isRecord(v) || !isGeneratedAt(v.generatedAt) || !isLabel(v.source, 120)) return false;
  const { cameras, areas, counters } = v;
  if (!isRecord(cameras) || Object.keys(cameras).length !== SHADOW_CAMERA_IDS.length) return false;
  const trackIds = new Set<string>();
  for (const camera of SHADOW_CAMERA_IDS) {
    const value = cameras[camera];
    if (!Object.prototype.hasOwnProperty.call(cameras, camera) || !isCamera(value)) return false;
    for (const { id } of value.tracks) {
      if (trackIds.has(id)) return false;
      trackIds.add(id);
    }
  }
  if (!Array.isArray(areas) || areas.length !== 4 || !isRecord(counters)) return false;
  const rows: unknown[] = Array.from(areas);
  if (!rows.every(isArea) || new Set(rows.map(area => area.id)).size !== rows.length) return false;
  const sums = { in: { primary: 0, observer: 0 }, out: { primary: 0, observer: 0 } };
  for (const { direction, role, counter } of rows) {
    sums[direction === "inbound" ? "in" : "out"][role] += counter;
  }
  return (["in", "out"] as const).every(direction => {
    const byRole = counters[direction];
    return isRecord(byRole) && SHADOW_ROLES.every(role => isCount(byRole[role]) && byRole[role] === sums[direction][role]);
  });
}

export const SHADOW_STALE_MS = 15_000;
export function shadowFreshness(snapshot: ShadowSnapshot | null, nowMs: number, requestFailed = false): "fresh" | "stale" | "no-data" {
  if (!snapshot) return "no-data";
  const ageMs = nowMs - Date.parse(snapshot.generatedAt);
  return requestFailed || !Number.isFinite(ageMs) || ageMs < 0 || ageMs > SHADOW_STALE_MS ? "stale" : "fresh";
}
