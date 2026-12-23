import { aggregateCrossings, isCrossingEvent, type CrossingEvent, type LoadCounts } from "./contract.ts";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const WIB_OFFSET_MS = 7 * HOUR_MS;

export function wibDayStartMs(atMs: number): number {
  return Math.floor((atMs + WIB_OFFSET_MS) / DAY_MS) * DAY_MS - WIB_OFFSET_MS;
}

export function aggregateWibDay(candidates: Iterable<unknown>, atMs: number): LoadCounts[] {
  const midnightMs = wibDayStartMs(atMs);
  const hours = Array.from({ length: 24 }, (): CrossingEvent[] => []);
  for (const candidate of candidates) {
    if (!isCrossingEvent(candidate)) continue;
    const hour = Math.floor((candidate.occurredAtMs - midnightMs) / HOUR_MS);
    if (hour >= 0 && hour < 24) hours[hour].push(candidate);
  }
  return hours.map(bucket => aggregateCrossings(bucket));
}
