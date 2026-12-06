import { Socket, isIP } from "node:net";
import { registers, decode, type Register } from "./registers";
import { setTimeout as delay } from "node:timers/promises";

// Restrict an unauthenticated local bridge to private LAN addresses, not arbitrary
// internet/loopback/metadata hosts. Hostnames and IPv6 require explicit future support.
export function validateLanHost(host: string) {
  if (isIP(host) !== 4) throw new Error("Bitte eine private IPv4-Adresse eingeben (z. B. 192.168.1.100).");
  const [a, b] = host.split(".").map(Number);
  if (!(a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168)))
    throw new Error("Nur private LAN-Adressen (10.x, 172.16–31.x, 192.168.x) sind erlaubt.");
}

export class ModbusConnection {
  private socket = new Socket();
  private transaction = 0;
  constructor(private timeout = 5000) {
    this.socket.setNoDelay(true);
    // A peer can close/reset between two requests, too.
    this.socket.on("error", () => {});
  }
  async open(host: string, port: number) {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.socket.off("error", fail);
        this.socket.off("close", closed);
        this.socket.off("connect", connected);
      };
      const fail = (err: Error) => { cleanup(); this.socket.destroy(); reject(err); };
      const closed = () => fail(new Error("TCP-Modul hat den Verbindungsaufbau beendet."));
      const connected = () => { cleanup(); resolve(); };
      const timer = setTimeout(() => fail(new Error(`Verbindungsaufbau abgebrochen (${this.timeout / 1000} s). TCP-Modul möglicherweise ausgelastet; Netzwerk und weitere Clients prüfen.`)), this.timeout);
      this.socket.once("error", fail);
      this.socket.once("close", closed);
      this.socket.once("connect", connected);
      this.socket.connect(port, host);
    });
  }
  read(address: number, words: number, unitId: number): Promise<Buffer> {
    if (this.socket.destroyed) return Promise.reject(new Error("TCP-Verbindung wurde vom Zähler beendet."));
    const transaction = ++this.transaction;
    const packet = Buffer.alloc(12);
    packet.writeUInt16BE(transaction, 0);
    packet.writeUInt16BE(6, 4);
    packet[6] = unitId;
    packet[7] = 3; // Read only: never write the meter's registers.
    packet.writeUInt16BE(address - 1, 8);
    packet.writeUInt16BE(words, 10);
    return new Promise((resolve, reject) => {
      let buffer = Buffer.alloc(0);
      const cleanup = () => {
        clearTimeout(timer);
        this.socket.off("data", receive);
        this.socket.off("error", fail);
        this.socket.off("close", closed);
      };
      const fail = (error: Error) => { cleanup(); this.socket.destroy(); reject(error); };
      const closed = () => fail(new Error("Zähler hat die Verbindung geschlossen."));
      const timer = setTimeout(() => fail(new Error(`Modbus-Antwortzeit überschritten (${this.timeout / 1000} s).`)), this.timeout);
      const receive = (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        if (buffer.length < 7) return;
        const length = buffer.readUInt16BE(4);
        if (length < 3 || length > 254) { fail(new Error("Ungültige Modbus-Telegrammlänge.")); return; }
        if (buffer.length < 6 + length) return;
        if (buffer.readUInt16BE(0) !== transaction || buffer.readUInt16BE(2) !== 0 || buffer[6] !== unitId) {
          fail(new Error("Modbus-Header passt nicht zur Anfrage.")); return;
        }
        if (buffer[7] === 0x83) {
          const codes: Record<number, string> = { 1: "Funktion nicht unterstützt", 2: "Registeradresse ungültig", 3: "Registeranzahl ungültig", 4: "Gerätefehler", 6: "Gerät beschäftigt" };
          cleanup();
          reject(Object.assign(new Error(`Modbus: ${codes[buffer[8]!] ?? `Fehler ${buffer[8]}`}`), { modbusCode: buffer[8] }));
          return;
        }
        if (buffer[7] !== 3 || buffer[8] !== words * 2 || length !== words * 2 + 3) {
          fail(new Error("Ungültige Modbus-Antwort.")); return;
        }
        cleanup();
        resolve(buffer.subarray(9, 9 + words * 2));
      };
      this.socket.on("data", receive);
      this.socket.once("error", fail);
      this.socket.once("close", closed);
      this.socket.write(packet);
    });
  }
  close() { this.socket.destroy(); }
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
  for (let attempt = 0; ; attempt++) {
    const connection = new ModbusConnection();
    try {
      await connection.open(config.host, config.port);
      return await readRegisters(connection, config.unitId, unsupported, deadline);
    } catch (error) {
      // One bounded retry with a new socket; never run competing own requests.
      if (attempt >= 1 || Date.now() + 5500 >= deadline) throw error;
      connection.close();
      await delay(350 + Math.floor(Math.random() * 250));
    } finally { connection.close(); }
  }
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
  const groups: Register[][] = [];
  for (const reg of registers) {
    if ((unsupported.get(reg.address) || 0) > Date.now()) continue;
    const group = groups[groups.length - 1];
    const last = group?.[group.length - 1];
    if (group && last && last.address + last.words === reg.address && reg.address + reg.words - group[0]!.address <= 100)
      group.push(reg);
    else groups.push([reg]);
  }
  const priority = (group: Register[]) => group.some(r => r.key === "energy_import") ? 0 : group.some(r => r.key === "power") ? 1 : 2;
  groups.sort((a, b) => priority(a) - priority(b));
  let requests = 0;
  let activeRegister = 0;
  async function request(address: number, words: number) {
    activeRegister = address;
    for (let attempt = 0; ; attempt++) {
      if (Date.now() >= deadline) throw new Error("Gesamtabfrage überschreitet 30 Sekunden.");
      if (requests++) await wait(75);
      try { return await connection.read(address, words, unitId); }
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
      if ((error as { modbusCode?: number }).modbusCode === 2) {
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
