import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(mkdtempSync(path.join(tmpdir(), "emu-history-")), "history.mjs");
execFileSync("pnpm", ["--filter", "@workspace/api-server", "exec", "esbuild",
  "src/lib/emu/history-model.ts", "--bundle", "--platform=node", "--format=esm", `--outfile=${output}`],
  { cwd: root, stdio: "pipe" });
const { emptyHistory, appendHistory, historyPoints, historyWindow, historyInterval } = await import(pathToFileURL(output));
const start = Date.parse("2026-12-04T12:00:00Z");
const sample = (seconds, powerW, energyWh) => ({ time: start + seconds * 1000, powerW, energyWh, interval: 10 });
const latest = (state, seconds) => historyPoints(state, start + seconds * 1000).at(-1);
let state = appendHistory(emptyHistory(), sample(0, 1000, "1000000"));
assert.equal(latest(state, 0).energyKwh, null);
state = appendHistory(state, sample(10, 2000, "1000020"));
assert.equal(latest(state, 10).powerW, 1500);
assert.equal(latest(state, 10).energyKwh, .02);
// State round-trips across restarts without using resettable/calendar counters.
state = JSON.parse(JSON.stringify(state));
state = appendHistory(state, sample(20, 1500, "1000030"));
assert.equal(latest(state, 20).energyKwh, .03);
// One failed sample does not erase the valid samples in the whole interval.
state = appendHistory(state, sample(30, null, null));
assert.equal(latest(state, 30).powerW, 1500);
assert.equal(latest(state, 30).energyKwh, .03);
assert.equal(latest(state, 30).partial, true);
state = appendHistory(state, sample(40, 1700, "1000100"));
assert.equal(latest(state, 40).energyKwh, .03); // outage delta was NOT attributed
state = appendHistory(state, sample(50, 1800, "1000110"));
assert.equal(latest(state, 50).energyKwh, .04); // valid new samples resume
assert.equal(latest(JSON.parse(JSON.stringify(state)), 50).energyKwh, .04);
let entirelyMissing = appendHistory(emptyHistory(), sample(0, null, null));
assert.equal(latest(entirelyMissing, 0).powerW, null);
assert.equal(latest(entirelyMissing, 0).energyKwh, null);
// Do not allocate accumulated outage consumption to the first reconnect sample.
state = appendHistory(state, sample(7200, 1800, "1009000"));
assert.equal(latest(state, 7200).energyKwh, null);
const gap = historyPoints(state, start + 7200 * 1000).find(p => Date.parse(p.time) === start + 3600 * 1000);
assert.equal(gap.powerW, null);
assert.equal(gap.energyKwh, null);
// New complete intervals resume with only observed counter differences.
state = appendHistory(state, sample(8090, 2000, "1009500"));
state = appendHistory(state, sample(8100, 2000, "1009505"));
assert.equal(latest(state, 8100).energyKwh, .005);
// Defence in depth: a backwards counter can never seed a false reconnect spike.
let regressed = appendHistory(emptyHistory(), sample(0, 1000, "900000"));
regressed = appendHistory(regressed, sample(10, 1000, "0"));
assert.equal(regressed.previous.energyWh, null);
regressed = appendHistory(regressed, sample(20, 1000, "903000"));
assert.equal(latest(regressed, 20).energyKwh, null);
// Real zero usage is valid when two trustworthy total readings are unchanged.
let zero = appendHistory(emptyHistory(), sample(0, -300, "400000"));
zero = appendHistory(zero, sample(10, -500, "400000"));
assert.equal(latest(zero, 10).energyKwh, 0);
assert.equal(latest(zero, 10).powerW, -400);
// Slow polling cannot allocate an entire hour's usage to a 15-minute bar.
let slow = appendHistory(emptyHistory(), { ...sample(0, 1000, "400000"), interval: 3600 });
slow = appendHistory(slow, { ...sample(3600, 1000, "401000"), interval: 3600 });
assert.equal(latest(slow, 3600).energyKwh, null);
// An empty/new meter is a full 48h null timeline, never fabricated measurements.
const missing = historyPoints(emptyHistory(), start + 1);
assert.ok(missing.length >= 192 && missing.length <= 193);
assert.ok(missing.every(p => p.powerW === null && p.energyKwh === null));
assert.equal(Date.parse(missing[0].time), start + 1 - historyWindow);
// Pruning bounds disk and memory; the clipped first interval is not overcounted.
state = appendHistory(state, { ...sample(0, 1000, "1010000"), time: start + historyWindow + historyInterval });
assert.ok(state.buckets.every(b => b.start >= start + historyInterval));
const clipped = historyPoints(state, start + historyWindow + historyInterval + 1000)[0];
assert.equal(clipped.powerW, null);
assert.equal(clipped.energyKwh, null);
// Actual persistence across independent processes, not merely an in-memory JSON round trip.
const repository = path.join(path.dirname(output), "repository.mjs");
execFileSync("pnpm", ["--filter", "@workspace/api-server", "exec", "esbuild",
  "src/lib/emu/history.ts", "--bundle", "--platform=node", "--format=esm", `--outfile=${repository}`],
  { cwd: root, stdio: "pipe" });
const fixture = `
  import assert from "node:assert/strict";
  import {recordHistory,getHistory,deleteHistory} from ${JSON.stringify(pathToFileURL(repository).href)};
  const meter={id:"persistence-check",demo:false,interval:10};
  const now=Date.parse("2026-12-04T12:00:00Z");
  if(process.argv[1]==="write"){
    for(const [offset,power,energy] of [[0,1000,900],[10000,2000,900.02]]){
      recordHistory(meter,{status:"online",lastSeen:new Date(now+offset).toISOString(),readings:[
        {key:"power",value:power},{key:"energy_import",value:energy}
      ]});
    }
  }else{
    const h=getHistory(meter,now+20000);
    assert.equal(h.points.at(-1).energyKwh,.02);
    assert.equal(h.points.at(-1).powerW,1500);
    deleteHistory(meter.id);
    assert.ok(getHistory(meter,now+20000).points.every(p=>p.energyKwh===null));
  }
`;
const env = { ...process.env, NODE_ENV: "production", EMU_DATA_DIR: path.join(path.dirname(output), "data") };
for (const mode of ["write", "read"]) execFileSync(process.execPath, ["--input-type=module", "-e", fixture, mode], { env, stdio: "pipe" });
console.info("48h-Verlauf geprüft: Teilintervalle statt Datenverlust, echte Datei-Persistenz über Prozessneustart, Lücken, Rücksprünge und Nullverbrauch.");
