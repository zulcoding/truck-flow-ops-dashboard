import assert from "node:assert/strict";
import { test } from "node:test";
import { SHADOW_REPLAY } from "./shadowReplay.ts";
import { isShadowSnapshot, shadowFreshness, SHADOW_STALE_MS } from "./shadowSnapshot.ts";

function sample() {
  return {
    ...structuredClone(SHADOW_REPLAY),
    cameras: {
      ...structuredClone(SHADOW_REPLAY.cameras),
      "102": { ...structuredClone(SHADOW_REPLAY.cameras["102"]), tracks: [...SHADOW_REPLAY.cameras["102"].tracks] },
    },
    areas: [...structuredClone(SHADOW_REPLAY.areas)],
  };
}

test("accepts the replay without inventing per-camera latency or frame age", () => {
  assert.equal(isShadowSnapshot(SHADOW_REPLAY), true);
  assert.deepEqual(SHADOW_REPLAY.counters, { in: { primary: 2, observer: 17 }, out: { primary: 20, observer: 13 } });
  for (const camera of Object.values(SHADOW_REPLAY.cameras)) {
    assert.deepEqual(camera.latencyMs, { median: null, p95: null });
    assert.deepEqual(camera.frameAgeMs, { median: null, p95: null });
  }
});

test("replay areas match SARIn and SAROut assignments; Buffer has tracks only", () => {
  const areasFor = (id: keyof typeof SHADOW_REPLAY.cameras) => SHADOW_REPLAY.areas
    .filter(area => area.camera === id)
    .map(({ id, direction, role, counter }) => ({ id, direction, role, counter }));
  assert.deepEqual(areasFor("102"), [
    { id: "A1", direction: "inbound", role: "primary", counter: 2 },
    { id: "A4", direction: "outbound", role: "observer", counter: 13 },
  ]);
  assert.deepEqual(areasFor("202"), [
    { id: "A2", direction: "outbound", role: "primary", counter: 20 },
    { id: "A3", direction: "inbound", role: "observer", counter: 17 },
  ]);
  assert.deepEqual(areasFor("502"), []);
  assert.ok(SHADOW_REPLAY.cameras["502"].tracks.length > 0);
});

test("A4 outbound observer arrow points down in image coordinates", () => {
  const a4 = SHADOW_REPLAY.areas.find(area => area.id === "A4");
  assert.ok(a4);
  // ShadowDashboard rotates the arrow by line angle + 90 degrees, so the
  // clockwise-perpendicular vector is (-dy, dx). The calibrated A4 forward
  // direction is down (positive image y); the reversed endpoint order gave
  // a negative y component and pointed the arrow up.
  const dx = a4.line.end.x - a4.line.start.x;
  const dy = a4.line.end.y - a4.line.start.y;
  const perpendicular = { x: -dy, y: dx };
  assert.ok(perpendicular.y > 0, `A4 arrow y component must be > 0, got ${perpendicular.y}`);
});

test("rejects invalid timestamps, missing/extra cameras, and wrong area count", () => {
  assert.equal(isShadowSnapshot(null), false);
  assert.equal(isShadowSnapshot([]), false);
  assert.equal(isShadowSnapshot({ ...SHADOW_REPLAY, source: " " }), false);
  for (const generatedAt of ["not a date", "2026-02-30T12:11:00Z", "2026-12-23T24:00:00Z", "2026-12-23T12:11:00"]) {
    assert.equal(isShadowSnapshot({ ...SHADOW_REPLAY, generatedAt }), false);
  }
  assert.equal(isShadowSnapshot({ ...SHADOW_REPLAY, cameras: { "102": SHADOW_REPLAY.cameras["102"] } }), false);
  assert.equal(isShadowSnapshot({ ...SHADOW_REPLAY, cameras: { ...SHADOW_REPLAY.cameras, "999": SHADOW_REPLAY.cameras["102"] } }), false);
  assert.equal(isShadowSnapshot({ ...SHADOW_REPLAY, areas: SHADOW_REPLAY.areas.slice(1) }), false);
  assert.equal(isShadowSnapshot({ ...SHADOW_REPLAY, areas: Array(4) }), false);
});

test("accepts unavailable telemetry as null, and rejects malformed metrics and health", () => {
  const snapshot = sample();
  const camera = snapshot.cameras["102"];
  Object.assign(camera, { health: "degraded", latencyMs: { median: 10, p95: 20 }, frameAgeMs: { median: 0, p95: 0 } });
  assert.equal(isShadowSnapshot(snapshot), true);
  Object.assign(camera, { decodeFps: null, inferenceFps: null, reconnects: null, health: "no-data", tracks: [] });
  assert.equal(isShadowSnapshot(snapshot), true);
  for (const metrics of [
    { decodeFps: -0.1 }, { inferenceFps: Infinity }, { inferenceFps: "25" }, { reconnects: 1.5 }, { health: "unknown" },
    { latencyMs: { median: 5, p95: 4 } }, { frameAgeMs: { median: 3, p95: null } }, { latencyMs: { median: NaN, p95: 5 } },
    { tracks: SHADOW_REPLAY.cameras["102"].tracks }, { health: "ok", tracks: Array(1) },
  ]) {
    assert.equal(isShadowSnapshot({ ...snapshot, cameras: { ...snapshot.cameras, "102": { ...camera, ...metrics } } }), false);
  }
});

test("rejects out-of-frame boxes, invalid confidences, and duplicate IDs", () => {
  const snapshot = sample();
  const tracks = snapshot.cameras["102"].tracks;
  const track = tracks[0];
  tracks[0] = { ...track, bbox: { ...track.bbox, x: 0.99 } };
  assert.equal(isShadowSnapshot(snapshot), false);
  tracks[0] = { ...track, bbox: { ...track.bbox, height: 0 } };
  assert.equal(isShadowSnapshot(snapshot), false);
  tracks[0] = { ...track, confidence: 1.01 };
  assert.equal(isShadowSnapshot(snapshot), false);
  tracks[0] = track;
  tracks.push({ ...track });
  assert.equal(isShadowSnapshot(snapshot), false);
  tracks[1] = snapshot.cameras["202"].tracks[0];
  assert.equal(isShadowSnapshot(snapshot), false);
  tracks.pop();
  snapshot.areas[0].id = snapshot.areas[1].id;
  assert.equal(isShadowSnapshot(snapshot), false);
});

test("rejects malformed area lines, assignments and counts, and inconsistent rollups", () => {
  const area = SHADOW_REPLAY.areas[0];
  for (const edit of [
    { line: { ...area.line, start: { x: -0.01, y: 0 } } }, { line: { ...area.line, start: area.line.end } },
    { role: "secondary" }, { camera: "999" }, { direction: "exit" }, { counter: -1 }, { counter: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.equal(isShadowSnapshot({ ...SHADOW_REPLAY, areas: [{ ...area, ...edit }, ...SHADOW_REPLAY.areas.slice(1)] }), false);
  }
  assert.equal(isShadowSnapshot({ ...SHADOW_REPLAY, counters: { ...SHADOW_REPLAY.counters, in: { primary: 19, observer: 0 } } }), false);
});

test("freshness uses generation time, including boundary, clock skew and fetch failure", () => {
  const at = Date.parse(SHADOW_REPLAY.generatedAt);
  assert.equal(shadowFreshness(SHADOW_REPLAY, at), "fresh");
  assert.equal(shadowFreshness(SHADOW_REPLAY, at + SHADOW_STALE_MS), "fresh");
  assert.equal(shadowFreshness(SHADOW_REPLAY, at + SHADOW_STALE_MS + 1), "stale");
  assert.equal(shadowFreshness(SHADOW_REPLAY, at - 1), "stale");
  assert.equal(shadowFreshness(SHADOW_REPLAY, at + 1, true), "stale");
  assert.equal(shadowFreshness(null, at, true), "no-data");
});
