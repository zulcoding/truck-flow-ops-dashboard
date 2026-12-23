import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AREA_IDS, AREAS, CAMERA_IDS, DIRECTIONS, PTZ_REFERENCE_DEGREES, PTZ_TOLERANCE_DEGREES,
  aggregateCrossings, computeCoverage, isCrossingEvent, ptzStateForAngle,
  type CrossingCandidate, type CrossingEvent,
} from "./contract.ts";

const container: CrossingEvent = {
  id: "test-1", occurredAtMs: 1000, areaId: 1, cameraId: "In", ptzState: null,
  direction: "inbound", loadClass: "container", confidence: 0.94, plateLabel: "DEMO-01",
};
const buffer: CrossingEvent = {
  ...container, id: "test-2", areaId: 3, cameraId: "Buffer PTZ", ptzState: "reference-valid",
};

test("crossing aggregation derives the total from all three load classes", () => {
  const totals = aggregateCrossings([
    container, { ...buffer, loadClass: "empty" },
    { ...container, id: "test-3", direction: "outbound", loadClass: "ambiguous" },
    { ...buffer, id: "test-4" },
  ]);
  assert.deepEqual(totals, { container: 2, empty: 1, ambiguous: 1, total: 4 });
  assert.equal(totals.total, totals.container + totals.empty + totals.ambiguous);
  assert.deepEqual(aggregateCrossings([]), { container: 0, empty: 0, ambiguous: 0, total: 0 });
});

test("a moved PTZ candidate never counts, but a valid historical crossing still does", () => {
  const moved: CrossingCandidate = { ...buffer, id: "test-moved", ptzState: "moved" };
  assert.equal(isCrossingEvent(moved), false);
  assert.deepEqual(aggregateCrossings([container, buffer, moved]), { container: 2, empty: 0, ambiguous: 0, total: 2 });
  assert.equal(aggregateCrossings([moved]).total, 0);
});

test("the PTZ reference tolerance is inclusive on both sides", () => {
  for (const sign of [-1, 1]) {
    assert.equal(ptzStateForAngle(PTZ_REFERENCE_DEGREES + sign * PTZ_TOLERANCE_DEGREES), "reference-valid");
    assert.equal(ptzStateForAngle(PTZ_REFERENCE_DEGREES + sign * (PTZ_TOLERANCE_DEGREES + 1)), "moved");
  }
});

test("coverage distinguishes partial, complete, absent, and unmeasured observations", () => {
  assert.deepEqual(computeCoverage(3, 8), { validSamples: 3, expectedSamples: 8, percent: 37.5 });
  assert.equal(computeCoverage(8, 8).percent, 100);
  assert.equal(computeCoverage(0, 8).percent, 0);
  assert.equal(computeCoverage(0, 0).percent, null);
  for (const [valid, expected] of [[-1, 8], [8, 3], [0, -1], [1, 2.5], [NaN, 8], [1, NaN], [1, Infinity]]) {
    assert.throws(() => computeCoverage(valid, expected), RangeError);
  }
});

test("all four areas accept both directions from their primary, not their observers", () => {
  assert.equal(AREA_IDS.length, 4);
  assert.equal(CAMERA_IDS.length, 3);
  for (const areaId of AREA_IDS) {
    const { primary, observers } = AREAS[areaId];
    assert.deepEqual(new Set([primary, ...observers]), new Set(CAMERA_IDS));
    assert.equal(observers.length, 2);
    for (const direction of DIRECTIONS) {
      assert.equal(isCrossingEvent({
        ...container, areaId, direction, cameraId: primary, ptzState: primary === "Buffer PTZ" ? "reference-valid" : null,
      }), true);
      for (const cameraId of observers) {
        assert.equal(isCrossingEvent({
          ...container, areaId, direction, cameraId, ptzState: cameraId === "Buffer PTZ" ? "reference-valid" : null,
        }), false);
      }
    }
  }
});

test("runtime validation rejects malformed crossings and excludes them from totals", () => {
  const malformed = [
    null, {}, { ...container, areaId: 5 }, { ...container, areaId: "1" },
    { ...container, direction: "MOVE" }, { ...container, direction: undefined },
    { ...container, loadClass: "unknown" }, { ...container, confidence: 1.1 },
    { ...container, occurredAtMs: Infinity }, { ...container, occurredAtMs: NaN },
    { ...container, occurredAtMs: -1 }, { ...container, occurredAtMs: "1000" },
    { ...buffer, ptzState: null }, { ...buffer, ptzState: "unknown" },
    { ...container, ptzState: "reference-valid" },
  ];
  for (const invalid of malformed) assert.equal(isCrossingEvent(invalid), false);
  assert.deepEqual(aggregateCrossings([container, ...malformed]), { container: 1, empty: 0, ambiguous: 0, total: 1 });
});

test("non-numeric PTZ angles cannot validate the reference", () => {
  for (const angle of [NaN, Infinity, "142" as unknown as number]) assert.equal(ptzStateForAngle(angle), "moved");
});
