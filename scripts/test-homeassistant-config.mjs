import assert from "node:assert/strict";
import { test } from "node:test";
import { localPackageConfig } from "./homeassistant-config.mjs";

test("manual package uses staged version and removes active remote image", () => {
  const input = 'name: "EMU Connect"\nversion: "0.02"\nimage: "ghcr.io/example/emu-connect"\nslug: emu_connect\noptions:\n  mqtt_host: ""\n';
  assert.equal(localPackageConfig(input, "0.03"),
    'name: "EMU Connect"\nversion: "0.03"\nslug: emu_connect\noptions:\n  mqtt_host: ""\n');
  assert.equal(localPackageConfig(localPackageConfig(input, "0.03"), "0.03"),
    localPackageConfig(input, "0.03"));
});
test("manual package supports the initial source-build config", () => {
  assert.equal(localPackageConfig('version: "0.02"\nslug: emu_connect\n', "0.03"),
    'version: "0.03"\nslug: emu_connect\n');
});
test("malformed versions and ambiguous configurations are rejected", () => {
  for (const version of ["0.3", "0.03\nimage: evil", "v0.03", "", "1.2.3"]) {
    assert.throws(() => localPackageConfig('version: "0.02"\n', version));
  }
  for (const input of ["slug: emu_connect\n", 'version: "0.01"\nversion: "0.02"\n']) {
    assert.throws(() => localPackageConfig(input, "0.03"));
  }
});
