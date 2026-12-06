import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { localPackageConfig } from "./homeassistant-config.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destination = path.join(root, "generated-artifacts/homeassistant/emu_connect");
// These values only affect build-time static asset URLs; no network service starts.
execFileSync("pnpm", ["--filter", "@workspace/emu-connect", "run", "build"], {
  cwd: root, stdio: "inherit", env: { ...process.env, PORT: "8099", BASE_PATH: "./" },
});
execFileSync("pnpm", ["--filter", "@workspace/api-server", "run", "build"], { cwd: root, stdio: "inherit" });
mkdirSync(destination, { recursive: true });
cpSync(path.join(root, "homeassistant/emu_connect"), destination, { recursive: true });
const version = readFileSync(path.join(root, "VERSION"), "utf8").trim();
writeFileSync(path.join(destination, "config.yaml"), localPackageConfig(
  readFileSync(path.join(root, "config.yaml"), "utf8"), version,
));
cpSync(path.join(root, "CHANGELOG.md"), path.join(destination, "CHANGELOG.md"));
cpSync(path.join(root, "artifacts/api-server/dist"), path.join(destination, "dist"), { recursive: true });
cpSync(path.join(root, "artifacts/emu-connect/dist/public"), path.join(destination, "public"), { recursive: true });
console.info("Home Assistant App vorbereitet:", destination);
console.info("Den Ordner emu_connect in den lokalen Apps-Ordner des HA-Hosts kopieren; dort bauen/installieren.");
console.info("Dieses Skript baut oder startet keine Container und prüft keine Supervisor-Installation.");
