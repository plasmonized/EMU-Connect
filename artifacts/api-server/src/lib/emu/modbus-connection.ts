import { Socket } from "node:net";

interface PendingRead {
  transaction: number;
  unitId: number;
  address: number;
  words: number;
  timer: ReturnType<typeof setTimeout>;
  resolve: (data: Buffer) => void;
  reject: (error: Error) => void;
}

/** One request at a time; TCP chunks are never assumed to be Modbus frames. */
export class ModbusConnection {
  private socket = new Socket();
  private transaction = 0;
  private buffer = Buffer.alloc(0);
  private pending?: PendingRead;
  private completed?: { transaction: number; unitId: number };
  private terminalError?: Error;

  constructor(private timeout = 5000) {
    this.socket.setNoDelay(true);
    // Keep listening between requests, too: a split late/duplicate frame must
    // not lose its prefix and be mistaken for the next response's MBAP header.
    this.socket.on("data", chunk => this.receive(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    this.socket.on("error", error => this.fail(error));
    this.socket.on("close", () => this.fail(new Error("Zähler hat die Verbindung geschlossen.")));
  }

  async open(host: string, port: number) {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.socket.off("error", fail);
        this.socket.off("close", closed);
        this.socket.off("connect", connected);
      };
      const fail = (error: Error) => { cleanup(); this.fail(error); reject(error); };
      const closed = () => fail(new Error("TCP-Modul hat den Verbindungsaufbau beendet."));
      const connected = () => { cleanup(); resolve(); };
      const timer = setTimeout(() => fail(new Error(
        `Verbindungsaufbau abgebrochen (${this.timeout / 1000} s).`,
      )), this.timeout);
      this.socket.once("error", fail);
      this.socket.once("close", closed);
      this.socket.once("connect", connected);
      this.socket.connect(port, host);
    });
  }

  read(address: number, words: number, unitId: number, remainingMs = this.timeout): Promise<Buffer> {
    if (this.terminalError || this.socket.destroyed)
      return Promise.reject(this.terminalError || new Error("TCP-Verbindung wurde vom Zähler beendet."));
    if (this.pending) return Promise.reject(new Error("Parallele Anfragen auf derselben Modbus-Verbindung sind nicht erlaubt."));
    if (!Number.isInteger(address) || address < 1 || !Number.isInteger(words)
        || words < 1 || words > 125 || address + words > 65537
        || !Number.isInteger(unitId) || unitId < 0 || unitId > 255) {
      return Promise.reject(new Error("Ungültige Modbus-Leseparameter."));
    }
    if (remainingMs <= 0) return Promise.reject(new Error("Zeitbudget der Modbus-Abfrage aufgebraucht."));
    this.transaction = this.transaction % 65535 + 1;
    const transaction = this.transaction;
    const packet = Buffer.alloc(12);
    packet.writeUInt16BE(transaction, 0);
    packet.writeUInt16BE(6, 4);
    packet[6] = unitId;
    packet[7] = 3; // Read-only FC03, never write meter registers.
    packet.writeUInt16BE(address - 1, 8);
    packet.writeUInt16BE(words, 10);
    const timeout = Math.min(this.timeout, remainingMs);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error(
        `Modbus-Antwortzeit überschritten (${timeout / 1000} s; ${this.context()}; ${this.buffer.length} Antwortbytes).`,
      )), timeout);
      this.pending = { transaction, unitId, address, words, timer, resolve, reject };
      this.socket.write(packet, error => { if (error) this.fail(error); });
    });
  }

  private context() {
    const request = this.pending;
    return request
      ? `Register ${request.address}–${request.address + request.words - 1}, ${request.words} Wörter, Transaktion ${request.transaction}`
      : "keine offene Anfrage";
  }

  private frameError(message: string) {
    // Header only, never include measurement payloads or any credentials.
    const header = this.buffer.subarray(0, 7).toString("hex");
    return new Error(`${message} (${this.context()}; empfangen ${this.buffer.length} Byte; MBAP ${header}).`);
  }

  private receive(chunk: Buffer) {
    if (this.terminalError) return;
    if (this.buffer.length + chunk.length > 4096) {
      this.fail(this.frameError("Zu viele ungeprüfte Modbus-Antwortbytes"));
      return;
    }
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 7) {
      const length = this.buffer.readUInt16BE(4);
      if (length < 3 || length > 254) {
        this.fail(this.frameError(`Ungültige Modbus-Telegrammlänge: ${length}`));
        return;
      }
      if (this.buffer.readUInt16BE(2) !== 0) {
        this.fail(this.frameError("Ungültige Modbus-Protokollkennung"));
        return;
      }
      if (this.buffer.length < 6 + length) return;
      const frame = this.buffer.subarray(0, 6 + length);
      const transaction = frame.readUInt16BE(0);
      const unitId = frame[6]!;
      const request = this.pending;
      // Only a complete frame of the immediately preceding transaction may
      // be discarded. Never search arbitrary bytes for a plausible new header.
      if (transaction === this.completed?.transaction && unitId === this.completed.unitId) {
        this.buffer = this.buffer.subarray(frame.length);
        continue;
      }
      if (!request || transaction !== request.transaction || unitId !== request.unitId) {
        this.fail(this.frameError("Modbus-Header passt nicht zur Anfrage"));
        return;
      }
      if (frame[7] === 0x83 && length === 3) {
        const code = frame[8]!;
        const codes: Record<number, string> = {
          1: "Funktion nicht unterstützt", 2: "Registeradresse ungültig",
          3: "Registeranzahl ungültig", 4: "Gerätefehler", 6: "Gerät beschäftigt",
        };
        this.complete(frame.length);
        request.reject(Object.assign(new Error(`Modbus: ${codes[code] || `Fehler ${code}`}`), { modbusCode: code }));
        continue;
      }
      if (frame[7] !== 3 || frame[8] !== request.words * 2 || length !== request.words * 2 + 3) {
        this.fail(this.frameError("Ungültige Modbus-Antwort oder Byteanzahl"));
        return;
      }
      this.complete(frame.length);
      request.resolve(frame.subarray(9));
    }
  }

  private complete(bytes: number) {
    const request = this.pending!;
    clearTimeout(request.timer);
    this.completed = { transaction: request.transaction, unitId: request.unitId };
    this.pending = undefined;
    this.buffer = this.buffer.subarray(bytes);
  }

  private fail(error: Error) {
    this.terminalError ||= error;
    const request = this.pending;
    this.pending = undefined;
    if (request) { clearTimeout(request.timer); request.reject(this.terminalError); }
    this.buffer = Buffer.alloc(0);
    this.socket.destroy();
  }

  close() { this.fail(new Error("Modbus-Verbindung geschlossen.")); }
}
