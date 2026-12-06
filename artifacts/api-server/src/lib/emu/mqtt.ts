import mqtt, { type MqttClient } from "mqtt";
import { store, activity, view, type StoredMeter, type Meter, type MqttInput } from "./store";
import { registers, type Register } from "./registers";
import { validateLanHost } from "./modbus";

let client: MqttClient | undefined;
let connected = false;
let error: string | null = null;
const published = new Set<string>();
const periodRegister: Register = { key: "consumption_period", name: "Verbrauch seit Reset", address: 0, words: 0, unit: "kWh", category: "Energie", scale: 1 };
const calendarRegisters = [
  { ...periodRegister, key: "consumption_day", name: "Tagesverbrauch" },
  { ...periodRegister, key: "consumption_month", name: "Monatsverbrauch" },
  { ...periodRegister, key: "consumption_year", name: "Jahresverbrauch" },
];
const discoveryRegisters = [...registers, periodRegister, ...calendarRegisters];
const bridgeTopic = (config = store.mqtt()) => `${config.topicPrefix}/bridge/status`;
const base = (id: string, config = store.mqtt()) => `${config.topicPrefix}/${id}`;
const discoveryTopic = (id: string, reg: Register, config = store.mqtt()) => `${config.discoveryPrefix}/sensor/emu_${id}/${reg.key}/config`;
function validateBrokerHost(host: string) {
  // Supervisor's auto-detected MQTT service may use its internal DNS name.
  // This exception is explicitly provisioned by the trusted app launcher only.
  if (process.env.SUPERVISOR_TOKEN && host === process.env.EMU_MQTT_HOST && /^[a-zA-Z0-9._-]+$/.test(host)) return;
  validateLanHost(host);
}
async function send(topic: string, payload: unknown) {
  if (!client || !connected) throw new Error("MQTT ist nicht verbunden.");
  const current = client;
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      current.publishAsync(topic, typeof payload === "string" ? payload : JSON.stringify(payload), { qos: 1, retain: true }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          current.stream.destroy();
          reject(new Error("MQTT-Bestätigung überschreitet 5 Sekunden."));
        }, 5000);
      }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}
function metadata(reg: Register) {
  if (reg.unit === "kWh") return { device_class: "energy", state_class: "total_increasing" };
  if (reg.unit === "W") return { device_class: "power", state_class: "measurement" };
  if (reg.unit === "V") return { device_class: "voltage", state_class: "measurement" };
  if (reg.unit === "A") return { device_class: "current", state_class: "measurement" };
  if (reg.unit === "Hz") return { device_class: "frequency", state_class: "measurement" };
  if (reg.unit === "VA") return { device_class: "apparent_power", state_class: "measurement" };
  if (reg.unit === "var") return { device_class: "reactive_power", state_class: "measurement" };
  if (reg.key.includes("_time")) return { device_class: "timestamp" };
  if (reg.unit === "kvarh") return { state_class: "total_increasing" };
  return {};
}
export async function publishMeter(meter: Meter) {
  if (!connected || meter.demo || !meter.mqttEnabled || !meter.enabled) return;
  const available = meter.status === "online";
  await send(`${base(meter.id)}/availability`, available ? "online" : "offline");
  if (!available) return;
  const values = {
    ...Object.fromEntries(meter.readings.map(r => [r.key, r.value])), consumption_period: meter.periodEnergy,
    consumption_day: meter.energyPeriods.day.value, consumption_month: meter.energyPeriods.month.value, consumption_year: meter.energyPeriods.year.value,
  };
  await send(`${base(meter.id)}/state`, values);
}
export async function discoverMeter(stored: StoredMeter) {
  if (stored.demo || !stored.enabled || !stored.mqttEnabled) return 0;
  const meter = view(stored);
  // Only announce readings actually supported by a successfully read meter.
  const supported = new Set(meter.readings.filter(r => r.value !== null).map(r => r.key));
  let count = 0;
  for (const reg of discoveryRegisters) {
    if (reg.address === 0 ? !supported.has("energy_import") : !supported.has(reg.key)) continue;
    await send(discoveryTopic(meter.id, reg), {
      name: reg.name, unique_id: `emu_${meter.id}_${reg.key}`,
      state_topic: `${base(meter.id)}/state`,
      value_template: `{{ value_json.${reg.key} if value_json.${reg.key} is not none else 'None' }}`,
      ...(reg.unit ? { unit_of_measurement: reg.unit } : {}),
      availability: [
        { topic: bridgeTopic() },
        { topic: `${base(meter.id)}/availability` },
        { topic: `${base(meter.id)}/state`, value_template: `{{ 'online' if value_json.${reg.key} is defined and value_json.${reg.key} is not none else 'offline' }}` },
      ],
      availability_mode: "all",
      expire_after: Math.max(60, stored.interval * 3),
      device: { identifiers: [`emu_${meter.id}`], name: meter.name, manufacturer: "EMU Electronic AG", model: "Professional TCP/IP", suggested_area: meter.location || undefined },
      origin: { name: "EMU Connect", sw_version: "0.05" },
      entity_category: reg.category === "Diagnose" || reg.category === "Min / Max" ? "diagnostic" : undefined,
      ...metadata(reg),
    });
    published.add(`${meter.id}/${reg.key}`);
    store.markDiscovered(meter.id);
    count++;
  }
  await publishMeter(meter);
  return count;
}
export async function discoverAll() {
  if (!connected) throw new Error("MQTT ist nicht verbunden. Bitte zuerst den Broker einrichten.");
  let count = 0;
  for (const meter of store.meters()) count += await discoverMeter(meter);
  activity(`MQTT Discovery gesendet: ${count} Entitäten.`, "success");
  return count;
}
export async function removeDiscovery(meter: StoredMeter, config = store.mqtt()) {
  if (meter.demo) return;
  if (!connected) {
    if (store.discovered().includes(meter.id)) throw new Error("Zum Entfernen gespeicherter MQTT-Entitäten muss der Broker verbunden sein.");
    return;
  }
  await send(`${base(meter.id, config)}/availability`, "offline");
  for (const reg of discoveryRegisters) {
    await send(discoveryTopic(meter.id, reg, config), "");
    published.delete(`${meter.id}/${reg.key}`);
  }
  await send(`${base(meter.id, config)}/state`, "");
  store.forgetDiscovered(meter.id);
}
export async function configureMqtt() {
  const old = client;
  connected = false;
  client = undefined;
  if (old) await old.endAsync(true);
  published.clear();
  error = null;
  const config = store.mqtt();
  if (!config.enabled) return;
  validateBrokerHost(config.host);
  client = mqtt.connect({
    protocol: config.tls ? "mqtts" : "mqtt", host: config.host, port: config.port,
    username: config.username || undefined,
    password: store.mqttPassword() || undefined,
    clientId: "emu-connect-bridge",
    connectTimeout: 5000, reconnectPeriod: 10000,
    rejectUnauthorized: true,
    will: { topic: bridgeTopic(), payload: Buffer.from("offline"), qos: 1, retain: true },
  });
  const instance = client;
  instance.on("connect", () => {
    if (instance !== client) return;
    connected = true;
    error = null;
    activity("MQTT-Broker verbunden.", "success");
    void (async () => {
      await send(bridgeTopic(), "online");
      await instance.subscribeAsync(`${config.discoveryPrefix}/status`);
      await discoverAll();
    })().catch(() => { error = "MQTT-Veröffentlichung fehlgeschlagen."; });
  });
  instance.on("message", (topic, payload) => {
    if (topic === `${config.discoveryPrefix}/status` && payload.toString() === "online")
      void discoverAll().catch(() => { error = "Discovery nach Home-Assistant-Neustart fehlgeschlagen."; });
  });
  instance.on("error", () => {
    error = "MQTT-Verbindung fehlgeschlagen. Adresse, TLS und Zugangsdaten prüfen.";
  });
  instance.on("close", () => { if (instance === client) connected = false; });
  instance.on("offline", () => { if (instance === client) connected = false; });
}
export async function replaceMqtt(input: MqttInput) {
  const { password, clearPassword, ...config } = input;
  if (clearPassword && password !== undefined) {
    throw new Error("Neues Passwort und Passwort entfernen nicht gleichzeitig verwenden.");
  }
  if (input.enabled) validateBrokerHost(input.host);
  const old = store.mqtt();
  if (old.enabled && JSON.stringify(config) !== JSON.stringify(old)) {
    for (const meter of store.meters()) await removeDiscovery(meter, old);
    if (connected) await send(bridgeTopic(old), "offline");
  }
  store.setMqtt(input);
  await configureMqtt();
}
export function mqttStatus() {
  return { ...store.mqtt(), connected, error, passwordConfigured: !!store.mqttPassword(), publishedEntities: published.size };
}
export async function stopMqtt() {
  if (connected) await send(bridgeTopic(), "offline");
  await client?.endAsync();
}
