import { readMeter } from "./modbus";
import { store, view, snapshots, activity, withPeriod, type StoredMeter, type Meter } from "./store";
import { configureMqtt, discoverMeter, publishMeter, stopMqtt } from "./mqtt";
import { logger } from "../logger";
import { accountEnergy, emptyPeriods } from "./energy-accounting";
import { recordHistory } from "./history";

const inflight = new Map<string, Promise<Meter>>();
const nextPoll = new Map<string, number>();
export function resetMeter(id: string) {
  snapshots.delete(id);
  nextPoll.delete(id);
}
export function poll(stored: StoredMeter): Promise<Meter> {
  if (stored.demo || !stored.enabled) return Promise.resolve(view(stored));
  const existing = inflight.get(stored.id);
  if (existing) return existing;
  if (inflight.size >= 4) return Promise.reject(new Error("Vier Zähler werden bereits abgefragt. Bitte kurz warten."));
  const promise = (async () => {
    const previous = snapshots.get(stored.id);
    let current: Meter;
    try {
      const result = await readMeter(stored);
      if (store.meters().find(m => m.id === stored.id) !== stored) return view(stored);
      const now = new Date();
      const accounting = accountEnergy(result.readings, store.ledger(stored.id), now, stored.interval);
      // Persist accepted high-water marks BEFORE making them visible or publishing.
      store.saveLedger(stored.id, accounting.ledger);
      current = { ...stored, location: stored.location || "", status: "online", error: result.warning, lastSeen: now.toISOString(), readings: accounting.readings, periodEnergy: null, periodStartedAt: stored.resetAt || null,
        energyPeriods: accounting.periods, energyWarning: accounting.warning };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unbekannter Verbindungsfehler";
      current = { ...stored, location: stored.location || "", status: "offline", error: message, lastSeen: previous?.lastSeen || null, readings: previous?.readings || [], periodEnergy: null, periodStartedAt: stored.resetAt || null,
        energyPeriods: emptyPeriods(), energyWarning: null };
    }
    // Ignore results for a deleted or edited configuration.
    if (store.meters().find(m => m.id === stored.id) !== stored) return view(stored);
    current = withPeriod(current, stored);
    snapshots.set(stored.id, current);
    try { recordHistory(stored, current); }
    catch (err) { logger.error({ err, meterId: stored.id }, "Messverlauf konnte nicht gespeichert werden"); }
    if (previous?.status !== current.status) {
      activity(current.status === "online" ? `${stored.name}: Modbus-Verbindung hergestellt.` : `${stored.name}: ${current.error}`, current.status === "online" ? "success" : "error");
    }
    if (current.error && current.error !== previous?.error) {
      logger.warn({ meterId: stored.id, error: current.error }, "Modbus-Abfrage unvollständig oder fehlgeschlagen");
      if (current.status === "online") activity(`${stored.name}: ${current.error}`, "error");
    }
    try {
      if (current.status === "online" && (previous?.status !== "online" || previous.readings.filter(r => r.value !== null).length !== current.readings.filter(r => r.value !== null).length))
        await discoverMeter(stored);
      await publishMeter(current);
    } catch {
      activity(`${stored.name}: MQTT-Übertragung fehlgeschlagen.`, "error");
    }
    return current;
  })().finally(() => {
    inflight.delete(stored.id);
    nextPoll.set(stored.id, Date.now() + stored.interval * 1000);
  });
  inflight.set(stored.id, promise);
  return promise;
}
let timer: NodeJS.Timeout | undefined;
export function startBridge() {
  void configureMqtt().catch((err) => logger.error({ err }, "MQTT startup failed"));
  timer = setInterval(() => {
    for (const meter of store.meters()) {
      if (inflight.size >= 4) break;
      if (meter.enabled && !meter.demo && !inflight.has(meter.id) && (nextPoll.get(meter.id) || 0) <= Date.now())
        void poll(meter).catch(err => logger.warn({ err }, "Meter polling failed"));
    }
  }, 1000);
  timer.unref();
}
export async function stopBridge() {
  if (timer) clearInterval(timer);
  await stopMqtt();
}
