import assert from "node:assert/strict";
import { test } from "node:test";
import { AREA_IDS, CAMERA_IDS, isCrossingEvent, type PtzState } from "./contract.ts";
import { CROSSING_INTERVAL_MS, HEALTH_INTERVAL_MS, createSyntheticFeed } from "./syntheticFeed.ts";
import { DAY_MS, HOUR_MS } from "./wib.ts";

const seed = 42;
const ticks = Array.from({ length: 128 }, (_, index) => index + 1);

test("the same seed reproduces history, crossings, and health independent of call order", () => {
  const sample = (seed: number, order: number[]) => {
    const feed = createSyntheticFeed(seed);
    const samples = order.map(tick => {
      const state: PtzState = tick % 2 ? "reference-valid" : "moved";
      const health = feed.healthAt(tick, state);
      const events = feed.crossingsAt(tick, state);
      return { tick, health, events };
    }).sort((a, b) => a.tick - b.tick);
    return { source: feed.source, history: feed.history, samples };
  };
  const first = sample(seed, ticks);
  assert.equal(first.source, "synthetic");
  assert.deepEqual(first, sample(seed, [...ticks].reverse()));
  const different = sample(seed + 1, ticks);
  assert.notDeepEqual(first.history, different.history);
  assert.notDeepEqual(first.samples, different.samples);
});

test("generated crossings cover every area/direction pair and have unique IDs and valid timestamps", () => {
  const feed = createSyntheticFeed(seed, Date.UTC(2026, 0, 1));
  const live = ticks.flatMap(tick => {
    const events = feed.crossingsAt(tick, "reference-valid");
    assert.equal(events.length, 1);
    assert.equal(events[0].occurredAtMs, feed.startMs + tick * CROSSING_INTERVAL_MS);
    return events;
  });
  for (let index = 0; index < feed.history.length; index++) {
    const previous = feed.history[index - 1];
    const event = feed.history[index];
    assert.ok(event.occurredAtMs >= feed.startMs - DAY_MS && event.occurredAtMs < feed.startMs);
    assert.ok(!previous || previous.occurredAtMs <= event.occurredAtMs);
  }
  const events = [...feed.history, ...live];
  assert.ok(events.every(isCrossingEvent));
  assert.equal(new Set(events.map(event => event.id)).size, events.length);
  assert.equal(new Set(live.map(event => `${event.areaId}/${event.direction}`)).size, 8);
  assert.ok(live.some(event => event.loadClass === "ambiguous"));
});

test("live IDs stay distinct when rejected history leaves gaps in the seed IDs", () => {
  const feed = createSyntheticFeed(seed, 2 * HOUR_MS); // Near the epoch, some seed timestamps are negative.
  assert.ok(feed.history.length > 0 && feed.history.length < createSyntheticFeed(seed).history.length);
  const live = ticks.flatMap(tick => feed.crossingsAt(tick, "reference-valid"));
  assert.equal(live.length, ticks.length);
  const ids = [...feed.history, ...live].map(event => event.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("moved PTZ suppresses its own crossings without changing the fixed cameras", () => {
  const feed = createSyntheticFeed(seed);
  let suppressed = 0;
  for (const tick of ticks) {
    const valid = feed.crossingsAt(tick, "reference-valid");
    const moved = feed.crossingsAt(tick, "moved");
    if (valid.some(event => event.cameraId === "Buffer PTZ")) {
      assert.deepEqual(moved, []);
      suppressed++;
    } else {
      assert.deepEqual(moved, valid);
    }
  }
  assert.ok(suppressed > 0 && suppressed < ticks.length);
});

test("the feed fails closed on invalid runtime inputs", () => {
  const feed = createSyntheticFeed(seed);
  for (const tick of [-1, NaN, 1.5, Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(feed.crossingsAt(tick, "reference-valid"), []);
    assert.throws(() => feed.healthAt(tick, "reference-valid"), RangeError);
  }
  assert.deepEqual(feed.crossingsAt(0, "reference-valid"), []);
  const invalidState = "unknown" as PtzState;
  assert.deepEqual(feed.crossingsAt(1, invalidState), []);
  assert.throws(() => feed.healthAt(0, invalidState), RangeError);
  for (const startMs of [-1, NaN]) assert.throws(() => createSyntheticFeed(seed, startMs), RangeError);
});

test("camera health reports coverage, distinct frame rates, and unknown absolute lag", () => {
  const feed = createSyntheticFeed(seed);
  const valid = feed.healthAt(1, "reference-valid");
  const moved = feed.healthAt(1, "moved");
  assert.equal(valid.atMs, feed.startMs + HEALTH_INTERVAL_MS);
  for (const cameraId of CAMERA_IDS) {
    const camera = valid.cameras[cameraId];
    assert.equal(camera.cameraId, cameraId);
    assert.ok(camera.decodeFps > camera.uniqueInferenceFps && camera.uniqueInferenceFps > 0);
    assert.ok(Number.isSafeInteger(camera.reconnects) && camera.reconnects >= 0);
    assert.equal(camera.latency.absoluteLagMs, null);
    assert.ok(camera.latency.medianMs !== null && camera.latency.p95Ms !== null);
    assert.ok(camera.latency.p95Ms >= camera.latency.medianMs);
    for (const areaId of AREA_IDS) {
      const coverage = camera.coverageByArea[areaId];
      assert.equal(coverage.percent, (coverage.validSamples / coverage.expectedSamples) * 100);
      assert.ok(coverage.percent > 0 && coverage.percent <= 100);
    }
  }
  assert.deepEqual(moved.cameras.In, valid.cameras.In);
  assert.deepEqual(moved.cameras.Out, valid.cameras.Out);
  const buffer = moved.cameras["Buffer PTZ"];
  assert.equal(buffer.ptzState, "moved");
  assert.equal(buffer.state, "no-data");
  assert.ok(buffer.decodeFps > 0);
  assert.equal(buffer.uniqueInferenceFps, 0);
  assert.deepEqual(buffer.latency, { medianMs: null, p95Ms: null, absoluteLagMs: null });
  for (const areaId of AREA_IDS) assert.equal(buffer.coverageByArea[areaId].percent, 0);
});
