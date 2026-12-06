import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:net";

const output = path.join(mkdtempSync(path.join(tmpdir(), "emu-modbus-")), "modbus.mjs");
execFileSync("pnpm", ["--filter", "@workspace/api-server", "exec", "esbuild",
  "src/lib/emu/modbus.ts", "--bundle", "--platform=node", "--format=esm", `--outfile=${output}`], { stdio: "pipe" });
const { ModbusConnection, RecoveringModbusSession, readRegisters, validateLanHost } = await import(pathToFileURL(output));
const noWait = async () => {};
const illegal = () => Object.assign(new Error("Modbus: Registeradresse ungültig"), { modbusCode: 2 });
const cache = new Map();
let calls = [];
const unsupported = 4629;
const device = {
  async read(address, words) {
    calls.push([address, words]);
    if (address <= unsupported && unsupported < address + words) throw illegal();
    return Buffer.alloc(words * 2);
  },
};
const first = await readRegisters(device, 1, cache, Date.now() + 10000, noWait);
assert.equal(first.readings.find(r => r.address === unsupported).value, null);
assert.ok(cache.has(unsupported));
assert.equal(first.warning, null);
calls = [];
await readRegisters(device, 1, cache, Date.now() + 10000, noWait);
assert.ok(calls.every(([address, words]) => !(address <= unsupported && unsupported < address + words)));
assert.ok(calls.every(([, words]) => words <= 16));
assert.deepEqual(calls[0], [4202, 4]); // total import alone, no timestamp/tariff
assert.deepEqual(calls[1], [4528, 2]); // total power alone, no optional register
assert.ok(first.readings.length > 100); // all documented definitions retained
const patterned = await readRegisters({ async read(address, words) {
  const buffer = Buffer.alloc(words * 2);
  for (const reg of first.readings) {
    if (reg.address < address || reg.address + reg.words > address + words) continue;
    const offset = (reg.address - address) * 2;
    if (reg.words === 4) buffer.writeBigInt64BE(900000n + BigInt(reg.address), offset);
    else if (reg.words === 2) buffer.writeInt32BE(reg.key.includes("_time") ? 1700000000 : reg.address, offset);
    else buffer.writeInt16BE(reg.category === "Spannung" ? 2300 : reg.key === "frequency" ? 500 : 1, offset);
  }
  return buffer;
} }, 1, new Map(), Date.now() + 10000, noWait);
assert.equal(patterned.warning, null);
for (const [key, expected] of [
  ["energy_import", 904.202], ["power", 4528], ["current", 4.598],
  ["voltage_l1", 230], ["frequency", 50],
]) assert.equal(patterned.readings.find(r => r.key === key).value, expected);
const pacing = [];
await readRegisters(device, 1, new Map(), Date.now() + 10000, async ms => pacing.push(ms));
assert.ok(pacing.length > 0 && pacing.every(ms => ms === 150));
let busy = true;
const busyResult = await readRegisters({ async read(address, words) {
  if (busy) { busy = false; throw Object.assign(new Error("Gerät beschäftigt"), { modbusCode: 6 }); }
  return Buffer.alloc(words * 2);
} }, 1, new Map(), Date.now() + 10000, noWait);
assert.equal(busyResult.warning, null);
let count = 0;
const partial = await readRegisters({ async read(address, words) {
  if (++count > 2) throw new Error("TCP-Verbindung beendet");
  return Buffer.alloc(words * 2);
} }, 1, new Map(), Date.now() + 10000, noWait);
assert.match(partial.warning, /Teilabfrage: Register/);
assert.equal(partial.readings.find(r => r.key === "energy_import").value, 0);
assert.equal(partial.readings.find(r => r.key === "power").value, 0);
assert.equal(partial.readings.find(r => r.address === 4629).value, null);
await assert.rejects(readRegisters({ async read() { throw new Error("keine Antwort"); } },
  1, new Map(), Date.now() + 1000, noWait), /Register 4202.*keine Antwort/);
// A small device request limit is an explicit Modbus exception, not evidence
// that a valid individual address is unsupported.
const quantityCache = new Map();
const quantityLimited = await readRegisters({ async read(address, words) {
  if (words > 4) throw Object.assign(new Error("Registeranzahl ungültig"), { modbusCode: 3 });
  return Buffer.alloc(words * 2);
} }, 1, quantityCache, Date.now() + 10000, noWait);
assert.equal(quantityLimited.warning, null);
assert.equal(quantityCache.size, 0);
assert.ok(quantityLimited.readings.every(r => r.value !== null || r.key.includes("_time")));
// Even if a late optional timestamp fails, independent primary values survive.
const diagnosticFailure = await readRegisters({ async read(address, words) {
  if (address === 4200) throw new Error("Diagnose nicht erreichbar");
  return Buffer.alloc(words * 2);
} }, 1, new Map(), Date.now() + 10000, noWait);
assert.equal(diagnosticFailure.readings.find(r => r.key === "energy_import").value, 0);
assert.equal(diagnosticFailure.readings.find(r => r.key === "power").value, 0);
assert.match(diagnosticFailure.warning, /Register 4200/);
let expiredCalls = 0;
await assert.rejects(readRegisters({ async read() { expiredCalls++; return Buffer.alloc(8); } },
  1, new Map(), Date.now() - 1, noWait), /30 Sekunden/);
assert.equal(expiredCalls, 0);
// A fresh socket repeats only the failed block, not already accepted readings;
// all transport failures share ONE reconnect budget per poll.
const recoveryEvents = [];
let created = 0;
const recovering = new RecoveringModbusSession({ host: "192.168.1.10", port: 502 },
  Date.now() + 30000, () => {
    const id = ++created;
    return {
      async open() { recoveryEvents.push(`open${id}`); },
      async read(address, words) {
        recoveryEvents.push(`read${id}:${address}`);
        if ((id === 1 && address === 4528) || address === 4200) throw new Error("Testtransport beendet");
        return Buffer.alloc(words * 2);
      },
      close() { recoveryEvents.push(`close${id}`); },
    };
  }, noWait);
await recovering.read(4202, 4, 1);
await recovering.read(4528, 2, 1);
assert.equal(created, 2);
assert.ok(recoveryEvents.indexOf("close1") < recoveryEvents.indexOf("open2"));
assert.equal(recoveryEvents.filter(e => e.endsWith(":4202")).length, 1);
await assert.rejects(recovering.read(4200, 2, 1), /Testtransport/);
assert.equal(created, 2);
recovering.close();
assert.throws(() => validateLanHost("127.0.0.1"), /private|LAN/);
assert.throws(() => validateLanHost("8.8.8.8"), /LAN/);
// Test real TCP framing/cleanup without connecting to any physical meter.
const sockets = new Set();
let mode = "fragment";
const server = createServer(socket => {
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket));
  socket.on("data", data => {
    assert.equal(data[7], 3); // read-only FC03
    assert.equal(data.readUInt16BE(8), 4201); // one-based address minus one
    if (mode === "closed") { socket.destroy(); return; }
    if (mode === "silent") return;
    const response = Buffer.alloc(17);
    data.copy(response, 0, 0, 2);
    response.writeUInt16BE(11, 4);
    response[6] = data[6]; response[7] = 3; response[8] = 8;
    response.writeBigInt64BE(900000n, 9);
    socket.write(response.subarray(0, 5));
    setTimeout(() => { if (!socket.destroyed) socket.write(response.subarray(5)); }, 5);
  });
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
try {
  const port = server.address().port;
  const normal = new ModbusConnection(200);
  await normal.open("127.0.0.1", port);
  assert.equal((await normal.read(4202, 4, 1)).readBigInt64BE(), 900000n);
  normal.close();
  for (const scenario of ["closed", "silent"]) {
    mode = scenario;
    const connection = new ModbusConnection(60);
    await connection.open("127.0.0.1", port);
    await assert.rejects(connection.read(4202, 4, 1), scenario === "closed" ? /geschlossen/ : /überschritten/);
    connection.close();
  }
} finally {
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => server.close(resolve));
}
rmSync(path.dirname(output), { recursive: true, force: true });
console.info("Modbus geprüft: 16-Wort-Blöcke, getrennte Primärwerte, 150-ms-Pausen, begrenzte Socket-Erholung, Deadline, FC03, Register-Fallback und gültige Teilmessungen.");
