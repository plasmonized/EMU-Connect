import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const directory = mkdtempSync(path.join(tmpdir(), "emu-frames-"));
const output = path.join(directory, "connection.mjs");
execFileSync("pnpm", ["--filter", "@workspace/api-server", "exec", "esbuild",
  "src/lib/emu/modbus-connection.ts", "--bundle", "--platform=node", "--format=esm", `--outfile=${output}`],
{ stdio: "pipe" });
const { ModbusConnection } = await import(pathToFileURL(output));
const sockets = new Set();
let scenario;

function reply(request, raw = 900000n) {
  assert.equal(request.length, 12);
  assert.equal(request[7], 3);
  assert.equal(request.readUInt16BE(8), 4201);
  assert.equal(request.readUInt16BE(10), 4);
  const frame = Buffer.alloc(17);
  request.copy(frame, 0, 0, 2);
  frame.writeUInt16BE(11, 4);
  frame[6] = request[6]; frame[7] = 3; frame[8] = 8;
  frame.writeBigInt64BE(raw, 9);
  return frame;
}

const server = createServer(socket => {
  sockets.add(socket);
  socket.on("error", () => {});
  socket.on("close", () => sockets.delete(socket));
  // The simulator also treats TCP as a byte stream, not 1 data event = 1 request.
  let buffered = Buffer.alloc(0);
  let count = 0;
  socket.on("data", chunk => {
    buffered = Buffer.concat([buffered, chunk]);
    while (buffered.length >= 12) {
      const request = buffered.subarray(0, 12);
      buffered = buffered.subarray(12);
      scenario(socket, request, ++count);
    }
  });
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
async function run(handler, check, timeout = 250) {
  scenario = handler;
  const connection = new ModbusConnection(timeout);
  await connection.open("127.0.0.1", port);
  try { await check(connection); } finally { connection.close(); }
}
const expect900 = async connection => assert.equal((await connection.read(4202, 4, 1)).readBigInt64BE(), 900000n);

try {
  // Fragment at every possible boundary, including inside MBAP and int64 data.
  for (let split = 1; split < 17; split++) {
    await run((socket, request) => {
      const frame = reply(request);
      socket.write(frame.subarray(0, split));
      setTimeout(() => { if (!socket.destroyed) socket.write(frame.subarray(split)); }, 2);
    }, expect900);
  }
  // Regression: first response + prefix of duplicate in one TCP chunk, with
  // the duplicate's tail arriving while the next transaction is pending.
  await run((socket, request, count) => {
    const frame = reply(request, count === 1 ? 900000n : 903000n);
    if (count === 1) {
      socket.write(Buffer.concat([frame, frame.subarray(0, 5)]));
      setTimeout(() => { if (!socket.destroyed) socket.write(frame.subarray(5)); }, 10);
    } else {
      setTimeout(() => { if (!socket.destroyed) socket.write(frame); }, 25);
    }
  }, async connection => {
    await expect900(connection);
    assert.equal((await connection.read(4202, 4, 1)).readBigInt64BE(), 903000n);
  });
  // Complete duplicates while idle must not contaminate the next reply.
  await run((socket, request, count) => {
    const frame = reply(request);
    socket.write(count === 1 ? Buffer.concat([frame, frame]) : frame);
  }, async connection => { await expect900(connection); await delay(5); await expect900(connection); });
  // Reject bad frames, never decode their payload as a valid energy reading.
  const invalid = [
    ["length", frame => frame.writeUInt16BE(0, 4), /Telegrammlänge.*Register 4202.*MBAP/],
    ["protocol", frame => frame.writeUInt16BE(1, 2), /Protokollkennung/],
    ["transaction", frame => frame.writeUInt16BE(999, 0), /Header passt/],
    ["unit", frame => { frame[6] = 2; }, /Header passt/],
    ["function", frame => { frame[7] = 4; }, /Byteanzahl/],
    ["byte count", frame => { frame[8] = 6; }, /Byteanzahl/],
  ];
  for (const [name, mutate, expected] of invalid) {
    await run((socket, request) => { const frame = reply(request); mutate(frame); socket.write(frame); },
      async connection => {
        await assert.rejects(connection.read(4202, 4, 1), expected, name);
        await assert.rejects(connection.read(4202, 4, 1), expected, "Bad socket must not be reused");
      });
  }
  await run((socket, request) => socket.write(reply(request).subarray(0, 12)),
    async connection => { await assert.rejects(connection.read(4202, 4, 1), /überschritten.*12 Antwortbytes/); }, 40);
  await run((socket, request) => socket.end(reply(request)),
    async connection => { await expect900(connection); await delay(10); await assert.rejects(connection.read(4202, 4, 1), /geschlossen/); });
  await run((socket, request, count) => {
    if (count === 1) {
      const frame = reply(request).subarray(0, 9);
      frame.writeUInt16BE(3, 4); frame[7] = 0x83; frame[8] = 6;
      socket.write(frame);
    } else socket.write(reply(request));
  }, async connection => {
    await assert.rejects(connection.read(4202, 4, 1), error => error.modbusCode === 6);
    await expect900(connection);
  });
  await run((socket, request) => {
    setTimeout(() => { if (!socket.destroyed) socket.write(reply(request)); }, 10);
  }, async connection => {
    const first = connection.read(4202, 4, 1);
    await assert.rejects(connection.read(4202, 4, 1), /Parallele Anfragen/);
    assert.equal((await first).readBigInt64BE(), 900000n);
    await assert.rejects(connection.read(0, 4, 1), /Leseparameter/);
  });
  console.info("TCP-Framing geprüft: alle 16 Trennstellen, zusammengefasste/geteilte Duplikate, Headerfehler, unvollständige Antworten, Verbindungsschluss, Busy und Parallelität.");
} finally {
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => server.close(resolve));
  rmSync(directory, { recursive: true, force: true });
}
