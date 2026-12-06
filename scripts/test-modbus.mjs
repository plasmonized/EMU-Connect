import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:net";

const output = path.join(mkdtempSync(path.join(tmpdir(), "emu-modbus-")), "modbus.mjs");
execFileSync("pnpm", ["--filter", "@workspace/api-server", "exec", "esbuild",
  "src/lib/emu/modbus.ts", "--bundle", "--platform=node", "--format=esm", `--outfile=${output}`], { stdio: "pipe" });
const { ModbusConnection, readRegisters, validateLanHost } = await import(pathToFileURL(output));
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
assert.ok(calls.every(([, words]) => words <= 100));
assert.equal(calls[0][0], 4200); // import first, power second
assert.ok(calls[1][0] <= 4528 && calls[1][0] + calls[1][1] > 4528);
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
  1, new Map(), Date.now() + 1000, noWait), /Register 4200.*keine Antwort/);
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
console.info("Modbus geprüft: FC03, Fragmentierung, geschlossene Sockets, Timeout, Busy-Retry, Register-Cache und gültige Teilmessungen.");
