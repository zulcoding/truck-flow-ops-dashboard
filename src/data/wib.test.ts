import assert from "node:assert/strict";
import { test } from "node:test";
import type { CrossingEvent } from "./contract.ts";
import { aggregateWibDay, DAY_MS } from "./wib.ts";

const crossing = (occurredAtMs: number, loadClass: CrossingEvent["loadClass"]): CrossingEvent => ({
  id: `test-${occurredAtMs}`, occurredAtMs, areaId: 1, cameraId: "In", ptzState: null,
  direction: "inbound", loadClass, confidence: 1, plateLabel: "DEMO-01",
});

test("hourly buckets exclude the same WIB hour on other calendar days", () => {
  const today = Date.UTC(2026, 0, 1, 3); // 10:00 WIB
  const hours = aggregateWibDay([
    crossing(today - DAY_MS, "container"), crossing(today, "empty"), crossing(today + DAY_MS, "ambiguous"),
  ], today);
  assert.equal(hours.length, 24);
  assert.deepEqual(hours[10], { container: 0, empty: 1, ambiguous: 0, total: 1 });
  assert.equal(hours.reduce((total, hour) => total + hour.total, 0), 1);
});

test("the chart switches days at midnight WIB rather than midnight UTC", () => {
  const midnight = Date.UTC(2026, 0, 1, 17); // Jan 2, 00:00 WIB
  const events = [crossing(midnight - 1, "container"), crossing(midnight, "ambiguous")];
  const before = aggregateWibDay(events, midnight - 1);
  const after = aggregateWibDay(events, midnight);
  assert.equal(before[23].container, 1);
  assert.equal(before[0].total, 0);
  assert.equal(after[23].total, 0);
  assert.equal(after[0].ambiguous, 1);
});
