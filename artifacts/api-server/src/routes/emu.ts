import { Router, type IRouter } from "express";
import {
  CreateMeterBody, UpdateMeterBody, UpdateMqttBody,
  GetMeterParams, ListMetersResponse, GetMeterResponse, GetOverviewResponse,
  GetMqttResponse, ListRegistersResponse, GetActivityResponse, GetMeterHistoryResponse,
} from "@workspace/api-zod";
import { store, view, activity, activities } from "../lib/emu/store";
import { poll, resetMeter } from "../lib/emu/bridge";
import { mqttStatus, replaceMqtt, discoverAll, removeDiscovery, publishMeter } from "../lib/emu/mqtt";
import { registers } from "../lib/emu/registers";
import { validateLanHost } from "../lib/emu/modbus";
import { getHistory, deleteHistory } from "../lib/emu/history";

const router: IRouter = Router();
function find(id: string) {
  const meter = store.meters().find(m => m.id === id);
  if (!meter) throw Object.assign(new Error("Zähler nicht gefunden."), { status: 404 });
  return meter;
}
function validateInput(input: { name: string; host: string; port: number }, exclude?: string) {
  if (!input.name.trim()) throw new Error("Bitte einen Namen eingeben.");
  validateLanHost(input.host);
  if (store.meters().some(m => !m.demo && m.id !== exclude && m.host === input.host && m.port === input.port))
    throw new Error("Diese IP-Adresse mit diesem Port ist bereits angelegt.");
}
router.get("/meters", (_req, res) => { res.json(ListMetersResponse.parse(store.meters().map(view))); });
router.post("/meters", (req, res) => {
  const input = CreateMeterBody.parse(req.body);
  validateInput(input);
  if (store.meters().length >= 64) throw new Error("Maximal 64 Zähler sind möglich.");
  const meter = store.add({ ...input, name: input.name.trim() });
  activity(`${meter.name} angelegt.`);
  res.status(201).json(GetMeterResponse.parse(view(meter)));
});
router.get("/meters/:id", (req, res) => {
  const { id } = GetMeterParams.parse(req.params);
  res.json(GetMeterResponse.parse(view(find(id))));
});
router.get("/meters/:id/history", (req, res) => {
  const { id } = GetMeterParams.parse(req.params);
  res.json(GetMeterHistoryResponse.parse(getHistory(find(id))));
});
router.put("/meters/:id", async (req, res): Promise<void> => {
  const { id } = GetMeterParams.parse(req.params);
  const previous = find(id);
  const input = UpdateMeterBody.parse(req.body);
  validateInput(input, id);
  if (!previous.demo && previous.mqttEnabled) await removeDiscovery(previous);
  const meter = store.update(id, { ...input, name: input.name.trim() })!;
  resetMeter(id);
  activity(`${meter.name}: Einstellungen gespeichert.`);
  res.json(GetMeterResponse.parse(view(meter)));
});
router.delete("/meters/:id", async (req, res): Promise<void> => {
  const { id } = GetMeterParams.parse(req.params);
  const meter = find(id);
  await removeDiscovery(meter);
  deleteHistory(id);
  store.remove(id);
  resetMeter(id);
  activity(`${meter.name} entfernt.`);
  res.status(204).end();
});
router.post("/meters/:id/poll", async (req, res): Promise<void> => {
  const { id } = GetMeterParams.parse(req.params);
  res.json(GetMeterResponse.parse(await poll(find(id))));
});
router.post("/meters/:id/reset-consumption", async (req, res): Promise<void> => {
  const { id } = GetMeterParams.parse(req.params);
  const stored = find(id);
  if (stored.demo || !stored.enabled) throw new Error("Reset ist nur bei einem aktiven echten Zähler möglich.");
  const current = await poll(stored);
  const energy = current.readings.find(r => r.key === "energy_import")?.value;
  if (current.status !== "online" || energy === null || energy === undefined || Number(energy) < 0)
    throw new Error("Reset nicht möglich: Es wird ein frischer, gültiger kWh-Gesamtstand benötigt.");
  store.setBaseline(stored, energy);
  const updated = view(stored);
  activity(`${stored.name}: App-Verbrauchszähler auf 0 kWh gesetzt. EMU-Gesamtstand unverändert.`, "success");
  // A broker failure must not turn an already persisted reset into a failed action.
  try { await publishMeter(updated); } catch { activity("Verbrauchszähler zurückgesetzt; MQTT-Übertragung wird bei der nächsten Abfrage wiederholt.", "error"); }
  res.json(GetMeterResponse.parse(updated));
});
router.get("/overview", (_req, res) => {
  const all = store.meters().map(view);
  const online = all.filter(m => !m.demo && m.status === "online");
  function sum(key: string) {
    const values = online.map(m => m.readings.find(r => r.key === key)?.value).filter((v): v is number => typeof v === "number");
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  }
  res.json(GetOverviewResponse.parse({
    totalMeters: all.length, onlineMeters: online.length, demoMeters: all.filter(m => m.demo).length,
    totalPower: sum("power"), totalEnergy: sum("energy_import"),
    entities: mqttStatus().publishedEntities, mqttConnected: mqttStatus().connected,
    localNotice: "Echte Modbus- und MQTT-Verbindungen erfordern die Ausführung im lokalen Netzwerk. Demo-Zähler senden keine MQTT-Daten.",
  }));
});
router.get("/mqtt", (_req, res) => { res.json(GetMqttResponse.parse(mqttStatus())); });
router.put("/mqtt", async (req, res): Promise<void> => {
  const input = UpdateMqttBody.parse(req.body);
  await replaceMqtt(input);
  activity("MQTT-Einstellungen gespeichert.");
  res.json(GetMqttResponse.parse(mqttStatus()));
});
router.post("/mqtt/discover", async (_req, res): Promise<void> => {
  const count = await discoverAll();
  res.json({ count, message: `${count} Entitäten über MQTT Discovery veröffentlicht. Demo-Zähler sind ausgeschlossen.` });
});
router.get("/registers", (_req, res) => { res.json(ListRegistersResponse.parse(registers)); });
router.get("/activity", (_req, res) => { res.json(GetActivityResponse.parse(activities)); });
export default router;
