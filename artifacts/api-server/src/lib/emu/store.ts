import { readFileSync, writeFileSync, renameSync, mkdirSync, openSync, fsyncSync, closeSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { CreateMeterBody, GetMeterResponse, UpdateMqttBody } from "@workspace/api-zod";
import { registers } from "./registers";
import { calendarView, kwhToWh, whToKwh, type EnergyLedger } from "./energy-accounting";

export type MeterInput = z.infer<typeof CreateMeterBody>;
export type Meter = z.infer<typeof GetMeterResponse>;
export type MqttInput = z.infer<typeof UpdateMqttBody>;
export type MqttConfig = Omit<MqttInput, "password" | "clearPassword">;
export type StoredMeter = MeterInput & { id: string; demo: boolean; baseline?: string; resetAt?: string };
interface State { meters: StoredMeter[]; mqtt: MqttConfig; mqttPassword?: string; discoveredIds?: string[]; energyLedgers?: Record<string, EnergyLedger> }
const dir = process.env.EMU_DATA_DIR || path.resolve(process.cwd(), "data");
export const dataDirectory = dir;
const file = path.join(dir, "emu-config.json");
mkdirSync(dir, { recursive: true, mode: 0o700 });
let state: State;
try {
  state = JSON.parse(readFileSync(file, "utf8")) as State;
  if (!Array.isArray(state.meters) || !state.mqtt) throw new Error("Ungültige Konfigurationsdatei");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  state = {
    meters: process.env.NODE_ENV === "production" ? [] : [
      { id: "demo-house", name: "Hausanschluss", location: "Technikraum", host: "192.168.1.100", port: 502, unitId: 1, interval: 10, enabled: true, mqttEnabled: false, demo: true },
      { id: "demo-heat", name: "Wärmepumpe", location: "Heizungsraum", host: "192.168.1.101", port: 502, unitId: 1, interval: 10, enabled: true, mqttEnabled: false, demo: true },
      { id: "demo-garage", name: "Wallbox", location: "Garage", host: "192.168.1.102", port: 502, unitId: 1, interval: 10, enabled: true, mqttEnabled: false, demo: true },
    ],
    mqtt: {
      host: process.env.EMU_MQTT_HOST || "",
      port: Number(process.env.EMU_MQTT_PORT) || 1883,
      username: process.env.EMU_MQTT_USER || "",
      tls: false, enabled: !!process.env.EMU_MQTT_HOST,
      discoveryPrefix: "homeassistant", topicPrefix: "emu_connect",
    },
  };
  persist();
}
function persist() {
  const fd = openSync(`${file}.tmp`, "w", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(state, null, 2));
    fsyncSync(fd);
  } finally { closeSync(fd); }
  renameSync(`${file}.tmp`, file);
  const directory = openSync(dir, "r");
  try { fsyncSync(directory); } finally { closeSync(directory); }
}
export const store = {
  meters: () => state.meters,
  mqtt: () => state.mqtt,
  // undefined means legacy startup credential; "" explicitly disables that fallback.
  mqttPassword: () => state.mqttPassword ?? (process.env.EMU_MQTT_PASSWORD || ""),
  add(input: MeterInput) {
    const meter = { ...input, id: randomUUID(), demo: false };
    state.meters.push(meter);
    persist();
    return meter;
  },
  update(id: string, input: MeterInput) {
    const index = state.meters.findIndex(m => m.id === id);
    if (index < 0) return undefined;
    // Editing a demonstration device creates a REAL connection, never fake success.
    const old = state.meters[index]!;
    // The configured meter ID is its accounting identity, not its IP address.
    // Moving a meter to a new address must never erase its high-water protection.
    state.meters[index] = { ...input, id, demo: false, baseline: old.baseline, resetAt: old.resetAt };
    persist();
    return state.meters[index];
  },
  setBaseline(meter: StoredMeter, energy: number | string) {
    if (state.meters.find(m => m.id === meter.id) !== meter) throw new Error("Zählereinstellungen wurden geändert. Bitte erneut versuchen.");
    const oldBaseline = meter.baseline, oldResetAt = meter.resetAt;
    meter.baseline = String(energy);
    meter.resetAt = new Date().toISOString();
    try { persist(); } catch (error) {
      meter.baseline = oldBaseline;
      meter.resetAt = oldResetAt;
      throw error;
    }
  },
  remove(id: string) {
    state.meters = state.meters.filter(m => m.id !== id);
    if (state.energyLedgers) delete state.energyLedgers[id];
    persist();
  },
  ledger: (id: string) => state.energyLedgers?.[id],
  saveLedger(id: string, ledger: EnergyLedger) {
    state.energyLedgers ||= {};
    if (JSON.stringify(state.energyLedgers[id]) === JSON.stringify(ledger)) return;
    const previous = state.energyLedgers[id];
    state.energyLedgers[id] = ledger;
    try { persist(); } catch (error) {
      if (previous) state.energyLedgers[id] = previous;
      else delete state.energyLedgers[id];
      throw error;
    }
  },
  setMqtt(input: MqttInput) {
    const { password, clearPassword, ...config } = input;
    if (clearPassword && password !== undefined) {
      throw new Error("Neues Passwort und Passwort entfernen nicht gleichzeitig verwenden.");
    }
    const previous = state;
    state = {
      ...state, mqtt: config,
      // Capture legacy credentials on first UI save so later option changes
      // cannot unexpectedly replace the UI's saved authentication.
      mqttPassword: clearPassword ? "" : password ?? store.mqttPassword(),
    };
    try { persist(); } catch (error) { state = previous; throw error; }
  },
  discovered: () => state.discoveredIds || [],
  markDiscovered(id: string) {
    if (state.discoveredIds?.includes(id)) return;
    state.discoveredIds = [...(state.discoveredIds || []), id];
    persist();
  },
  forgetDiscovered(id: string) {
    state.discoveredIds = (state.discoveredIds || []).filter(value => value !== id);
    persist();
  },
};
export const snapshots = new Map<string, Meter>();
export const activities: { id: string; time: string; message: string; level: "info" | "success" | "error" }[] = [];
export function activity(message: string, level: "info" | "success" | "error" = "info") {
  activities.unshift({ id: randomUUID(), time: new Date().toISOString(), message, level });
  activities.splice(100);
}
function demoValue(key: string, index: number): number | string | null {
  const power = [3842, 2140, 7360][index]!;
  const values: Record<string, number> = {
    power, power_l1: Math.round(power * .34), power_l2: Math.round(power * .33), power_l3: Math.round(power * .33),
    energy_import: [18462.718, 4832.429, 2145.602][index]!, energy_export: [2684.392, 0, 0][index]!,
    voltage_l1: 231.4, voltage_l2: 230.8, voltage_l3: 232.1,
    voltage_pair_1: 400.6, voltage_pair_2: 399.8, voltage_pair_3: 401.2,
    current_l1: Number((power * .34 / 231.4).toFixed(2)), current_l2: Number((power * .33 / 230.8).toFixed(2)),
    current_l3: Number((power * .33 / 232.1).toFixed(2)), current: Number((power / 231.4).toFixed(2)),
    power_factor_l1: .99, power_factor_l2: .98, power_factor_l3: .99, frequency: 50,
    reactive_power: 184, reactive_power_l1: 61, reactive_power_l2: 62, reactive_power_l3: 61,
    apparent_power: power + 15, tariff: 1, transformer_ratio: 1, power_failures: 2,
  };
  return values[key] ?? null;
}
export function view(meter: StoredMeter): Meter {
  const snapshot = snapshots.get(meter.id);
  if (snapshot) return withPeriod({ ...snapshot, ...meter, location: meter.location || "" }, meter);
  return {
    ...meter, location: meter.location || "", status: !meter.enabled ? "disabled" : meter.demo ? "demo" : "pending", error: null, lastSeen: null,
    readings: meter.demo ? registers.map(reg => ({ ...reg, value: demoValue(reg.key, Math.max(0, state.meters.filter(m => m.demo).findIndex(m => m.id === meter.id))) })) : [],
    periodEnergy: null, periodStartedAt: meter.resetAt || null,
    energyPeriods: calendarView(state.energyLedgers?.[meter.id], false), energyWarning: null,
  };
}
export function withPeriod(snapshot: Meter, meter: StoredMeter): Meter {
  const energy = snapshot.readings.find(r => r.key === "energy_import")?.value;
  let periodEnergy: number | string | null = null;
  if (meter.baseline !== undefined && energy !== null && energy !== undefined && !meter.demo) {
    const currentWh = kwhToWh(energy), baselineWh = kwhToWh(meter.baseline);
    const difference = currentWh !== null && baselineWh !== null ? currentWh - baselineWh : -1n;
    // A physical meter replacement/rollover invalidates the local baseline;
    // never present a negative consumption or silently reset the baseline.
    if (difference >= 0n) {
      periodEnergy = whToKwh(difference);
    }
  }
  return { ...snapshot, periodEnergy: snapshot.status === "online" ? periodEnergy : null, periodStartedAt: meter.resetAt || null,
    energyPeriods: calendarView(state.energyLedgers?.[meter.id], snapshot.status === "online" && energy !== null && energy !== undefined) };
}
activity("EMU Connect gestartet. Lokales Netzwerk für echte Zählerverbindungen erforderlich.");
