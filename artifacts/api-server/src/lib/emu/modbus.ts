import { Socket, isIP } from "node:net";
import { registers, decode, type Register } from "./registers";

// Restrict an unauthenticated local bridge to private LAN addresses, not arbitrary
// internet/loopback/metadata hosts. Hostnames and IPv6 require explicit future support.
export function validateLanHost(host: string) {
  if (isIP(host) !== 4) throw new Error("Bitte eine private IPv4-Adresse eingeben (z. B. 192.168.1.100).");
  const [a, b] = host.split(".").map(Number);
  if (!(a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168)))
    throw new Error("Nur private LAN-Adressen (10.x, 172.16–31.x, 192.168.x) sind erlaubt.");
}

class ModbusConnection {
  private socket = new Socket();
  private transaction = 0;
  async open(host: string, port: number) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { this.socket.destroy(); reject(new Error("Verbindungsaufbau abgebrochen (3 s). Läuft die App im selben LAN?")); }, 3000);
      const fail = (err: Error) => { clearTimeout(timer); reject(err); };
      this.socket.once("error", fail);
      this.socket.connect(port, host, () => {
        clearTimeout(timer);
        this.socket.removeListener("error", fail);
        // Avoid unhandled errors between requests; request listener handles errors.
        this.socket.on("error", () => {});
        resolve();
      });
    });
  }
  read(address: number, words: number, unitId: number): Promise<Buffer> {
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
      const timer = setTimeout(() => fail(new Error("Modbus-Antwortzeit überschritten (3 s).")), 3000);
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
  const connection = new ModbusConnection();
  const readings: { key: string; name: string; address: number; unit: string; category: string; value: number | string | null }[] = [];
  const deadline = Date.now() + 20000;
  try {
    await connection.open(config.host, config.port);
    // Read only contiguous documented registers, up to 100 words per request.
    const groups: Register[][] = [];
    for (const reg of registers) {
      const group = groups[groups.length - 1];
      const last = group?.[group.length - 1];
      if (group && last && last.address + last.words === reg.address && reg.address + reg.words - group[0]!.address <= 100)
        group.push(reg);
      else groups.push([reg]);
    }
    async function readGroup(group: Register[]) {
      if (Date.now() > deadline) throw new Error("Gesamtabfrage überschreitet 20 Sekunden.");
      const first = group[0]!, last = group[group.length - 1]!;
      try {
        const data = await connection.read(first.address, last.address + last.words - first.address, config.unitId);
        for (const reg of group)
          readings.push({ ...reg, value: decode(data.subarray((reg.address - first.address) * 2, (reg.address - first.address + reg.words) * 2), reg) });
      } catch (error) {
        if ((error as { modbusCode?: number }).modbusCode === 2) {
          if (group.length > 1) {
            for (const reg of group) await readGroup([reg]);
          } else readings.push({ ...first, value: null });
        } else throw error;
      }
    }
    for (const group of groups) await readGroup(group);
    if (!readings.some(r => r.value !== null)) throw new Error("Der Zähler liefert keine unterstützten Messwerte.");
    return readings;
  } finally { connection.close(); }
}
