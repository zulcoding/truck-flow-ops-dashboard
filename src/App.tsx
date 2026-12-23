import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, AlertTriangle, ArrowUpRight, Bell, Brain, CalendarClock,
  Camera, Check, ChevronRight, Container, Cpu, Crosshair, Database, Eye,
  Gauge, GitBranch, HardDrive, Keyboard, Maximize2, Pause, Play, Radio,
  RotateCcw, ScanLine, Shield, Sparkles, Timer, TrendingUp, Truck,
  Video, X, Layers
} from "lucide-react";
import {
  CAMERA_IDS, PTZ_REFERENCE_DEGREES, PTZ_TOLERANCE_DEGREES, aggregateCrossings, ptzStateForAngle,
  type CameraId, type HealthState,
} from "./data/contract.ts";
import { sampleCrossingWindow } from "./data/crossingWindow.ts";
import { simulationElapsedMs, toggleSimulationPause, type SimulationClock } from "./data/simulationClock.ts";
import { CROSSING_INTERVAL_MS, HEALTH_INTERVAL_MS, SYNTHETIC_STREAM_LABELS, createSyntheticFeed } from "./data/syntheticFeed.ts";
import { HOUR_MS, aggregateWibDay, wibDayStartMs } from "./data/wib.ts";
import { ShadowDashboard } from "./ShadowDashboard.tsx";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const hourLabel = (hour: number) => String(hour).padStart(2, "0");
const eventTime = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", timeStyle: "medium", hour12: false });
const demoDate = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "short", day: "2-digit", month: "short", year: "numeric" });
const latencyLabel = (ms: number | null) => ms === null ? "—" : `${ms}ms`;
const healthColors: Record<HealthState, string> = { ok: "text-lime-400", degraded: "text-amber-300", down: "text-red-300", "no-data": "text-zinc-400" };

/* ---------- types ---------- */
type Label = "truck_container" | "truck_empty";
type ReviewItem = { id: string; cp: CameraId; time: string; track: string; modelA: Label; modelAConf: number; modelB: Label; modelBConf: number; proposed: Label; agree: boolean; plate: string };

const REVIEW_ITEMS: ReviewItem[] = [
  { id: "RV-8841", cp: "In", time: "14:22:08 WIB", track: "TRK-00942", modelA: "truck_container", modelAConf: 0.96, modelB: "truck_container", modelBConf: 0.94, proposed: "truck_container", agree: true, plate: "DEMO-01" },
  { id: "RV-8842", cp: "Out", time: "14:21:47 WIB", track: "TRK-00938", modelA: "truck_empty", modelAConf: 0.71, modelB: "truck_container", modelBConf: 0.68, proposed: "truck_container", agree: false, plate: "DEMO-02" },
  { id: "RV-8843", cp: "Buffer PTZ", time: "14:21:12 WIB", track: "TRK-00931", modelA: "truck_empty", modelAConf: 0.88, modelB: "truck_empty", modelBConf: 0.91, proposed: "truck_empty", agree: true, plate: "DEMO-03" },
  { id: "RV-8844", cp: "In", time: "14:20:55 WIB", track: "TRK-00927", modelA: "truck_container", modelAConf: 0.64, modelB: "truck_empty", modelBConf: 0.62, proposed: "truck_empty", agree: false, plate: "DEMO-04" },
  { id: "RV-8845", cp: "Buffer PTZ", time: "14:20:31 WIB", track: "TRK-00919", modelA: "truck_container", modelAConf: 0.93, modelB: "truck_container", modelBConf: 0.89, proposed: "truck_container", agree: true, plate: "DEMO-05" },
  { id: "RV-8846", cp: "Out", time: "14:19:58 WIB", track: "TRK-00912", modelA: "truck_empty", modelAConf: 0.79, modelB: "truck_empty", modelBConf: 0.76, proposed: "truck_empty", agree: true, plate: "DEMO-06" },
  { id: "RV-8847", cp: "In", time: "14:19:22 WIB", track: "TRK-00905", modelA: "truck_container", modelAConf: 0.58, modelB: "truck_container", modelBConf: 0.55, proposed: "truck_container", agree: true, plate: "DEMO-07" },
  { id: "RV-8848", cp: "Buffer PTZ", time: "14:18:49 WIB", track: "TRK-00897", modelA: "truck_empty", modelAConf: 0.67, modelB: "truck_container", modelBConf: 0.71, proposed: "truck_container", agree: false, plate: "DEMO-08" },
];

/* ---------- small components ---------- */
function PanelHead({ icon: Icon, title, sub, right }: { icon: any; title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-[#1c2a21] bg-[#0e1511] px-3 py-2">
      <div className="flex items-center gap-2 min-w-0">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#16211a] text-lime-400"><Icon size={13} /></span>
        <div className="min-w-0">
          <div className="truncate text-[11px] font-bold tracking-[0.12em] text-zinc-100">{title}</div>
          {sub && <div className="truncate text-[9px] tracking-wider text-zinc-500">{sub}</div>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">{right}</div>
    </div>
  );
}
function Chip({ children, tone = "zinc" }: { children: React.ReactNode; tone?: string }) {
  const tones: Record<string, string> = {
    lime: "bg-lime-400/15 text-lime-300 border-lime-400/30",
    amber: "bg-amber-400/15 text-amber-300 border-amber-400/30",
    red: "bg-red-400/15 text-red-300 border-red-400/30",
    cyan: "bg-cyan-400/15 text-cyan-300 border-cyan-400/30",
    zinc: "bg-zinc-400/10 text-zinc-300 border-zinc-400/20",
  };
  return <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wide ${tones[tone]}`}>{children}</span>;
}
function Bar({ value, max = 100, color = "bg-lime-400" }: { value: number; max?: number; color?: string }) {
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1a2620]"><div className={`h-full rounded-full ${color} transition-all duration-500`} style={{ width: `${clamp((value / max) * 100, 0, 100)}%` }} /></div>;
}

/* ---------- detection box ---------- */
function DetBox({ x, y, w, h, label, conf, id, drift = false }: { x: number; y: number; w: number; h: number; label: Label; conf: number; id: string; drift?: boolean }) {
  const isC = label === "truck_container";
  const col = isC ? "#a3e635" : "#fbbf24";
  return (
    <div className={`absolute ${drift ? "box-drift" : "box-drift2"}`} style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}>
      <div className="absolute inset-0 rounded-[2px]" style={{ border: `1.5px solid ${col}`, boxShadow: `0 0 0 1px rgba(0,0,0,.5), inset 0 0 18px ${col}22` }} />
      <span className="absolute -top-0 left-0 h-2 w-2 border-l-2 border-t-2" style={{ borderColor: col }} />
      <span className="absolute -top-0 right-0 h-2 w-2 border-r-2 border-t-2" style={{ borderColor: col }} />
      <span className="absolute -bottom-0 left-0 h-2 w-2 border-b-2 border-l-2" style={{ borderColor: col }} />
      <span className="absolute -bottom-0 right-0 h-2 w-2 border-b-2 border-r-2" style={{ borderColor: col }} />
      <div className="absolute -top-[18px] left-0 flex items-center gap-1 whitespace-nowrap rounded-sm px-1 py-[2px] font-mono text-[8px] font-bold leading-none" style={{ background: col, color: "#050807" }}>
        <span>{label === "truck_container" ? "CONTAINER" : "EMPTY"}</span><span className="opacity-70">{conf.toFixed(2)}</span><span className="opacity-60">#{id}</span>
      </div>
    </div>
  );
}

/* ---------- synthetic feed panels ---------- */
function SyntheticFeed({ compact = false }: { compact?: boolean }) {
  return (
    <div className="synthetic-feed pointer-events-none absolute inset-0">
      <span className={`absolute rounded border border-cyan-400/30 bg-[#0a1115] font-mono font-bold text-cyan-200 ${compact ? "left-0.5 right-0.5 top-0.5 w-fit px-0.5 py-px text-left text-[7px] leading-tight" : "left-2 top-2 px-1.5 py-1 text-[9px] tracking-wider"}`}>
        SYNTHETIC FEED
      </span>
    </div>
  );
}

function CameraPanel({ name, stream, fps, latency, cpu, gpu, boxes, badge, large = false, paused, wib }: {
  name: string; stream: string; fps: number; latency: number | null; cpu: number; gpu: number;
  boxes: React.ReactNode; badge?: React.ReactNode; large?: boolean; paused: boolean; wib?: string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#1c2a21] bg-[#0b100d]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1c2a21] bg-[#0e1511] px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${paused ? "bg-zinc-500" : "bg-red-500 blink"}`} />
          <span className="text-[11px] font-extrabold tracking-[0.14em] text-white">{name}</span>
          <span className="font-mono text-[9px] text-zinc-400">{stream}</span>
          {badge}
        </div>
        <div className="flex items-center gap-2 font-mono text-[9px]">
          <span className="rounded bg-[#16211a] px-1.5 py-0.5 text-zinc-300"><b className="text-lime-300">{fps.toFixed(0)}</b> FPS</span>
          <span className="rounded bg-[#16211a] px-1.5 py-0.5 text-zinc-300"><b className="text-cyan-300">{latencyLabel(latency)}</b> LAT</span>
          <span className="hidden rounded bg-[#16211a] px-1.5 py-0.5 text-zinc-300 md:inline">CPU <b className="text-zinc-100">{cpu.toFixed(0)}%</b></span>
          <span className="hidden rounded bg-[#16211a] px-1.5 py-0.5 text-zinc-300 md:inline">GPU <b className="text-zinc-100">{gpu.toFixed(0)}%</b></span>
          <button aria-label={`Maximize ${name} camera panel`} className="rounded bg-[#16211a] p-1 text-zinc-400 hover:text-white"><Maximize2 size={11} /></button>
        </div>
      </div>
      <div className={`scanlines relative overflow-hidden bg-black ${large ? "aspect-[16/7.2]" : "aspect-[16/8.2]"}`}>
        <SyntheticFeed />
        <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-lime-300/50"><Crosshair size={22} /></div>
        {boxes}
        <div className="absolute right-2 top-2 rounded bg-black/60 px-1.5 py-1 font-mono text-[8px] text-zinc-300">{wib && `${wib} WIB • `}{paused ? "PAUSED" : "SIMULATED"}</div>
        {/* bottom detection strip */}
        <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2">
          <div className="flex gap-1.5">
            <span className="rounded bg-lime-400 px-1.5 py-1 font-mono text-[8px] font-extrabold text-black">■ CONTAINER ×{large ? 3 : 2}</span>
            <span className="rounded bg-amber-400 px-1.5 py-1 font-mono text-[8px] font-extrabold text-black">■ EMPTY ×{large ? 2 : 1}</span>
            <span className="hidden rounded bg-black/70 px-1.5 py-1 font-mono text-[8px] text-zinc-300 sm:inline">MOCK TRACKING</span>
          </div>
          <span className="rounded bg-black/70 px-1.5 py-1 font-mono text-[8px] text-zinc-400">ROI: GATE-LANE 01</span>
        </div>
        {paused && <div className="absolute inset-0 flex items-center justify-center bg-black/45"><span className="rounded border border-zinc-500 bg-black/70 px-3 py-1.5 font-mono text-[10px] tracking-[0.2em] text-zinc-200">❚❚ PAUSED — FRAME HELD</span></div>}
      </div>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<"shadow" | "synthetic">("shadow");
  const page = new URL(window.location.href);

  return (
    <>
      <nav aria-label="Dashboard views" className="flex flex-wrap gap-2 border-b border-[#24352b] bg-[#0e1511] px-3 py-2 sm:px-6">
        {([["shadow", "Shadow monitoring"], ["synthetic", "Synthetic demo"]] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`rounded border px-3 py-1.5 text-sm font-bold ${view === id ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-100" : "border-[#24352b] text-zinc-300 hover:text-white"}`}>
            {label}
          </button>
        ))}
      </nav>
      {view === "shadow" ? <ShadowDashboard shadowUrl={page.searchParams.get("shadow")} pageUrl={page.href} /> : <SyntheticDashboard />}
    </>
  );
}

/* ================= SYNTHETIC DASHBOARD ================= */
function SyntheticDashboard() {
  const [threshold, setThreshold] = useState(0.82);
  const [reviewIdx, setReviewIdx] = useState(0);
  const [counts, setCounts] = useState({ approved: 1247, rejected: 89, relabeled: 156 });
  const [relabelOpen, setRelabelOpen] = useState(false);
  const [relabelChoice, setRelabelChoice] = useState<Label>("truck_empty");
  const [modelVer, setModelVer] = useState("v4.2.1");
  const [autoPromote, setAutoPromote] = useState(true);
  const [scheduleOn, setScheduleOn] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [alerts, setAlerts] = useState([
    { id: 1, sev: "HIGH", title: "Buffer PTZ drift +3° dari referensi", desc: "Angle 145° vs ref 142° — pantau, belum kritis.", time: "14:18", ack: false },
    { id: 2, sev: "MED", title: "Out: bitrate turun 18%", desc: "6.2 → 5.1 Mbps • dropped frames naik. Cek jaringan.", time: "14:11", ack: false },
    { id: 3, sev: "LOW", title: "GPU VRAM 78% — mendekati batas", desc: "11.9 / 15.9 GB • batch inference normal.", time: "13:57", ack: false },
  ]);

  const [metrics, setMetrics] = useState({ cpu: 54, gpu: 71, vram: 12.4, temp: 62, power: 58 });
  const [{ feed, initialSampleMs }] = useState(() => {
    const initialSampleMs = performance.now();
    return { feed: createSyntheticFeed(42, Date.now()), initialSampleMs };
  });
  const [{ clock, elapsedMs, crossings }, setSimulation] = useState(() => ({
    clock: { elapsedBeforeRunMs: 0, runningSinceMs: initialSampleMs } as SimulationClock,
    elapsedMs: 0,
    crossings: { tick: 0, events: feed.history, ptzAngle: PTZ_REFERENCE_DEGREES + PTZ_TOLERANCE_DEGREES },
  }));
  const paused = clock.runningSinceMs === null;
  const simulationMs = feed.startMs + Math.floor(elapsedMs);
  const dayStartMs = wibDayStartMs(simulationMs);
  const wib = eventTime.format(simulationMs);
  const date = demoDate.format(simulationMs);
  const healthTick = Math.floor(elapsedMs / HEALTH_INTERVAL_MS);
  const { ptzAngle } = crossings;
  const ptzState = ptzStateForAngle(ptzAngle);
  const { cameras } = useMemo(() => feed.healthAt(healthTick, ptzState), [feed, healthTick, ptzState]);
  const medianLatency = cameras.In.latency.medianMs;

  const sampleSimulation = useCallback((nowMs: number, { togglePause = false, ptzAngle }: { togglePause?: boolean; ptzAngle?: number } = {}) => {
    setSimulation(previous => {
      const clock = togglePause ? toggleSimulationPause(previous.clock, nowMs) : previous.clock;
      const elapsedMs = simulationElapsedMs(clock, nowMs);
      const crossings = sampleCrossingWindow(feed, previous.crossings, feed.startMs + Math.floor(elapsedMs), ptzAngle);
      return { clock, elapsedMs, crossings };
    });
  }, [feed]);
  const togglePause = () => sampleSimulation(performance.now(), { togglePause: true });
  const setPtzAngle = (ptzAngle: number) => sampleSimulation(performance.now(), { ptzAngle });

  useEffect(() => {
    if (clock.runningSinceMs === null) return;
    // Wake at the next clock, health, or crossing boundary without restarting tick intervals on resume.
    const nextBoundary = (interval: number) => (Math.floor(elapsedMs / interval) + 1) * interval;
    const nextMs = Math.min(nextBoundary(1000), nextBoundary(HEALTH_INTERVAL_MS), nextBoundary(CROSSING_INTERVAL_MS));
    const delayMs = nextMs - simulationElapsedMs(clock, performance.now());
    const timer = setTimeout(() => sampleSimulation(performance.now()), Math.ceil(delayMs));
    return () => clearTimeout(timer);
  }, [clock, elapsedMs, sampleSimulation]);

  useEffect(() => {
    if (healthTick === 0) return;
    setMetrics(m => ({
      cpu: clamp(Math.round(m.cpu + rnd(-4, 4)), 42, 68),
      gpu: clamp(Math.round(m.gpu + rnd(-5, 5)), 58, 86),
      vram: clamp(m.vram + rnd(-0.2, 0.2), 11.2, 13.4),
      temp: clamp(Math.round(m.temp + rnd(-1, 1)), 58, 68),
      power: clamp(Math.round(m.power + rnd(-2, 2)), 50, 66),
    }));
  }, [healthTick]);

  const { totals, flow, inbound, outbound } = useMemo(() => {
    const events = crossings.events;
    return {
      totals: aggregateCrossings(events),
      flow: {
        in: aggregateCrossings(events.filter(event => event.cameraId === "In")),
        out: aggregateCrossings(events.filter(event => event.cameraId === "Out")),
        buffer: aggregateCrossings(events.filter(event => event.cameraId === "Buffer PTZ")),
      },
      inbound: aggregateCrossings(events.filter(event => event.direction === "inbound")).total,
      outbound: aggregateCrossings(events.filter(event => event.direction === "outbound")).total,
    };
  }, [crossings.events]);
  const hourly = useMemo(() => aggregateWibDay(crossings.events, dayStartMs), [crossings.events, dayStartMs]);
  const events = crossings.events.slice(-9).reverse();
  const reviewed = counts.approved + counts.rejected + counts.relabeled;
  const item = REVIEW_ITEMS[reviewIdx % REVIEW_ITEMS.length];
  const ptzDelta = Math.abs(ptzAngle - PTZ_REFERENCE_DEGREES);
  const ptzStatus = ptzState === "reference-valid" ? { label: "REFERENCE OK", tone: "lime" as const } : ptzDelta <= 15 ? { label: "MOVED", tone: "amber" as const } : { label: "PARTIAL / OFF-REF", tone: "red" as const };

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), 2600); };

  const doReview = (action: "approve" | "reject" | "relabel") => {
    setCounts(c => ({ ...c, [action === "approve" ? "approved" : action === "reject" ? "rejected" : "relabeled"]: c[action === "approve" ? "approved" : action === "reject" ? "rejected" : "relabeled"] + 1 }));
    setRelabelOpen(false);
    setReviewIdx(i => i + 1);
    showToast(action === "approve" ? `✓ Approved ${item.id} → ${item.proposed}` : action === "reject" ? `✕ Rejected ${item.id} → masuk hard-negative` : `✎ Relabel ${item.id} → ${relabelChoice}`);
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return;
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = e.key.toLowerCase();
      if (k === "a") doReview("approve");
      if (k === "r") doReview("reject");
      if (k === "l") { setRelabelOpen(o => !o); }
      if (k === "j") setReviewIdx(i => i + 1);
      if (k === "k") setReviewIdx(i => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const autoCount = useMemo(() => REVIEW_ITEMS.filter(r => r.agree && Math.min(r.modelAConf, r.modelBConf) >= threshold).length, [threshold]);
  const nowHour = Math.floor((simulationMs - dayStartMs) / HOUR_MS);
  const maxHour = Math.max(...hourly.map(h => h.total));
  const peakHour = hourly.findIndex(h => h.total === maxHour);

  const flowRows = [
    { name: "In", sub: "Gate Masuk • Lane 01", ...flow.in, delta: "+8.2%" },
    { name: "Out", sub: "Gate Keluar • Lane 02", ...flow.out, delta: "+4.1%" },
    { name: "Buffer PTZ", sub: "Yard Buffer • PTZ Dome", ...flow.buffer, delta: "-1.3%" },
  ];

  return (
    <div className={`min-h-screen bg-[#050807] text-zinc-200${paused ? " demo-paused" : ""}`}>
      {/* ===== HEADER ===== */}
      <header className="sticky top-0 z-40 border-b border-[#1c2a21] bg-[#070b08]/95 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-lime-400 text-black"><Truck size={20} aria-hidden="true" /></div>
            <div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="text-[15px] font-black tracking-[0.08em] text-white">TRUCK FLOW OPS</h1>
                <span className="rounded border border-cyan-400/40 bg-cyan-400/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-cyan-200">SYNTHETIC DEMO</span>
              </div>
              <p className="mt-0.5 font-mono text-[10px] text-zinc-300">All metrics and feeds are simulated. No live cameras.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="hidden text-right md:block">
              <div className="font-mono text-[15px] font-bold leading-none text-white">{wib} <span className="text-[9px] text-lime-400">WIB</span></div>
              <div className="font-mono text-[9px] text-zinc-500">{date} • Demo clock</div>
            </div>
            <Chip tone="lime"><Cpu size={10} /> GPU • {metrics.temp}°C • {metrics.gpu}%</Chip>
            <Chip tone="cyan"><Layers size={10} /> MODEL {modelVer}</Chip>
            <button aria-label={`Active alerts: ${alerts.filter(a => !a.ack).length}`} className="relative rounded border border-[#24352b] bg-[#0e1511] p-2 text-zinc-300 hover:text-white">
              <Bell size={14} /><span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 font-mono text-[8px] font-bold text-white">{alerts.filter(a => !a.ack).length}</span>
            </button>
            <button onClick={togglePause} className={`flex items-center gap-1.5 rounded px-3 py-2 font-mono text-[10px] font-bold ${paused ? "bg-lime-400 text-black" : "bg-[#16211a] text-zinc-200 border border-[#24352b]"}`}>
              {paused ? <Play size={12} /> : <Pause size={12} />} {paused ? "RESUME DEMO" : "PAUSE DEMO"}
            </button>
          </div>
        </div>
        {/* ticker */}
        <div className="overflow-hidden border-t border-[#16211a] bg-[#050807] py-1">
          <div className="ticker-track flex w-max gap-8 whitespace-nowrap font-mono text-[9px] text-zinc-500">
            {[0, 1].map(n => (
              <span key={n} className="flex gap-8">
                {CAMERA_IDS.map(id => <span key={id}>{id.toUpperCase()} <b className={healthColors[cameras[id].state]}>{cameras[id].state.toUpperCase()}{cameras[id].state !== "no-data" && ` ${id === "Out" ? `${cameras[id].bitrateMbps.toFixed(1)}Mbps` : `${cameras[id].decodeFps.toFixed(1)}fps`}`}</b></span>)}
                <span>GPU <b className="text-zinc-200">{metrics.gpu}% • VRAM {metrics.vram.toFixed(1)}/15.9GB</b></span><span>PTZ ANGLE <b className="text-zinc-200">{ptzAngle}° (ref {PTZ_REFERENCE_DEGREES}°)</b></span><span>CONSENSUS THRESHOLD <b className="text-cyan-300">{threshold.toFixed(2)}</b></span><span>QUEUE REVIEW <b className="text-zinc-200">{reviewed}/3000</b></span><span>SELF-TRAIN NEXT <b className="text-zinc-200">02:00 WIB</b></span><span className="text-zinc-600">— SYNTHETIC ONLY —</span>
              </span>
            ))}
          </div>
        </div>
      </header>

      {/* ===== KPI STRIP ===== */}
      <section className="grid grid-cols-2 gap-2 p-2 pb-0 md:grid-cols-3 xl:grid-cols-6">
        {[
          { label: "TRUCKS / 24H", value: totals.total.toLocaleString("id-ID"), sub: "semua checkpoint", delta: "+12.4%", up: true, icon: Truck },
          { label: "CONTAINER", value: totals.container.toLocaleString("id-ID"), sub: `${((totals.container / (totals.total || 1)) * 100).toFixed(1)}% dari total`, delta: "+9.1%", up: true, icon: Container, lime: true },
          { label: "EMPTY", value: totals.empty.toLocaleString("id-ID"), sub: `${((totals.empty / (totals.total || 1)) * 100).toFixed(1)}% dari total`, delta: "+18.7%", up: true, icon: Truck, amber: true },
          { label: "MEDIAN LATENCY", value: latencyLabel(medianLatency), sub: "simulated IN inference", delta: "-4ms", up: false, icon: Timer },
          { label: "GPU UTIL", value: `${metrics.gpu}%`, sub: `VRAM ${metrics.vram.toFixed(1)} GB`, delta: "VRAM 78%", up: true, icon: Gauge },
          { label: "ACTIVE ALERTS", value: String(alerts.filter(a => !a.ack).length), sub: "1 HIGH • 1 MED • 1 LOW", delta: "perlu ack", up: true, icon: AlertTriangle, red: true },
        ].map((k, i) => (
          <div key={i} className="rounded-lg border border-[#1c2a21] bg-[#0b100d] px-3 py-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-bold tracking-[0.16em] text-zinc-500">{k.label}</span>
              <k.icon size={13} className={k.lime ? "text-lime-400" : k.amber ? "text-amber-400" : k.red ? "text-red-400" : "text-zinc-500"} />
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className={`font-mono text-[22px] font-extrabold leading-none ${k.lime ? "text-lime-300" : k.amber ? "text-amber-300" : k.red ? "text-red-300" : "text-white"}`}>{k.value}</span>
              <span className="font-mono text-[9px] text-zinc-500">{k.delta}</span>
            </div>
            <div className="mt-1 text-[9px] text-zinc-500">{k.sub}</div>
          </div>
        ))}
      </section>

      {/* ===== MAIN GRID ===== */}
      <main className="grid grid-cols-12 gap-2 p-2">
        {/* LEFT */}
        <div className="col-span-12 space-y-2 lg:col-span-3">
          {/* Flow counters */}
          <div className="overflow-hidden rounded-lg border border-[#1c2a21] bg-[#0b100d]">
            <PanelHead icon={TrendingUp} title="FLOW COUNTERS" sub="per checkpoint • by load class" right={<Chip tone="lime">24 JAM</Chip>} />
            <div className="space-y-3 p-3">
              {flowRows.map(r => {
                const pct = (count: number) => (count / (r.total || 1)) * 100;
                return (
                  <div key={r.name} className="rounded-md border border-[#16211a] bg-[#0e1511] p-2.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-[11px] font-extrabold tracking-wider text-white">{r.name.toUpperCase()}</div>
                        <div className="text-[9px] text-zinc-500">{r.sub}</div>
                      </div>
                      <span className={`font-mono text-[9px] font-bold ${r.delta.startsWith("-") ? "text-red-300" : "text-lime-300"}`}>{r.delta}</span>
                    </div>
                    <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-[#1a2620]">
                      <div className="bg-lime-400" style={{ width: `${pct(r.container)}%` }} />
                      <div className="bg-amber-400" style={{ width: `${pct(r.empty)}%` }} />
                      <div className="bg-zinc-500" style={{ width: `${pct(r.ambiguous)}%` }} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between font-mono text-[10px]">
                      <span className="text-lime-300">■ CONT <b className="text-white">{r.container}</b></span>
                      <span className="text-amber-300">■ EMPTY <b className="text-white">{r.empty}</b></span>
                      {r.ambiguous > 0 && <span className="text-zinc-400">■ AMB <b className="text-white">{r.ambiguous}</b></span>}
                      <span className="text-zinc-500">TOT <b className="text-zinc-200">{r.total}</b></span>
                    </div>
                  </div>
                );
              })}
              <div className="flex items-center justify-between rounded bg-[#16211a] px-2.5 py-2 font-mono text-[10px]">
                <span className="text-zinc-400">TOTAL MASUK vs KELUAR</span>
                <span><b className="text-lime-300">{inbound}</b> <span className="text-zinc-500">in</span> / <b className="text-amber-300">{outbound}</b> <span className="text-zinc-500">out</span></span>
              </div>
            </div>
          </div>

          {/* Hourly chart */}
          <div className="overflow-hidden rounded-lg border border-[#1c2a21] bg-[#0b100d]">
            <PanelHead icon={Activity} title="FLOW PER HOUR" sub="stacked • by load class • today WIB" right={<span className="flex gap-2 font-mono text-[8px]"><span className="text-lime-300">■ CONT</span><span className="text-amber-300">■ EMPTY</span>{hourly.some(hour => hour.ambiguous > 0) && <span className="text-zinc-400">■ AMB</span>}</span>} />
            <div className="p-3 pt-5">
              <div className="flex h-28 items-end gap-[3px]">
                {hourly.map((d, hour) => (
                  <div key={hour} className="relative flex h-full flex-1 flex-col justify-end" title={`${hourLabel(hour)}:00 — Cont ${d.container} • Empty ${d.empty} • Amb ${d.ambiguous}`}>
                    {d.ambiguous > 0 && <div className="w-full rounded-t-sm bg-zinc-500" style={{ height: `${(d.ambiguous / (maxHour || 1)) * 100}%` }} />}
                    <div className="w-full rounded-t-sm bg-amber-400/90" style={{ height: `${(d.empty / (maxHour || 1)) * 100}%` }} />
                    <div className="w-full bg-lime-400" style={{ height: `${(d.container / (maxHour || 1)) * 100}%` }} />
                    {hour === nowHour && <span className="absolute left-1/2 -translate-x-1/2 rounded bg-white px-1 font-mono text-[7px] font-bold text-black" style={{ bottom: `calc(${(d.total / (maxHour || 1)) * 100}% + 2px)` }}>NOW</span>}
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between font-mono text-[8px] text-zinc-600"><span>00</span><span>04</span><span>08</span><span>12</span><span>16</span><span>20</span><span>23</span></div>
              <div className="mt-2 flex justify-between font-mono text-[9px] text-zinc-500"><span>Peak {hourLabel(peakHour)}:00 • {maxHour} truck/jam</span><span className="text-lime-300">{paused ? "PAUSED" : "▲ live"}</span></div>
            </div>
          </div>

          {/* Event feed */}
          <div className="overflow-hidden rounded-lg border border-[#1c2a21] bg-[#0b100d]">
            <PanelHead icon={Radio} title="SYNTHETIC EVENT FEED" sub="deteksi simulasi • klik untuk review" right={<span className={`flex items-center gap-1 font-mono text-[8px] ${paused ? "text-zinc-400" : "text-lime-300"}`}><span className={`h-1.5 w-1.5 rounded-full ${paused ? "bg-zinc-500" : "bg-lime-400 pulse-dot"}`} /> {paused ? "PAUSED" : "SIMULATED"}</span>} />
            <div className="max-h-[340px] space-y-1.5 overflow-y-auto p-2">
              {events.map(ev => (
                <button key={ev.id} onClick={() => { setReviewIdx(i => i + 1); showToast(`→ Review ${ev.cameraId} • ${ev.loadClass}`); }} className="slide-in flex w-full items-center gap-2 rounded-md border border-[#16211a] bg-[#0e1511] p-1.5 text-left hover:border-lime-400/40">
                  <div className="relative h-10 w-14 shrink-0 overflow-hidden rounded"><SyntheticFeed compact /></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`rounded px-1 py-px font-mono text-[8px] font-extrabold ${ev.loadClass === "container" ? "bg-lime-400 text-black" : ev.loadClass === "empty" ? "bg-amber-400 text-black" : "bg-zinc-500 text-white"}`}>{ev.loadClass.toUpperCase()}</span>
                      <span className="font-mono text-[8px] text-zinc-500" title={`Area ${ev.areaId}`}>{ev.cameraId} • {ev.direction === "inbound" ? "IN" : "OUT"}</span>
                      <span className="ml-auto font-mono text-[8px] text-zinc-500">{eventTime.format(ev.occurredAtMs)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-[9px] text-zinc-400">
                      <span>plat <b className="text-zinc-200">{ev.plateLabel}</b></span><span>conf <b className="text-lime-300">{ev.confidence.toFixed(2)}</b></span>
                    </div>
                  </div>
                  <ChevronRight size={12} className="shrink-0 text-zinc-600" />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* CENTER — LIVE VIEW */}
        <div className="col-span-12 space-y-2 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1c2a21] bg-[#0b100d] px-3 py-2">
            <div className="flex items-center gap-2">
              <Video size={15} className="text-lime-400" />
              <span className="text-[12px] font-black tracking-[0.14em] text-white">CAMERA SIMULATION</span>
              <Chip tone="zinc">3 MOCK FEEDS</Chip>
              <Chip tone="cyan">EDGE INFERENCE DEMO</Chip>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[9px]">
              <span className="rounded bg-[#16211a] px-2 py-1 text-zinc-400">LAYOUT: 1+2</span>
              <button onClick={() => showToast("Demo snapshot — no file saved")} className="rounded bg-[#16211a] px-2 py-1 text-zinc-200 hover:text-white"><Camera size={11} className="inline" /> SNAP</button>
              <button onClick={() => showToast("Fullscreen mock — ESC untuk keluar")} className="rounded bg-[#16211a] px-2 py-1 text-zinc-200 hover:text-white"><Maximize2 size={11} className="inline" /> FULL</button>
            </div>
          </div>

          <CameraPanel name="IN" stream={SYNTHETIC_STREAM_LABELS.In} fps={cameras.In.decodeFps} latency={medianLatency} cpu={metrics.cpu} gpu={metrics.gpu} paused={paused} wib={wib} large
            boxes={<>
              <DetBox x={8} y={38} w={22} h={34} label="truck_container" conf={0.96} id="00942" drift />
              <DetBox x={36} y={30} w={20} h={30} label="truck_container" conf={0.93} id="00938" />
              <DetBox x={62} y={42} w={18} h={28} label="truck_empty" conf={0.91} id="00931" drift />
              <DetBox x={82} y={28} w={13} h={22} label="truck_container" conf={0.88} id="00919" />
              <DetBox x={18} y={68} w={14} h={20} label="truck_empty" conf={0.84} id="00905" />
            </>} />

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <CameraPanel name="OUT" stream={SYNTHETIC_STREAM_LABELS.Out} fps={cameras.Out.decodeFps} latency={cameras.Out.latency.medianMs} cpu={metrics.cpu + 3} gpu={metrics.gpu - 2} paused={paused}
              boxes={<>
                <DetBox x={12} y={34} w={24} h={36} label="truck_empty" conf={0.88} id="00897" drift />
                <DetBox x={48} y={28} w={22} h={32} label="truck_container" conf={0.94} id="00912" />
                <DetBox x={76} y={44} w={16} h={26} label="truck_container" conf={0.86} id="00927" drift />
              </>} />
            <CameraPanel name="BUFFER PTZ" stream={SYNTHETIC_STREAM_LABELS["Buffer PTZ"]} fps={cameras["Buffer PTZ"].decodeFps} latency={cameras["Buffer PTZ"].latency.medianMs} cpu={metrics.cpu - 2} gpu={metrics.gpu - 5} paused={paused}
              badge={<Chip tone={ptzStatus.tone}>{ptzStatus.label} • {ptzAngle}°</Chip>}
              boxes={<>
                <DetBox x={10} y={40} w={26} h={34} label="truck_container" conf={0.92} id="00881" drift />
                <DetBox x={44} y={32} w={20} h={30} label="truck_empty" conf={0.87} id="00876" />
                <DetBox x={70} y={48} w={18} h={26} label="truck_container" conf={0.83} id="00869" drift />
              </>} />
          </div>

          {/* legend + PTZ mini strip */}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#1c2a21] bg-[#0b100d] px-3 py-2 font-mono text-[9px]">
              <span className="font-bold tracking-wider text-zinc-400">LEGENDA DETEKSI:</span>
              <span className="flex items-center gap-1 text-lime-300"><span className="h-2.5 w-2.5 rounded-sm border-2 border-lime-400" /> truck_container</span>
              <span className="flex items-center gap-1 text-amber-300"><span className="h-2.5 w-2.5 rounded-sm border-2 border-amber-400" /> truck_empty</span>
              <span className="text-zinc-500">label • confidence • track ID</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#1c2a21] bg-[#0b100d] px-3 py-2">
              <span className="flex items-center gap-1.5 font-mono text-[9px] text-zinc-400"><ScanLine size={12} className="text-lime-400" /> PTZ BUFFER: ref {PTZ_REFERENCE_DEGREES}° → <b className="text-white">{ptzAngle}°</b> (Δ {ptzDelta}°)</span>
              <Chip tone={ptzStatus.tone}>{ptzStatus.label}</Chip>
            </div>
          </div>
        </div>

        {/* RIGHT */}
        <div className="col-span-12 space-y-2 lg:col-span-3">
          {/* Health */}
          <div className="overflow-hidden rounded-lg border border-[#1c2a21] bg-[#0b100d]">
            <PanelHead icon={Activity} title="SYSTEM HEALTH" sub="synthetic streams • GPU/VRAM • CPU" right={<Chip tone="amber">{CAMERA_IDS.filter(id => cameras[id].state === "degraded").length} DEGRADED</Chip>} />
            <div className="space-y-3 p-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between font-mono text-[9px]"><span className="text-zinc-400">MOCK STREAMS</span><span className="text-zinc-500">fps • bitrate • dropped</span></div>
                {CAMERA_IDS.map(id => cameras[id]).map(s => (
                  <div key={s.cameraId} className="mb-1 flex items-center gap-2 rounded bg-[#0e1511] px-2 py-1.5 font-mono text-[9px]">
                    <span title={s.state} className={`h-1.5 w-1.5 rounded-full bg-current ${healthColors[s.state]} ${s.state === "degraded" ? "blink" : ""}`} />
                    <span className="w-16 font-bold text-zinc-200">{s.cameraId}</span>
                    <span className="text-lime-300">{s.decodeFps.toFixed(1)}fps</span><span className="text-zinc-400">{s.bitrateMbps.toFixed(1)} Mbps</span>
                    <span className={`ml-auto ${s.droppedFrames > 10 ? "text-amber-300" : "text-zinc-500"}`}>drop {s.droppedFrames}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <div>
                  <div className="mb-1 flex justify-between font-mono text-[9px]"><span className="flex items-center gap-1 text-zinc-400"><Cpu size={10} /> GPU</span><span><b className="text-white">{metrics.gpu}%</b> • {metrics.temp}°C • {metrics.power}W</span></div>
                  <Bar value={metrics.gpu} color="bg-lime-400" />
                </div>
                <div>
                  <div className="mb-1 flex justify-between font-mono text-[9px]"><span className="flex items-center gap-1 text-zinc-400"><HardDrive size={10} /> VRAM</span><span><b className="text-white">{metrics.vram.toFixed(1)} / 15.9 GB</b> ({((metrics.vram / 15.9) * 100).toFixed(0)}%)</span></div>
                  <Bar value={metrics.vram} max={15.9} color="bg-amber-400" />
                </div>
                <div>
                  <div className="mb-1 flex justify-between font-mono text-[9px]"><span className="flex items-center gap-1 text-zinc-400"><Gauge size={10} /> CPU HOST</span><span><b className="text-white">{metrics.cpu}%</b> • 8 core</span></div>
                  <Bar value={metrics.cpu} color="bg-cyan-400" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1.5 font-mono text-center text-[9px]">
                <div className="rounded bg-[#0e1511] py-1.5"><div className="text-zinc-500">INFER</div><div className="text-[11px] font-bold text-white">{latencyLabel(medianLatency)}</div></div>
                <div className="rounded bg-[#0e1511] py-1.5"><div className="text-zinc-500">QUEUE</div><div className="text-[11px] font-bold text-white">12</div></div>
                <div className="rounded bg-[#0e1511] py-1.5"><div className="text-zinc-500">UPTIME</div><div className="text-[11px] font-bold text-lime-300">14d 6h</div></div>
              </div>
            </div>
          </div>

          {/* PTZ */}
          <div className="overflow-hidden rounded-lg border border-[#1c2a21] bg-[#0b100d]">
            <PanelHead icon={Crosshair} title="PTZ ANGLE — BUFFER" sub="dome dapat berubah • cek referensi" right={<Chip tone={ptzStatus.tone}>{ptzStatus.label}</Chip>} />
            <div className="p-3">
              <div className="flex items-center gap-3">
                <div className="relative flex h-20 w-20 shrink-0 items-center justify-center rounded-full border-2 border-[#24352b] bg-[#0e1511]">
                  <div className="absolute inset-1 rounded-full border border-dashed border-[#24352b]" />
                  <div className="absolute h-[2px] w-full bg-lime-400/30" style={{ transform: `rotate(${ptzAngle - 90}deg)`, transformOrigin: "center" }} />
                  <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-lime-400" />
                  <span className="absolute -top-1 left-1/2 -translate-x-1/2 font-mono text-[7px] text-zinc-500">0°</span>
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 font-mono text-[7px] text-zinc-500">180°</span>
                  <span className="absolute left-1 top-1/2 -translate-y-1/2 font-mono text-[7px] text-zinc-500">270°</span>
                  <span className="absolute right-1 top-1/2 -translate-y-1/2 font-mono text-[7px] text-zinc-500">90°</span>
                </div>
                <div className="min-w-0 flex-1 space-y-1.5 font-mono text-[10px]">
                  <div className="flex justify-between"><span className="text-zinc-500">Referensi</span><b className="text-zinc-200">{PTZ_REFERENCE_DEGREES}°</b></div>
                  <div className="flex justify-between"><span className="text-zinc-500">Saat ini</span><b className="text-lime-300">{ptzAngle}°</b></div>
                  <div className="flex justify-between"><span className="text-zinc-500">Delta</span><b className={ptzState === "reference-valid" ? "text-lime-300" : ptzDelta <= 15 ? "text-amber-300" : "text-red-300"}>{ptzDelta}°</b></div>
                  <div className="flex justify-between"><span className="text-zinc-500">Zoom</span><b className="text-zinc-200">4.2×</b></div>
                </div>
              </div>
              <input type="range" aria-label="Buffer PTZ angle in degrees" min={0} max={360} value={ptzAngle} onChange={e => setPtzAngle(Number(e.target.value))} className="mt-3 w-full" />
              <div className="mt-1 flex justify-between font-mono text-[8px] text-zinc-600"><span>0°</span><span className="text-lime-400">▲ ref {PTZ_REFERENCE_DEGREES}°</span><span>360°</span></div>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {[["Gate", PTZ_REFERENCE_DEGREES], ["Buffer", 218], ["Yard", 305]].map(([n, a]) => (
                  <button key={n as string} onClick={() => { setPtzAngle(a as number); showToast(`PTZ → ${n} ${a}°`); }} className={`rounded border py-1.5 font-mono text-[9px] font-bold ${ptzAngle === a ? "border-lime-400 bg-lime-400/15 text-lime-300" : "border-[#24352b] bg-[#0e1511] text-zinc-400 hover:text-white"}`}>{n} {a}°</button>
                ))}
              </div>
              <p className="mt-2 text-[9px] leading-relaxed text-zinc-500">Geser slider untuk simulasi dome bergerak. Badge berubah: <b className="text-lime-300">OK ≤3°</b> • <b className="text-amber-300">MOVED ≤15°</b> • <b className="text-red-300">PARTIAL &gt;15°</b>.</p>
            </div>
          </div>

          {/* Alerts */}
          <div className="overflow-hidden rounded-lg border border-[#1c2a21] bg-[#0b100d]">
            <PanelHead icon={AlertTriangle} title="ALERTS" sub="perlu perhatian operator" right={<Chip tone="red">{alerts.filter(a => !a.ack).length} AKTIF</Chip>} />
            <div className="space-y-1.5 p-2">
              {alerts.map(a => (
                <div key={a.id} className={`rounded-md border p-2 ${a.ack ? "border-[#16211a] bg-[#0e1511] opacity-50" : a.sev === "HIGH" ? "border-red-400/30 bg-red-400/5" : a.sev === "MED" ? "border-amber-400/30 bg-amber-400/5" : "border-[#24352b] bg-[#0e1511]"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5"><Chip tone={a.sev === "HIGH" ? "red" : a.sev === "MED" ? "amber" : "zinc"}>{a.sev}</Chip><span className="font-mono text-[8px] text-zinc-500">{a.time}</span></div>
                      <div className="mt-1 text-[11px] font-bold leading-tight text-zinc-100">{a.title}</div>
                      <div className="mt-0.5 text-[9px] leading-relaxed text-zinc-500">{a.desc}</div>
                    </div>
                    {!a.ack && <button onClick={() => { setAlerts(prev => prev.map(x => x.id === a.id ? { ...x, ack: true } : x)); showToast("Alert di-ack ✓"); }} className="shrink-0 rounded bg-[#16211a] px-2 py-1 font-mono text-[8px] font-bold text-zinc-300 hover:bg-lime-400 hover:text-black">ACK</button>}
                    {a.ack && <Check size={13} className="shrink-0 text-lime-400" />}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>

      {/* ===== BOTTOM: REVIEW + TRAINING ===== */}
      <section className="grid grid-cols-12 gap-2 p-2 pt-0">
        {/* REVIEW */}
        <div className="col-span-12 overflow-hidden rounded-lg border border-[#1c2a21] bg-[#0b100d] xl:col-span-7">
          <PanelHead icon={Eye} title="REVIEW — MANUAL / AUTO CONSENSUS" sub="simulated models • threshold • keyboard A / R / L" right={
            <div className="flex items-center gap-2">
              <Chip tone="cyan">AUTO {autoCount}/{REVIEW_ITEMS.length}</Chip>
              <Chip tone="amber">MANUAL {REVIEW_ITEMS.length - autoCount}</Chip>
            </div>
          } />
          {/* threshold */}
          <div className="flex flex-wrap items-center gap-3 border-b border-[#16211a] bg-[#0e1511] px-3 py-2">
            <label htmlFor="consensus-threshold" className="flex items-center gap-1.5 font-mono text-[9px] text-zinc-400"><Brain size={12} className="text-cyan-300" /> CONSENSUS THRESHOLD</label>
            <input id="consensus-threshold" type="range" min={0.5} max={0.98} step={0.01} value={threshold} onChange={e => setThreshold(Number(e.target.value))} className="w-40" />
            <span className="rounded bg-cyan-400/15 border border-cyan-400/30 px-2 py-0.5 font-mono text-[11px] font-bold text-cyan-300">{threshold.toFixed(2)}</span>
            <span className="font-mono text-[9px] text-zinc-500">≥ threshold + model agreement → <b className="text-lime-300">AUTO-APPROVE</b> • di bawah → <b className="text-amber-300">MANUAL QUEUE</b></span>
            <span className="ml-auto hidden items-center gap-1 font-mono text-[9px] text-zinc-500 md:flex"><Keyboard size={12} /> A approve • R reject • L relabel • J/K pindah</span>
          </div>

          <div className="grid grid-cols-1 gap-0 md:grid-cols-5">
            {/* crop */}
            <div className="relative bg-black md:col-span-3">
              <div className="scanlines relative aspect-[16/10] overflow-hidden">
                <SyntheticFeed />
                <div className="absolute left-[22%] top-[24%] h-[52%] w-[56%] rounded border-2 border-lime-400 shadow-[0_0_0_1px_rgba(0,0,0,.6)]">
                  <span className="absolute -top-5 left-0 rounded bg-lime-400 px-1.5 py-0.5 font-mono text-[8px] font-extrabold text-black">{item.proposed === "truck_container" ? "CONTAINER" : "EMPTY"} • {Math.min(item.modelAConf, item.modelBConf).toFixed(2)}</span>
                </div>
                <div className="absolute right-2 top-2 flex gap-1.5">
                  <Chip tone={item.agree ? "lime" : "amber"}>{item.agree ? "✓ CONSENSUS" : "⚠ DISAGREE"}</Chip>
                  <Chip tone="zinc">{item.id}</Chip>
                </div>
                <div className="absolute bottom-2 left-2 right-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[9px]">
                  <span className="rounded bg-black/70 px-2 py-1 text-zinc-300">{item.cp} • {item.time} • {item.track} • plat {item.plate}</span>
                  <span className="rounded bg-black/70 px-2 py-1 text-zinc-400">crop 640×400 • ROI GATE</span>
                </div>
              </div>
              {/* queue strip */}
              <div className="flex gap-1.5 overflow-x-auto border-t border-[#16211a] bg-[#0e1511] p-2">
                {REVIEW_ITEMS.map((r, i) => (
                  <button key={r.id} onClick={() => setReviewIdx(i)} className={`relative h-12 w-16 shrink-0 overflow-hidden rounded border-2 ${i === reviewIdx % REVIEW_ITEMS.length ? "border-lime-400" : "border-transparent opacity-60 hover:opacity-100"}`}>
                    <SyntheticFeed compact />
                    <span className={`absolute bottom-0 left-0 right-0 px-0.5 py-px text-center font-mono text-[7px] font-bold ${r.proposed === "truck_container" ? "bg-lime-400 text-black" : "bg-amber-400 text-black"}`}>{r.proposed === "truck_container" ? "CONT" : "EMPTY"}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* detail */}
            <div className="flex flex-col p-3 md:col-span-2">
              <div className="text-[9px] font-bold tracking-[0.16em] text-zinc-500">PROPOSED LABEL</div>
              <div className={`mt-1 rounded-md border px-3 py-2 ${item.proposed === "truck_container" ? "border-lime-400/40 bg-lime-400/10" : "border-amber-400/40 bg-amber-400/10"}`}>
                <div className={`font-mono text-[16px] font-extrabold ${item.proposed === "truck_container" ? "text-lime-300" : "text-amber-300"}`}>{item.proposed}</div>
                <div className="font-mono text-[9px] text-zinc-500">{item.agree ? "Simulated model agreement" : "Simulated model disagreement"}</div>
              </div>

              <div className="mt-3 space-y-2">
                <div>
                  <div className="mb-1 flex justify-between font-mono text-[9px]"><span className="text-zinc-400">Model A <b className="text-zinc-200">{item.modelA}</b></span><b className="text-white">{item.modelAConf.toFixed(2)}</b></div>
                  <Bar value={item.modelAConf} max={1} color="bg-lime-400" />
                </div>
                <div>
                  <div className="mb-1 flex justify-between font-mono text-[9px]"><span className="text-zinc-400">Model B <b className="text-zinc-200">{item.modelB}</b></span><b className="text-white">{item.modelBConf.toFixed(2)}</b></div>
                  <Bar value={item.modelBConf} max={1} color="bg-cyan-400" />
                </div>
                <div className="flex justify-between font-mono text-[9px] text-zinc-500"><span>Threshold {threshold.toFixed(2)}</span><span className={Math.min(item.modelAConf, item.modelBConf) >= threshold && item.agree ? "text-lime-300" : "text-amber-300"}>{Math.min(item.modelAConf, item.modelBConf) >= threshold && item.agree ? "→ AUTO-APPROVE" : "→ MANUAL REVIEW"}</span></div>
              </div>

              {/* actions */}
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                <button onClick={() => doReview("approve")} className="flex flex-col items-center gap-0.5 rounded-md bg-lime-400 py-2 font-mono text-[10px] font-extrabold text-black hover:bg-lime-300"><Check size={14} /> APPROVE <span className="rounded bg-black/20 px-1 text-[8px]">A</span></button>
                <button onClick={() => doReview("reject")} className="flex flex-col items-center gap-0.5 rounded-md bg-red-500 py-2 font-mono text-[10px] font-extrabold text-white hover:bg-red-400"><X size={14} /> REJECT <span className="rounded bg-black/20 px-1 text-[8px]">R</span></button>
                <button onClick={() => setRelabelOpen(o => !o)} className={`flex flex-col items-center gap-0.5 rounded-md border py-2 font-mono text-[10px] font-extrabold ${relabelOpen ? "border-amber-400 bg-amber-400 text-black" : "border-amber-400/50 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20"}`}><Sparkles size={14} /> RELABEL <span className="rounded bg-black/20 px-1 text-[8px]">L</span></button>
              </div>
              {relabelOpen && (
                <div className="slide-in mt-2 rounded-md border border-amber-400/40 bg-amber-400/5 p-2">
                  <div className="mb-1.5 font-mono text-[9px] font-bold text-amber-300">PILIH LABEL BARU:</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["truck_container", "truck_empty"] as Label[]).map(l => (
                      <button key={l} onClick={() => setRelabelChoice(l)} className={`rounded border py-1.5 font-mono text-[9px] font-bold ${relabelChoice === l ? (l === "truck_container" ? "border-lime-400 bg-lime-400 text-black" : "border-amber-400 bg-amber-400 text-black") : "border-[#24352b] text-zinc-400"}`}>{l}</button>
                    ))}
                  </div>
                  <button onClick={() => doReview("relabel")} className="mt-1.5 w-full rounded bg-amber-400 py-1.5 font-mono text-[10px] font-extrabold text-black">SIMPAN RELABEL →</button>
                </div>
              )}

              {/* progress */}
              <div className="mt-auto pt-3">
                <div className="mb-1 flex justify-between font-mono text-[9px]"><span className="text-zinc-400">PROGRESS REVIEW</span><span><b className="text-white">{reviewed.toLocaleString("id-ID")}</b> / 3000</span></div>
                <div className="relative h-2.5 overflow-hidden rounded-full bg-[#1a2620]">
                  <div className="h-full bg-gradient-to-r from-lime-500 to-lime-300 transition-all duration-500" style={{ width: `${(reviewed / 3000) * 100}%` }} />
                  {[1000, 2000].map(m => <span key={m} className="absolute top-0 h-full w-px bg-white/60" style={{ left: `${(m / 3000) * 100}%` }} />)}
                </div>
                <div className="mt-1 flex justify-between font-mono text-[8px] text-zinc-600"><span>0</span><span className={reviewed >= 1000 ? "text-lime-300" : ""}>✓ 1000</span><span className={reviewed >= 2000 ? "text-lime-300" : ""}>{reviewed >= 2000 ? "✓" : "○"} 2000</span><span>3000</span></div>
                <div className="mt-2 grid grid-cols-3 gap-1.5 text-center font-mono text-[9px]">
                  <div className="rounded bg-lime-400/10 py-1.5"><div className="text-lime-300">APPROVED</div><b className="text-[12px] text-white">{counts.approved.toLocaleString("id-ID")}</b></div>
                  <div className="rounded bg-red-400/10 py-1.5"><div className="text-red-300">REJECTED</div><b className="text-[12px] text-white">{counts.rejected}</b></div>
                  <div className="rounded bg-amber-400/10 py-1.5"><div className="text-amber-300">RELABELED</div><b className="text-[12px] text-white">{counts.relabeled}</b></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* SELF-TRAINING */}
        <div className="col-span-12 overflow-hidden rounded-lg border border-[#1c2a21] bg-[#0b100d] xl:col-span-5">
          <PanelHead icon={Database} title="SELF-TRAINING — DATASET & MODEL" sub="dataset per class • eval • promote / rollback • schedule" right={<Chip tone="lime">RUN #47 SELESAI</Chip>} />
          <div className="space-y-3 p-3">
            {/* dataset */}
            <div>
              <div className="mb-2 flex items-center justify-between font-mono text-[9px]"><span className="font-bold tracking-wider text-zinc-400">DATASET PER CLASS</span><span className="text-zinc-500">total 8,537 • train/val 85/15</span></div>
              {[
                { label: "truck_container", n: 4821, pct: 56, color: "bg-lime-400", text: "text-lime-300" },
                { label: "truck_empty", n: 3104, pct: 36, color: "bg-amber-400", text: "text-amber-300" },
                { label: "hard_negative", n: 612, pct: 7, color: "bg-red-400", text: "text-red-300" },
              ].map(d => (
                <div key={d.label} className="mb-2">
                  <div className="mb-1 flex justify-between font-mono text-[10px]"><span className={d.text}>{d.label}</span><span><b className="text-white">{d.n.toLocaleString("id-ID")}</b> <span className="text-zinc-500">({d.pct}%)</span></span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#1a2620]"><div className={`h-full ${d.color}`} style={{ width: `${d.pct}%` }} /></div>
                </div>
              ))}
              <div className="flex gap-1.5 font-mono text-[8px] text-zinc-500"><span className="rounded bg-[#16211a] px-1.5 py-1">+128 baru hari ini</span><span className="rounded bg-[#16211a] px-1.5 py-1">augment: flip • brightness</span><span className="rounded bg-[#16211a] px-1.5 py-1">dedup: pHash ✓</span></div>
            </div>

            {/* last run + eval */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md border border-[#16211a] bg-[#0e1511] p-2.5">
                <div className="font-mono text-[9px] font-bold tracking-wider text-zinc-500">LAST RUN</div>
                <div className="mt-1 font-mono text-[13px] font-extrabold text-white">RUN #47 • {modelVer}</div>
                <div className="mt-0.5 font-mono text-[9px] leading-relaxed text-zinc-500">14 Mei 2026 • 02:14 WIB<br />durasi 42 mnt • 50 epoch<br />dataset 8,537 img</div>
                <div className="mt-2 flex gap-1"><Chip tone="lime">mAP50 0.941</Chip><Chip tone="cyan">P 0.93</Chip><Chip tone="cyan">R 0.92</Chip></div>
              </div>
              <div className="rounded-md border border-[#16211a] bg-[#0e1511] p-2.5">
                <div className="font-mono text-[9px] font-bold tracking-wider text-zinc-500">EVAL vs PREVIOUS</div>
                <table className="mt-1 w-full font-mono text-[9px]">
                  <thead><tr className="text-zinc-500"><th className="text-left font-normal">metric</th><th className="font-normal">{modelVer}</th><th className="font-normal">v4.1.0</th><th className="font-normal">Δ</th></tr></thead>
                  <tbody className="text-zinc-300">
                    <tr><td>mAP50</td><td className="text-center text-lime-300">0.941</td><td className="text-center">0.918</td><td className="text-center text-lime-300">+0.023</td></tr>
                    <tr><td>mAP50-95</td><td className="text-center text-lime-300">0.782</td><td className="text-center">0.751</td><td className="text-center text-lime-300">+0.031</td></tr>
                    <tr><td>latency</td><td className="text-center text-lime-300">38ms</td><td className="text-center">41ms</td><td className="text-center text-lime-300">-3ms</td></tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* promote / rollback */}
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => { setModelVer("v4.2.1"); showToast("✓ Simulated promotion to v4.2.1"); }} className="flex items-center justify-center gap-1.5 rounded-md bg-lime-400 py-2.5 font-mono text-[11px] font-extrabold text-black hover:bg-lime-300"><ArrowUpRight size={14} /> PROMOTE v4.2.1</button>
              <button onClick={() => { setModelVer("v4.1.0"); showToast("↩ Rollback ke v4.1.0"); }} className="flex items-center justify-center gap-1.5 rounded-md border border-[#24352b] bg-[#16211a] py-2.5 font-mono text-[11px] font-extrabold text-zinc-200 hover:border-amber-400/50"><RotateCcw size={14} /> ROLLBACK v4.1.0</button>
            </div>
            <div className="flex items-center justify-between rounded bg-[#0e1511] px-2.5 py-2 font-mono text-[9px]">
              <span className="text-zinc-400">Aktif: <b className="text-lime-300">{modelVer}</b> • sebelumnya v4.1.0</span>
              <span className="flex items-center gap-1 text-zinc-500"><GitBranch size={11} /> main ← staging</span>
            </div>

            {/* schedule */}
            <div className="rounded-md border border-[#16211a] bg-[#0e1511] p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-mono text-[9px] font-bold tracking-wider text-zinc-400"><CalendarClock size={12} className="text-cyan-300" /> SCHEDULE SELF-TRAINING</span>
                <button aria-label="Schedule self-training" aria-pressed={scheduleOn} onClick={() => setScheduleOn(s => !s)} className={`relative h-5 w-9 rounded-full ${scheduleOn ? "bg-lime-400" : "bg-[#24352b]"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${scheduleOn ? "left-[18px]" : "left-0.5"}`} /></button>
              </div>
              <div className="mt-2 space-y-1.5 font-mono text-[10px]">
                <div className="flex justify-between"><span className="text-zinc-500">Cron</span><b className="text-zinc-200">0 2 * * * (02:00 WIB)</b></div>
                <div className="flex justify-between"><span className="text-zinc-500">Next run</span><b className="text-cyan-300">15 Mei • 02:00 WIB (11j 38m)</b></div>
                <div className="flex justify-between"><span className="text-zinc-500">Auto-promote</span><b className="text-zinc-200">mAP50 &gt; 0.93 &amp; latency &lt; 45ms</b></div>
              </div>
              <div className="mt-2 flex items-center justify-between rounded bg-[#16211a] px-2 py-1.5 font-mono text-[9px]">
                <span className="text-zinc-400">Auto-promote aktif?</span>
                <button onClick={() => setAutoPromote(a => !a)} className={`rounded px-2 py-0.5 font-bold ${autoPromote ? "bg-lime-400 text-black" : "bg-[#24352b] text-zinc-400"}`}>{autoPromote ? "ON" : "OFF"}</button>
              </div>
              <button onClick={() => showToast("▶ Training manual dimulai • RUN #48 (mock)")} className="mt-2 w-full rounded border border-cyan-400/40 bg-cyan-400/10 py-2 font-mono text-[10px] font-bold text-cyan-300 hover:bg-cyan-400/20">▶ RUN TRAINING SEKARANG (MANUAL)</button>
            </div>
          </div>
        </div>
      </section>

      {/* footer */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#16211a] px-3 py-2 font-mono text-[8px] text-zinc-600">
        <span>TRUCK FLOW OPS • <b className="text-zinc-400">SYNTHETIC ONLY</b> — no operational metrics, footage, or backend</span>
        <span className="flex items-center gap-2"><span className="flex items-center gap-1"><Shield size={10} className="text-lime-400" /> public demo</span><span>{wib} WIB</span></span>
      </footer>

      {toast && <div className="slide-in fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md border border-lime-400/40 bg-[#0b100d] px-4 py-2.5 font-mono text-[11px] font-bold text-lime-200 shadow-2xl shadow-black/60">{toast}</div>}
    </div>
  );
}
