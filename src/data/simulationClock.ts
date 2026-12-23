export type SimulationClock = {
  elapsedBeforeRunMs: number;
  runningSinceMs: number | null;
};

export function simulationElapsedMs(clock: SimulationClock, nowMs: number): number {
  return clock.elapsedBeforeRunMs + (clock.runningSinceMs === null ? 0 : nowMs - clock.runningSinceMs);
}

export function toggleSimulationPause(clock: SimulationClock, nowMs: number): SimulationClock {
  return {
    elapsedBeforeRunMs: simulationElapsedMs(clock, nowMs),
    runningSinceMs: clock.runningSinceMs === null ? nowMs : null,
  };
}
