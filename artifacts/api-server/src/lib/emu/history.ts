import { mkdirSync, openSync, closeSync, writeFileSync, readFileSync, renameSync, fsyncSync, unlinkSync } from "node:fs";
import path from "node:path";
import { dataDirectory, type StoredMeter, type Meter } from "./store";
import { energyTimezone, kwhToWh } from "./energy-accounting";
import { appendHistory, emptyHistory, historyPoints, historyInterval, historyWindow, type HistoryState } from "./history-model";

const directory = path.join(dataDirectory, "history");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const cache = new Map<string, HistoryState>();
const filename = (id: string) => path.join(directory, `meter-${encodeURIComponent(id)}.json`);
function load(id: string): HistoryState {
  const existing = cache.get(id);
  if (existing) return existing;
  try {
    const parsed = JSON.parse(readFileSync(filename(id), "utf8")) as HistoryState;
    if (parsed.version !== 1 || !Array.isArray(parsed.buckets)) throw new Error("Ungültiges Verlaufsformat.");
    cache.set(id, parsed);
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Der gespeicherte Messverlauf ist nicht lesbar.");
    return emptyHistory();
  }
}
export function recordHistory(stored: StoredMeter, meter: Meter) {
  if (stored.demo) return;
  const power = meter.readings.find(reading => reading.key === "power")?.value;
  const energy = meter.readings.find(reading => reading.key === "energy_import")?.value;
  const valid = meter.status === "online";
  const energyWh = valid && energy !== undefined && energy !== null ? kwhToWh(energy)?.toString() || null : null;
  const next = appendHistory(load(stored.id), {
    time: valid && meter.lastSeen ? Date.parse(meter.lastSeen) : Date.now(),
    powerW: valid && typeof power === "number" && Number.isFinite(power) ? power : null,
    energyWh, interval: stored.interval,
  });
  const target = filename(stored.id);
  const fd = openSync(`${target}.tmp`, "w", 0o600);
  try { writeFileSync(fd, JSON.stringify(next)); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(`${target}.tmp`, target);
  const dir = openSync(directory, "r");
  try { fsyncSync(dir); } finally { closeSync(dir); }
  cache.set(stored.id, next);
}
export function deleteHistory(id: string) {
  try { unlinkSync(filename(id)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  cache.delete(id);
}
export function getHistory(stored: StoredMeter, now = Date.now()) {
  let state: HistoryState;
  if (stored.demo) {
    // Entirely separate synthetic series: never persisted or used for accounting.
    state = emptyHistory();
    const index = stored.id === "demo-heat" ? 1 : stored.id === "demo-garage" ? 2 : 0;
    const first = Math.floor((now - historyWindow - historyInterval) / historyInterval) * historyInterval;
    let energyWh = 1000000n;
    for (let time = first; time <= now; time += 60000) {
      const hour = new Date(time).getUTCHours();
      const wave = Math.sin(time / 1800000 + index);
      const powerW = index === 2 ? (hour >= 18 && hour < 23 ? 7200 + wave * 160 : 70) :
        index === 1 ? 1000 + Math.max(0, wave) * 1900 : 700 + Math.max(0, Math.sin((hour - 6) / 24 * Math.PI * 2)) * 1700 + Math.abs(wave) * 600;
      energyWh += BigInt(Math.round(powerW / 60));
      state = appendHistory(state, { time, powerW, energyWh: energyWh.toString(), interval: 60 });
    }
  } else state = load(stored.id);
  return {
    meterId: stored.id, demo: stored.demo, timezone: energyTimezone,
    from: new Date(now - historyWindow).toISOString(), to: new Date(now).toISOString(),
    recordingSince: state.since, resolutionMinutes: 15,
    points: historyPoints(state, now),
  };
}
