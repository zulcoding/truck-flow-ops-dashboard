import { useEffect, useState } from "react";
import { Activity, Camera, ScanLine } from "lucide-react";
import { fetchShadowSnapshot, resolveShadowUrl, SHADOW_POLL_MS } from "./data/shadowPolling.ts";
import { SHADOW_REPLAY, SHADOW_RUN } from "./data/shadowReplay.ts";
import {
  SHADOW_CAMERAS, SHADOW_CAMERA_IDS, SHADOW_ROLES, shadowFreshness,
  type ShadowArea, type ShadowCamera, type ShadowCameraId, type ShadowPercentiles, type ShadowSnapshot,
} from "./data/shadowSnapshot.ts";

const panel = "rounded-lg border border-[#24352b] bg-[#0b100d]";
const directions = { inbound: "IN", outbound: "OUT" } as const;
const wib = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "medium" });
const percentiles = ({ median, p95 }: ShadowPercentiles) => median === null ? "—" : `${median} / ${p95} ms`;
const shorten = (value: string, length: number) => value.length > length ? `${value.slice(0, length - 1)}…` : value;

function CameraOverlay({ tracks, areas }: { tracks: ShadowCamera["tracks"]; areas: readonly ShadowArea[] }) {
  return (
    <svg viewBox="0 0 480 270" className="absolute inset-0 h-full w-full" aria-hidden="true">
      {areas.map(({ id, line, direction, role, counter }) => {
        const x1 = line.start.x * 480, x2 = line.end.x * 480;
        const y1 = line.start.y * 270, y2 = line.end.y * 270;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        // A perpendicular arrow shows crossing direction, not travel along the line.
        const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI + 90;
        const color = direction === "inbound" ? "#bef264" : "#fcd34d";
        const label = `${shorten(id, 12)} · ${directions[direction]} · ${counter}`;
        const tx = Math.max(8, Math.min(mx + 12, 472 - label.length * 7.4));
        const ty = my > 225 ? my - 20 : my + 30;
        return (
          <g key={id}>
            <g stroke={color} strokeWidth="2.5" fill="none">
              <line x1={x1} y1={y1} x2={x2} y2={y2} strokeDasharray={role === "observer" ? "6 5" : undefined} />
              <path transform={`translate(${mx},${my}) rotate(${angle})`} d="M -12 0 H 16 M 9 -6 L 16 0 L 9 6" />
            </g>
            <text x={tx} y={ty} fill={color} stroke="#071011" strokeWidth="3" paintOrder="stroke" fontSize="12" fontFamily="monospace">{label}</text>
          </g>
        );
      })}
      {tracks.map(({ id, label, confidence, bbox }) => {
        const x = bbox.x * 480, y = bbox.y * 270;
        const annotation = `${shorten(id, 20)} · ${shorten(label, 20)} · ${Math.round(confidence * 100)}%`;
        const tx = Math.min(x + 5, 472 - annotation.length * 7.4);
        return (
          <g key={id}>
            <rect x={x} y={y} width={bbox.width * 480} height={bbox.height * 270} stroke="#67e8f9" strokeWidth="2" fill="#67e8f9" fillOpacity=".08" />
            <text x={tx} y={Math.max(14, y - 5)} fill="#cffafe" stroke="#071011" strokeWidth="3" paintOrder="stroke" fontSize="12" fontFamily="monospace">{annotation}</text>
          </g>
        );
      })}
    </svg>
  );
}

function ShadowCameraPanel({ id, camera, areas, replay, stale, overlay, hiddenAreas, toggleArea }: {
  id: ShadowCameraId; camera?: ShadowCamera; areas: readonly ShadowArea[]; replay: boolean; stale: boolean;
  overlay: boolean; hiddenAreas: ReadonlySet<string>; toggleArea: (id: string) => void;
}) {
  const health = camera?.health ?? "no-data";
  const status = stale && health === "ok" ? "DEGRADED · STALE"
    : `${replay ? "RECORDED " : ""}${health.toUpperCase()}${stale ? " · STALE" : ""}`;
  const tone = health === "no-data" || replay ? "text-zinc-300" : health === "down" ? "text-red-300"
    : stale || health === "degraded" ? "text-amber-200" : "text-lime-300";
  const tracks = camera?.tracks ?? [];
  const metrics = [
    ["Decode FPS", camera?.decodeFps == null ? "—" : `${replay ? "≈" : ""}${camera.decodeFps.toFixed(1)}`],
    ["Unique inference FPS", camera?.inferenceFps?.toFixed(2) ?? "—"],
    ["Latency · median / p95", camera ? percentiles(camera.latencyMs) : "—"],
    ["Frame age · median / p95", camera ? percentiles(camera.frameAgeMs) : "—"],
    ["Reconnects", camera?.reconnects ?? "—"],
  ];
  return (
    <section className={`${panel} min-w-0 overflow-hidden`} aria-labelledby={`shadow-camera-${id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3">
        <h2 id={`shadow-camera-${id}`} className="flex items-center gap-2 font-bold text-white">
          <Camera size={16} className="text-cyan-300" aria-hidden="true" /> {SHADOW_CAMERAS[id]} <span className="font-mono text-sm text-zinc-400">{id}</span>
        </h2>
        <span className={`rounded border border-current px-1.5 py-0.5 font-mono text-[10px] font-bold ${tone}`}>{status}</span>
      </div>
      <div className="synthetic-feed relative aspect-video overflow-hidden border-y border-[#24352b]">
        <span className="absolute left-2 top-2 z-10 rounded bg-[#071011] px-1.5 py-1 font-mono text-[10px] font-bold text-cyan-200">
          {replay ? "ILLUSTRATIVE OVERLAY" : stale ? "STALE · LAST SNAPSHOT" : "NO FRAME IMAGE"}
        </span>
        {overlay && <CameraOverlay tracks={tracks} areas={areas.filter(area => !hiddenAreas.has(area.id))} />}
        {health === "no-data" && <div className="absolute inset-0 grid place-content-center font-mono text-sm text-zinc-200">NO CAMERA DATA</div>}
      </div>
      <div className="space-y-3 p-3">
        <dl className="grid grid-cols-2 gap-1.5 text-xs">
          {metrics.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded bg-[#111c16] px-2 py-1.5">
              <dt className="text-zinc-400">{label}</dt><dd className="break-all font-mono font-bold text-zinc-100">{value}</dd>
            </div>
          ))}
        </dl>
        {replay && id === "502" && <p className="text-xs text-zinc-400">No polygon or area line configured in this run. Tracks only.</p>}
        {areas.length > 0 && (
          <fieldset className="grid gap-1.5" disabled={!overlay}>
            <legend className="mb-1 text-xs text-zinc-400">Area lines and crossings</legend>
            {areas.map(({ id, direction, role, counter }) => (
              <label key={id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded border border-[#24352b] px-2 py-1.5 text-xs">
                <input type="checkbox" aria-label={`Show ${id} line`} checked={!hiddenAreas.has(id)} onChange={() => toggleArea(id)} className="accent-cyan-300" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{id} · <b className={direction === "inbound" ? "text-lime-300" : "text-amber-200"}>{directions[direction]}</b> {role}</span>
                <b className="ml-auto font-mono text-white">{counter}</b>
              </label>
            ))}
          </fieldset>
        )}
        {overlay && tracks.length > 0 && (
          <ul aria-label="Tracks" className="space-y-1 border-t border-[#24352b] pt-2 font-mono text-xs text-cyan-200">
            {tracks.map(({ id, label, confidence }) => <li key={id} className="[overflow-wrap:anywhere]">{id} · {label} · {Math.round(confidence * 100)}%</li>)}
          </ul>
        )}
      </div>
    </section>
  );
}

export function ShadowDashboard({ shadowUrl, pageUrl }: { shadowUrl: string | null; pageUrl: string }) {
  const replay = shadowUrl === null;
  const allowed = shadowUrl !== null && resolveShadowUrl(shadowUrl, pageUrl) !== null;
  const [poll, setPoll] = useState<{ snapshot: ShadowSnapshot | null; failed: boolean }>({ snapshot: null, failed: false });
  const [now, setNow] = useState(Date.now);
  const [overlay, setOverlay] = useState(true);
  const [hiddenAreas, setHiddenAreas] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    if (!allowed || shadowUrl === null) return;
    const input = shadowUrl;
    let stopped = false;
    let next: ReturnType<typeof setTimeout>;
    let request: AbortController | undefined;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    async function refresh() {
      request = new AbortController();
      const timeout = setTimeout(() => request?.abort(), SHADOW_POLL_MS);
      try {
        const snapshot = await fetchShadowSnapshot(input, pageUrl, request.signal);
        if (!stopped) setPoll({ snapshot, failed: false });
      } catch {
        if (!stopped) setPoll(previous => ({ ...previous, failed: true }));
      } finally {
        clearTimeout(timeout);
        if (!stopped) {
          setNow(Date.now());
          next = setTimeout(refresh, SHADOW_POLL_MS);
        }
      }
    }
    void refresh();
    return () => {
      stopped = true;
      clearInterval(clock);
      clearTimeout(next);
      request?.abort();
    };
  }, [allowed, shadowUrl, pageUrl]);

  const snapshot = replay ? SHADOW_REPLAY : poll.snapshot;
  const freshness = replay ? "replay" : shadowFreshness(snapshot, now, poll.failed);
  const stale = freshness === "stale";
  const state = replay ? "REPLAY / SHADOW" : stale ? "DEGRADED · STALE" : snapshot ? "RECENT SHADOW SNAPSHOT"
    : poll.failed || !allowed ? "DEGRADED · NO DATA" : "WAITING · NO DATA";
  const detail = replay ? `${SHADOW_RUN.window} · ${SHADOW_RUN.durationSeconds}s · ${SHADOW_RUN.calibration}. Historical run, not live.`
    : !allowed ? "Shadow URL rejected. Use a relative or same-origin HTTP(S) URL. No request was sent."
    : poll.failed ? snapshot ? "Update failed or returned invalid JSON data. Showing the last valid snapshot as stale." : "Update failed or returned invalid JSON data. No snapshot available."
    : stale ? "Snapshot is older than 15 seconds or its timestamp is ahead of this browser’s clock."
    : snapshot ? "Polling same-origin JSON. Shadow telemetry only; no camera frames." : "Waiting for the first valid snapshot.";

  function toggleArea(id: string) {
    setHiddenAreas(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-4 px-3 py-5 text-zinc-200 sm:px-6">
      <header className="space-y-2">
        <p className="flex items-center gap-2 font-mono text-xs font-bold tracking-wider text-cyan-300"><Activity size={16} aria-hidden="true" /> TRUCK FLOW OPS / MONITORING</p>
        <h1 className="text-2xl font-black text-white sm:text-3xl">Shadow camera monitoring</h1>
        <p className="text-sm text-zinc-300"><strong>Not ground truth or production counting.</strong> The sustained run showed IN primary vs observer asymmetry and track fragmentation.</p>
      </header>

      <div role="status" className={`rounded-lg border px-3 py-2.5 ${stale || !replay && (poll.failed || !allowed) ? "border-amber-400/40 bg-amber-400/10 text-amber-100" : "border-cyan-400/30 bg-cyan-400/5 text-cyan-100"}`}>
        <p className="font-mono text-xs font-bold tracking-wide">{state}</p>
        <p className="mt-1 text-sm">{detail}</p>
        {snapshot && <p className="mt-1 text-xs [overflow-wrap:anywhere]">{snapshot.source} · <time dateTime={snapshot.generatedAt}>{wib.format(new Date(snapshot.generatedAt))} WIB</time></p>}
      </div>

      <div className={`grid gap-3 ${replay ? "md:grid-cols-2" : ""}`}>
        <section className={`${panel} p-3`}>
          <h2 className="font-bold text-white">{stale ? "Last snapshot crossings · stale" : replay ? "Run crossings" : "Shadow crossings"}</h2>
          <table className="mt-2 w-full table-fixed text-center text-sm" aria-label="Crossings by direction and role">
            <thead className="text-xs text-zinc-400"><tr><th scope="col">Direction</th><th scope="col">Primary</th><th scope="col">Observer</th></tr></thead>
            <tbody>{(["in", "out"] as const).map(direction => (
              <tr key={direction} className="border-t border-[#24352b]">
                <th scope="row" className={direction === "in" ? "text-lime-300" : "text-amber-200"}>{direction.toUpperCase()}</th>
                {SHADOW_ROLES.map(role => <td key={role} className="break-all p-1 font-mono font-bold text-white">{snapshot?.counters[direction][role] ?? "—"}</td>)}
              </tr>
            ))}</tbody>
          </table>
          <p className="mt-2 text-xs text-zinc-400">Observer crossings are shown separately, never added to primary.</p>
        </section>
        {replay && (
          <section className={`${panel} p-3`}>
            <h2 className="font-bold text-white">Run-wide telemetry</h2>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
              {[["Latency · median / p95", percentiles(SHADOW_RUN.latencyMs)], ["Frame age · median / p95", percentiles(SHADOW_RUN.frameAgeMs)],
                ["CPU", `${SHADOW_RUN.cpuCores} core`], ["GPU memory", `${SHADOW_RUN.gpuMiB} MiB`]].map(([label, value]) => (
                <div key={label}><dt className="text-zinc-400">{label}</dt><dd className="font-mono text-sm font-bold text-white">{value}</dd></div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-zinc-400">Per-camera latency and frame age were not supplied.</p>
          </section>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" aria-pressed={overlay} onClick={() => setOverlay(value => !value)} className="inline-flex items-center gap-2 rounded border border-cyan-400/40 bg-cyan-400/10 px-3 py-2 text-sm font-bold text-cyan-100">
          <ScanLine size={16} aria-hidden="true" /> Camera overlays <span className="font-mono text-xs" aria-hidden="true">· {overlay ? "ON" : "OFF"}</span>
        </button>
        <p className="text-xs text-zinc-400">{replay && "Track boxes and line positions are illustrative. "}Solid = primary · dashed = observer.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {SHADOW_CAMERA_IDS.map(id => (
          <ShadowCameraPanel key={id} id={id} camera={snapshot?.cameras[id]} areas={snapshot?.areas.filter(area => area.camera === id) ?? []}
            replay={replay} stale={stale} overlay={overlay} hiddenAreas={hiddenAreas} toggleArea={toggleArea} />
        ))}
      </div>
    </main>
  );
}
