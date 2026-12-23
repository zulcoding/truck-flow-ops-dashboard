import { ptzStateForAngle, type CrossingEvent, type MonitoringFeed } from "./contract.ts";
import { CROSSING_INTERVAL_MS } from "./syntheticFeed.ts";
import { DAY_MS } from "./wib.ts";

export type CrossingWindow = {
  tick: number;
  events: readonly CrossingEvent[];
  ptzAngle: number;
};

export function sampleCrossingWindow(
  feed: MonitoringFeed, previous: CrossingWindow, simulationMs: number, ptzAngle = previous.ptzAngle,
): CrossingWindow {
  const cutoff = simulationMs - DAY_MS;
  const tick = Math.floor((simulationMs - feed.startMs) / CROSSING_INTERVAL_MS);
  const firstTick = Math.max(previous.tick + 1, Math.ceil((cutoff - feed.startMs) / CROSSING_INTERVAL_MS));
  const events = previous.events.filter(event => event.occurredAtMs >= cutoff);
  const unchanged = firstTick > tick && events.length === previous.events.length;

  // Flush pending ticks with the old angle before applying a PTZ change at this sample.
  const ptzState = ptzStateForAngle(previous.ptzAngle);
  for (let next = firstTick; next <= tick; next++) events.push(...feed.crossingsAt(next, ptzState));
  return { tick, events: unchanged ? previous.events : events, ptzAngle };
}
