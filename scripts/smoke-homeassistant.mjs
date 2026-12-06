// Runs on each architecture in CI with --network none and no mounted user data.
// Can also check a locally generated package via EMU_SMOKE_APP_DIR.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm, stat } from "node:fs/promises";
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

async function start(ingress, startupPassword = "") {
  const port = await freePort();
  child = spawn(process.execPath, ["dist/index.mjs"], {
    cwd: appDir,
    // Deliberately do not forward credentials, MQTT or development variables.
    env: {
      PATH: process.env.PATH, NODE_ENV: "production", PORT: String(port),
      EMU_DATA_DIR: temporary, EMU_STATIC_DIR: path.join(appDir, "public"),
      EMU_REQUIRE_INGRESS: String(ingress), TZ: "Europe/Berlin",
      EMU_MQTT_PASSWORD: startupPassword,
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
  // Synthetic fixtures only. No real credentials or broker connections.
  const legacyFixture = "fixture-startup-credential";
  const uiFixture = "fixture-ui-credential";
  const base = await start(false, legacyFixture);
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

  const mqttConfig = {
    host: "192.168.88.10", port: 1884, username: "fixture-user", tls: true,
    enabled: false, discoveryPrefix: "ha_fixture", topicPrefix: "emu_fixture",
  };
  const configFile = path.join(temporary, "emu-config.json");
  const stored = async () => JSON.parse(await readFile(configFile, "utf8"));
  async function saveMqtt(baseUrl, body, status = 200) {
    const response = await fetch(`${baseUrl}/api/mqtt`, {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status);
    const result = await response.json();
    assert.equal("password" in result, false);
    assert.equal("clearPassword" in result, false);
    for (const fixture of [legacyFixture, uiFixture]) {
      assert.equal(JSON.stringify(result).includes(fixture), false);
    }
    return result;
  }
  const migrated = await saveMqtt(base, mqttConfig);
  assert.equal(migrated.passwordConfigured, true);
  assert.equal((await stored()).mqttPassword, legacyFixture);
  assert.deepEqual((await stored()).mqtt, mqttConfig);
  assert.equal((await stat(configFile)).mode & 0o777, 0o600);
  await stop();

  const resumed = await start(false, "different-startup-fixture");
  const restored = await (await fetch(`${resumed}/api/mqtt`)).json();
  for (const [key, value] of Object.entries(mqttConfig)) assert.equal(restored[key], value);
  assert.equal(restored.passwordConfigured, true);
  assert.equal((await stored()).mqttPassword, legacyFixture);
  await saveMqtt(resumed, { ...mqttConfig, password: uiFixture });
  assert.equal((await stored()).mqttPassword, uiFixture);
  await saveMqtt(resumed, { ...mqttConfig, username: "updated-fixture-user" });
  assert.equal((await stored()).mqttPassword, uiFixture);
  await saveMqtt(resumed, { ...mqttConfig, password: uiFixture, clearPassword: true }, 400);
  assert.equal((await stored()).mqttPassword, uiFixture);
  await saveMqtt(resumed, { ...mqttConfig, password: "" }, 400);
  assert.equal((await stored()).mqttPassword, uiFixture);
  const cleared = await saveMqtt(resumed, { ...mqttConfig, clearPassword: true });
  assert.equal(cleared.passwordConfigured, false);
  assert.equal((await stored()).mqttPassword, "");
  assert.equal((await stat(configFile)).mode & 0o777, 0o600);
  await stop();

  const clearedRestart = await start(false, legacyFixture);
  const afterRestart = await (await fetch(`${clearedRestart}/api/mqtt`)).json();
  assert.equal(afterRestart.passwordConfigured, false, "Cleared password must not fall back to startup options");
  assert.equal("password" in afterRestart, false);
  for (const route of ["/api/mqtt", "/api/overview", "/api/activity"]) {
    const body = await (await fetch(`${clearedRestart}${route}`)).text();
    for (const fixture of [legacyFixture, uiFixture]) assert.equal(body.includes(fixture), false);
  }
  await stop();

  // Production run.sh enables this restriction; forged headers must not bypass it.
  const protectedBase = await start(true);
  for (const url of ["/", "/api/healthz"]) {
    const response = await fetch(`${protectedBase}${url}`, {
      headers: { "x-forwarded-for": "172.30.32.2", "x-ingress-path": "/api/hassio_ingress/test" },
    });
    assert.equal(response.status, 403);
  }
  console.info("Home Assistant smoke test passed: API/web/Ingress, MQTT create/change/keep/clear, legacy migration, 0600 permissions, restart persistence and secret-free responses.");
} finally {
  await stop();
  await rm(temporary, { recursive: true, force: true });
}
