import assert from "node:assert/strict";
import { test } from "node:test";
import { aggregateCrossings, PTZ_REFERENCE_DEGREES } from "./contract.ts";
import { sampleCrossingWindow } from "./crossingWindow.ts";
import { simulationElapsedMs, toggleSimulationPause } from "./simulationClock.ts";
import { createSyntheticFeed } from "./syntheticFeed.ts";

test("restoring PTZ reference flushes delayed ticks using the angle in effect before the change", () => {
  const feed = createSyntheticFeed(42);
  const initial = { tick: 0, events: feed.history, ptzAngle: PTZ_REFERENCE_DEGREES };
  const moved = sampleCrossingWindow(feed, initial, feed.startMs + 6100, 218);
  const beforeDelay = sampleCrossingWindow(feed, moved, feed.startMs + 10000);
  assert.equal(beforeDelay.tick, 1);

  const restored = sampleCrossingWindow(feed, beforeDelay, feed.startMs + 21000, PTZ_REFERENCE_DEGREES);
  const awake = sampleCrossingWindow(feed, restored, feed.startMs + 21100);
  assert.equal(awake.tick, 4);
  assert.equal(awake.ptzAngle, PTZ_REFERENCE_DEGREES);
  assert.deepEqual(awake.events.slice(feed.history.length).map(event => event.id), ["demo-live-1", "demo-live-3"]);
  assert.equal(aggregateCrossings(awake.events).total, 1286);

  const nextBufferTick = sampleCrossingWindow(feed, awake, feed.startMs + 41600);
  assert.equal(nextBufferTick.events.at(-1)?.id, "demo-live-8");
  assert.equal(nextBufferTick.events.at(-1)?.cameraId, "Buffer PTZ");
});

test("pausing between crossing ticks expires events at the current simulation time", () => {
  const feed = createSyntheticFeed(42);
  const initial = { tick: 0, events: feed.history, ptzAngle: PTZ_REFERENCE_DEGREES };
  const before = sampleCrossingWindow(feed, initial, feed.startMs + 62712);
  assert.equal(before.tick, 12);
  assert.ok(before.events.some(event => event.id === "demo-history-227"));
  assert.equal(aggregateCrossings(before.events).total, 1296);

  const clock = toggleSimulationPause({ elapsedBeforeRunMs: 0, runningSinceMs: 0 }, 64000);
  const paused = sampleCrossingWindow(feed, before, feed.startMs + simulationElapsedMs(clock, 64000));
  assert.equal(paused.tick, before.tick);
  assert.ok(!paused.events.some(event => event.id === "demo-history-227"));
  assert.equal(aggregateCrossings(paused.events).total, 1295);
  assert.equal(simulationElapsedMs(clock, 120000), 64000);
});
