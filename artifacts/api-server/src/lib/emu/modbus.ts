import { isIP } from "node:net";
import { registers, decode, type Register } from "./registers";
import { setTimeout as delay } from "node:timers/promises";
import { ModbusConnection } from "./modbus-connection";
export { ModbusConnection } from "./modbus-connection";

// Restrict an unauthenticated local bridge to private LAN addresses, not arbitrary
// internet/loopback/metadata hosts. Hostnames and IPv6 require explicit future support.
export function validateLanHost(host: string) {
  if (isIP(host) !== 4) throw new Error("Bitte eine private IPv4-Adresse eingeben (z. B. 192.168.1.100).");
  const [a, b] = host.split(".").map(Number);
  if (!(a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168)))
    throw new Error("Nur private LAN-Adressen (10.x, 172.16–31.x, 192.168.x) sind erlaubt.");
}

export async function readMeter(config: { host: string; port: number; unitId: number }) {
  validateLanHost(config.host);
  const key = `${config.host}:${config.port}:${config.unitId}`;
  let unsupported = unsupportedByEndpoint.get(key);
  if (!unsupported) {
    if (unsupportedByEndpoint.size >= 128) unsupportedByEndpoint.delete(unsupportedByEndpoint.keys().next().value!);
    unsupported = new Map<number, number>();
    unsupportedByEndpoint.set(key, unsupported);
  }
  const deadline = Date.now() + 30000;
  const session = new RecoveringModbusSession(config, deadline);
  try { return await readRegisters(session, config.unitId, unsupported, deadline); }
  finally { session.close(); }
}

/** At most one transport retry for the whole poll, including optional blocks. */
export class RecoveringModbusSession {
  private connection?: ModbusConnection;
  private retries = 1;
  constructor(
    private config: { host: string; port: number },
    private deadline = Date.now() + 30000,
    private create = (timeout: number) => new ModbusConnection(timeout),
    private wait: (ms: number) => Promise<unknown> = delay,
  ) {}
  async read(address: number, words: number, unitId: number) {
    for (;;) {
      try {
        if (!this.connection) {
          this.connection = this.create(Math.min(5000, this.remaining()));
          await this.connection.open(this.config.host, this.config.port);
        }
        return await this.connection.read(address, words, unitId, this.remaining());
      } catch (error) {
        if ((error as { modbusCode?: number }).modbusCode !== undefined) throw error;
        this.close();
        if (!this.retries || this.deadline - Date.now() < 5500) throw error;
        this.retries--;
        await this.wait(350 + Math.floor(Math.random() * 250));
      }
    }
  }
  private remaining() {
    const remaining = this.deadline - Date.now();
    if (remaining <= 0) throw new Error("Gesamtabfrage überschreitet 30 Sekunden.");
    return remaining;
  }
  close() { this.connection?.close(); this.connection = undefined; }
}

const unsupportedByEndpoint = new Map<string, Map<number, number>>();
type Reading = Register & { value: number | string | null };
/** Kept independent of sockets so busy devices and partial reads are testable. */
export async function readRegisters(
  connection: Pick<ModbusConnection, "read">, unitId: number,
  unsupported = new Map<number, number>(), deadline = Date.now() + 30000,
  wait: (ms: number) => Promise<unknown> = delay,
) {
  const readings = new Map<string, Reading>();
  // Read primary values independently: an optional timestamp or energy tariff
  // must not invalidate the total kWh or the current total power.
  const primary = registers.filter(r => r.key === "energy_import" || r.key === "power");
  const groups: Register[][] = primary
    .filter(r => (unsupported.get(r.address) || 0) <= Date.now())
    .map(r => [r]);
  const primaryCount = groups.length;
  for (const reg of registers) {
    if (primary.includes(reg)) continue;
    if ((unsupported.get(reg.address) || 0) > Date.now()) continue;
    const group = groups[groups.length - 1];
    const last = group?.[group.length - 1];
    if (groups.length > primaryCount && group && last && last.category === reg.category
        && last.address + last.words === reg.address && reg.address + reg.words - group[0]!.address <= 16)
      group.push(reg);
    else groups.push([reg]);
  }
  const priority = (group: Register[]) => group.some(r => r.key === "energy_import") ? 0
    : group.some(r => r.key === "power") ? 1
    : group.some(r => ["Leistung", "Spannung", "Strom", "Netzqualität"].includes(r.category)) ? 2 : 3;
  groups.sort((a, b) => priority(a) - priority(b));
  let requests = 0;
  let activeRegister = 0;
  async function request(address: number, words: number) {
    activeRegister = address;
    for (let attempt = 0; ; attempt++) {
      if (Date.now() >= deadline) throw new Error("Gesamtabfrage überschreitet 30 Sekunden.");
      if (requests++) await wait(150);
      if (Date.now() >= deadline) throw new Error("Gesamtabfrage überschreitet 30 Sekunden.");
      try { return await connection.read(address, words, unitId, deadline - Date.now()); }
      catch (error) {
        if ((error as { modbusCode?: number }).modbusCode !== 6 || attempt >= 2) throw error;
        await wait(150 * (attempt + 1));
      }
    }
  }
  async function readGroup(group: Register[]) {
    const first = group[0]!, last = group[group.length - 1]!;
    try {
      const data = await request(first.address, last.address + last.words - first.address);
      for (const reg of group)
        readings.set(reg.key, { ...reg, value: decode(data.subarray((reg.address - first.address) * 2, (reg.address - first.address + reg.words) * 2), reg) });
    } catch (error) {
      const code = (error as { modbusCode?: number }).modbusCode;
      if (code === 2 || (code === 3 && group.length > 1)) {
        if (group.length > 1) {
          for (const reg of group) await readGroup([reg]);
        } else {
          unsupported.set(first.address, Date.now() + 10 * 60000);
          readings.set(first.key, { ...first, value: null });
        }
      } else throw error;
    }
  }
  let warning: string | null = null;
  try {
    for (const group of groups) await readGroup(group);
  } catch (error) {
    const message = `Register ${activeRegister}: ${error instanceof Error ? error.message : "Abfrage fehlgeschlagen."}`;
    // A late failure of an optional register must not erase successfully read
    // primary values or incorrectly report the whole meter as unreachable.
    if (!["energy_import", "power"].some(key => {
      const value = readings.get(key)?.value;
      return value !== undefined && value !== null;
    })) throw new Error(message, { cause: error });
    warning = `Teilabfrage: ${message} Nicht gelesene Werte sind nicht verfügbar.`;
  }
  const result = registers.map(reg => readings.get(reg.key) || { ...reg, value: null });
  if (!result.some(r => r.value !== null)) throw new Error("Der Zähler liefert keine unterstützten Messwerte.");
  return { readings: result, warning };
}
