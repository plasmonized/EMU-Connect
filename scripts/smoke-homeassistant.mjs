// Runs on each architecture in CI with --network none and no mounted user data.
// Can also check a locally generated package via EMU_SMOKE_APP_DIR.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { constants } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

assert.ok(Number(process.versions.node.split(".")[0]) >= 24, "Node.js 24+ required");
const appDir = path.resolve(process.env.EMU_SMOKE_APP_DIR || "/app");
const temporary = await mkdtemp(path.join(os.tmpdir(), "emu-image-smoke-"));
const runScript = process.env.EMU_SMOKE_APP_DIR ? path.join(appDir, "run.sh") : "/run.sh";
let child;

async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  const kill = setTimeout(() => child.kill("SIGKILL"), 10000);
  child.kill("SIGTERM");
  try { await exited; } finally { clearTimeout(kill); }
}

async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function start(ingress) {
  const port = await freePort();
  child = spawn(process.execPath, ["dist/index.mjs"], {
    cwd: appDir,
    // Deliberately do not forward credentials, MQTT or development variables.
    env: {
      PATH: process.env.PATH, NODE_ENV: "production", PORT: String(port),
      EMU_DATA_DIR: temporary, EMU_STATIC_DIR: path.join(appDir, "public"),
      EMU_REQUIRE_INGRESS: String(ingress), TZ: "Europe/Berlin",
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  let spawnError;
  child.on("error", error => { spawnError = error; });
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error("Packaged API exited before becoming ready");
    }
    try {
      const response = await fetch(`${base}/api/healthz`, { signal: AbortSignal.timeout(500) });
      assert.equal(response.status, ingress ? 403 : 200);
      return base;
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      await delay(100);
    }
  }
  throw new Error("Packaged API did not become ready");
}

try {
  await access(path.join(appDir, "dist/index.mjs"), constants.R_OK);
  await access(path.join(appDir, "public/index.html"), constants.R_OK);
  await access(runScript, process.env.EMU_SMOKE_APP_DIR ? constants.R_OK : constants.X_OK);
  assert.match(await readFile(runScript, "utf8"), /export EMU_REQUIRE_INGRESS=true/);

  // Exercise the app's existing standalone mode inside the isolated test only.
  const base = await start(false);
  assert.deepEqual(await (await fetch(`${base}/api/healthz`)).json(), { status: "ok" });
  const index = await fetch(`${base}/`);
  assert.equal(index.status, 200);
  const html = await index.text();
  assert.match(html, /<html/i);
  assert.match(html, /<base href="\/">/);
  const asset = html.match(/src="(?:\.\/)?(assets\/[^"]+\.js)"/)?.[1];
  assert.ok(asset, "Built frontend entry asset is missing");
  const assetResponse = await fetch(`${base}/${asset}`);
  assert.equal(assetResponse.status, 200);
  assert.match(assetResponse.headers.get("content-type"), /javascript/);
  const config = JSON.parse(await readFile(path.join(temporary, "emu-config.json"), "utf8"));
  assert.deepEqual(config.meters, [], "Production must never seed demo meters");
  assert.equal(config.mqtt.enabled, false);
  await stop();

  // Production run.sh enables this restriction; forged headers must not bypass it.
  const protectedBase = await start(true);
  for (const url of ["/", "/api/healthz"]) {
    const response = await fetch(`${protectedBase}${url}`, {
      headers: { "x-forwarded-for": "172.30.32.2", "x-ingress-path": "/api/hassio_ingress/test" },
    });
    assert.equal(response.status, 403);
  }
  console.info("Home Assistant image smoke test passed: API, web assets, clean data and Ingress restriction.");
} finally {
  await stop();
  await rm(temporary, { recursive: true, force: true });
}
