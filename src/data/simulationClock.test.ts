import assert from "node:assert/strict";
import { test } from "node:test";
import { simulationElapsedMs, toggleSimulationPause, type SimulationClock } from "./simulationClock.ts";
import { CROSSING_INTERVAL_MS, HEALTH_INTERVAL_MS, createSyntheticFeed } from "./syntheticFeed.ts";

test("simulation time excludes multiple pauses and retains partial tick progress", () => {
  let clock: SimulationClock = { elapsedBeforeRunMs: 0, runningSinceMs: 100 };
  clock = toggleSimulationPause(clock, 4100); // 4000 ms running
  assert.equal(simulationElapsedMs(clock, 24100), 4000);
  clock = toggleSimulationPause(clock, 24100);
  assert.equal(simulationElapsedMs(clock, 24100), 4000);
  clock = toggleSimulationPause(clock, 24800); // 4700 ms running
  assert.equal(simulationElapsedMs(clock, 54800), 4700);
  clock = toggleSimulationPause(clock, 54800);
  assert.equal(simulationElapsedMs(clock, 55299), CROSSING_INTERVAL_MS - 1);
  const elapsedMs = simulationElapsedMs(clock, 55300);
  assert.equal(elapsedMs, 55300 - 100 - 20000 - 30000);

  const feed = createSyntheticFeed(42);
  const crossingTick = Math.floor(elapsedMs / CROSSING_INTERVAL_MS);
  const healthTick = Math.floor(elapsedMs / HEALTH_INTERVAL_MS);
  assert.equal(feed.crossingsAt(crossingTick, "reference-valid")[0].occurredAtMs, feed.startMs + elapsedMs);
  assert.equal(feed.healthAt(healthTick, "reference-valid").atMs, feed.startMs + 3 * HEALTH_INTERVAL_MS);
});
