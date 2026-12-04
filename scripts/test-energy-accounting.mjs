import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(mkdtempSync(path.join(tmpdir(), "emu-energy-")), "accounting.mjs");
execFileSync("pnpm", ["--filter", "@workspace/api-server", "exec", "esbuild",
  "src/lib/emu/energy-accounting.ts", "--bundle", "--platform=node", "--format=esm", `--outfile=${target}`],
  { cwd: root, stdio: "pipe" });
const { accountEnergy, kwhToWh, whToKwh, calendarView } = await import(pathToFileURL(target));
const reading = (value, key = "energy_import") => ({ key, value, unit: "kWh" });
const run = (value, previous, time, extra = []) =>
  accountEnergy([reading(value), ...extra], previous, new Date(time), 10, "Europe/Berlin");

let result = run(900, undefined, "2026-12-04T10:00:00Z", [reading(120, "energy_import_t1")]);
assert.equal(result.periods.day.value, 0);
assert.equal(result.periods.day.partial, true);
// Simulate disk persistence + process restart; no reliance on an in-memory cache.
let ledger = JSON.parse(JSON.stringify(result.ledger));
result = run(0, ledger, "2026-12-04T10:00:10Z", [reading(0, "energy_import_t1")]);
assert.equal(result.readings[0].value, null);
assert.equal(result.readings[1].value, null);
assert.equal(result.periods.day.value, null);
assert.equal(result.ledger.highWater.energy_import, "900000");
assert.ok(result.warning);
result = run(null, result.ledger, "2026-12-04T10:00:20Z");
assert.equal(result.periods.day.value, null);
result = run(903, result.ledger, "2026-12-04T10:00:30Z", [reading(121, "energy_import_t1")]);
assert.equal(result.readings[0].value, 903);
assert.equal(result.readings[1].value, 121);
assert.equal(result.periods.day.value, 3);
assert.equal(result.periods.month.value, 3);
assert.equal(result.periods.year.value, 3);
// Equal counters are valid and never reset consumption.
result = run(903, result.ledger, "2026-12-04T10:00:40Z");
assert.equal(result.periods.day.value, 3);
// Zero, negative and malformed values cannot invalidate a stored high-water mark.
for (const invalid of [0, -1, "NaN", Infinity]) {
  const dropped = run(invalid, result.ledger, "2026-12-04T10:00:50Z");
  assert.equal(dropped.readings[0].value, null);
  assert.equal(dropped.ledger.highWater.energy_import, "903000");
}
// Normal Berlin midnight rollover assigns the sampled interval to the new day.
let boundary = run(1000, undefined, "2026-12-04T22:59:50Z");
boundary = run(1000.003, boundary.ledger, "2026-12-04T23:00:00Z");
assert.equal(boundary.periods.day.period, "2026-12-05");
assert.equal(boundary.periods.day.value, .003);
assert.equal(boundary.periods.day.partial, false);
assert.equal(boundary.periods.month.value, .003);
// A long outage across midnight cannot be split honestly: new day is partial.
boundary = run(1002, boundary.ledger, "2026-12-06T01:00:00Z");
assert.equal(boundary.periods.day.value, 0);
assert.equal(boundary.periods.day.partial, true);
assert.equal(boundary.periods.month.value, 2);
// Dec/Jan rollover changes all 3 calendar buckets only at the real boundary.
let year = run(5000, undefined, "2026-12-31T22:59:50Z");
year = run(5000.01, year.ledger, "2026-12-31T23:00:00Z");
assert.equal(year.periods.year.period, "2027");
assert.equal(year.periods.month.period, "2027-01");
assert.equal(year.periods.day.period, "2027-01-01");
assert.equal(year.periods.year.value, .01);
// DST fallback repeats an hour, not the date; it must not restart daily energy.
let dst = run(100, undefined, "2026-10-25T00:50:00Z");
dst = run(101, dst.ledger, "2026-10-25T01:10:00Z");
assert.equal(dst.periods.day.value, 1);
// Large 64-bit energy counters keep exact decimal precision.
assert.equal(kwhToWh("9007199254740993.123"), 9007199254740993123n);
assert.equal(whToKwh(9007199254740993123n), "9007199254740993.123");
let huge = run("9007199254740993.123", undefined, "2026-12-04T10:00:00Z");
huge = run("9007199254740993.126", huge.ledger, "2026-12-04T10:00:10Z");
assert.equal(huge.periods.day.value, .003);
assert.equal(calendarView(huge.ledger, false, new Date("2026-12-04T10:00:10Z"), "Europe/Berlin").day.value, null);
console.info("Energie-Prüfungen bestanden: Rücksprünge, Neustart, Tarife, Kalenderwechsel, DST, Lücken und 64-Bit-Präzision.");
