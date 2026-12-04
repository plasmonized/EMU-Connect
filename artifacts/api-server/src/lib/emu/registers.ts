// EMU Professional TCP/IP specification 1.4 (2024-06-13), sections 3.3–3.5.
// Addresses are the manual's ONE-based decimal addresses; subtract once on wire.
export interface Register {
  key: string;
  name: string;
  address: number;
  words: number;
  unit: string;
  category: string;
  scale: number;
}
export const registers: Register[] = [];
function add(key: string, name: string, address: number, words: number, unit: string, category: string, scale = 1) {
  registers.push({ key, name, address, words, unit, category, scale });
}
add("system_time", "Systemzeit", 4200, 2, "", "Diagnose");
for (const [base, key, label, unit] of [
  [4202, "energy_import", "Wirkenergie Bezug", "kWh"],
  [4362, "reactive_inductive", "Blindenergie induktiv", "kvarh"],
] as const) {
  const category = unit === "kWh" ? "Energie" : "Blindenergie";
  add(key, `${label} gesamt`, base, 4, unit, category, 0.001);
  for (let phase = 1; phase <= 3; phase++)
    add(`${key}_l${phase}`, `${label} L${phase}`, base + phase * 4, 4, unit, category, 0.001);
  for (let tariff = 1; tariff <= 4; tariff++) {
    for (let phase = 1; phase <= 3; phase++)
      add(`${key}_t${tariff}_l${phase}`, `${label} L${phase} Tarif ${tariff}`, base + 16 + (tariff - 1) * 16 + (phase - 1) * 4, 4, unit, category, 0.001);
    add(`${key}_t${tariff}`, `${label} Tarif ${tariff}`, base + 28 + (tariff - 1) * 16, 4, unit, category, 0.001);
  }
}
for (const [base, key, label, unit] of [
  [4282, "energy_export", "Wirkenergie Lieferung", "kWh"],
  [4442, "reactive_capacitive", "Blindenergie kapazitiv", "kvarh"],
] as const) {
  const category = unit === "kWh" ? "Energie" : "Blindenergie";
  add(key, `${label} gesamt`, base, 4, unit, category, 0.001);
  for (let tariff = 1; tariff <= 4; tariff++)
    add(`${key}_t${tariff}`, `${label} Tarif ${tariff}`, base + 28 + (tariff - 1) * 16, 4, unit, category, 0.001);
}
for (const [base, key, name, unit] of [
  [4522, "power", "Wirkleistung", "W"],
  [4530, "reactive_power", "Blindleistung", "var"],
  [4538, "apparent_power", "Scheinleistung", "VA"],
] as const) {
  for (let phase = 1; phase <= 3; phase++)
    add(`${key}_l${phase}`, `${name} L${phase}`, base + (phase - 1) * 2, 2, unit, "Leistung");
  add(key, `${name} gesamt`, base + 6, 2, unit, "Leistung");
}
for (let tariff = 1; tariff <= 4; tariff++)
  add(`power_max_t${tariff}`, `Max. Wirkleistung Tarif ${tariff} (15 min)`, 4546 + (tariff - 1) * 2, 2, "W", "Min / Max");
add("power_max", "Max. Wirkleistung gesamt (15 min)", 4554, 2, "W", "Min / Max");
for (let phase = 1; phase <= 3; phase++) {
  const p = phase - 1;
  add(`power_max_l${phase}`, `Max. Wirkleistung L${phase}`, 4556 + p * 2, 2, "W", "Min / Max");
  add(`power_max_time_l${phase}`, `Zeitpunkt max. Wirkleistung L${phase}`, 4562 + p * 2, 2, "", "Min / Max");
  add(`voltage_l${phase}`, `Spannung L${phase}`, 4568 + p, 1, "V", "Spannung", 0.1);
  add(`voltage_min_l${phase}`, `Min. Spannung L${phase}`, 4574 + p, 1, "V", "Min / Max", 0.1);
  // Manual repeats L2 at 4581; use the register number in label, not guessed L3.
  add(`voltage_min_time_${phase}`, `Zeitpunkt min. Spannung (${4577 + p * 2})`, 4577 + p * 2, 2, "", "Min / Max");
  add(`voltage_max_l${phase}`, `Max. Spannung L${phase}`, 4583 + p, 1, "V", "Min / Max", 0.1);
  add(`voltage_max_time_l${phase}`, `Zeitpunkt max. Spannung L${phase}`, 4586 + p * 2, 2, "", "Min / Max");
  add(`current_l${phase}`, `Strom L${phase}`, 4592 + p * 2, 2, "A", "Strom", 0.001);
  add(`current_min_l${phase}`, `Min. Strom L${phase}`, 4600 + p * 2, 2, "A", "Min / Max", 0.001);
  add(`current_min_time_l${phase}`, `Zeitpunkt min. Strom L${phase}`, 4606 + p * 2, 2, "", "Min / Max");
  add(`current_max_l${phase}`, `Max. Strom L${phase}`, 4612 + p * 2, 2, "A", "Min / Max", 0.001);
  add(`current_max_time_l${phase}`, `Zeitpunkt max. Strom L${phase}`, 4618 + p * 2, 2, "", "Min / Max");
  add(`power_factor_l${phase}`, `Leistungsfaktor L${phase}`, 4624 + p, 1, "", "Netzqualität", 0.01);
}
["L1–L2", "L2–L3", "L3–L1"].forEach((pair, i) =>
  add(`voltage_pair_${i + 1}`, `Spannung ${pair}`, 4571 + i, 1, "V", "Spannung", 0.1));
add("current", "Strom gesamt", 4598, 2, "A", "Strom", 0.001);
add("frequency", "Netzfrequenz", 4627, 1, "Hz", "Netzqualität", 0.1);
add("power_failures", "Spannungsausfälle", 4628, 1, "", "Diagnose");
add("transformer_ratio", "Stromwandlerfaktor", 4629, 1, "", "Diagnose");
add("tariff", "Aktueller Tarif", 4630, 1, "", "Diagnose");
// 32-bit duplicate energy counters are intentionally not exported: use 64-bit above.
registers.sort((a, b) => a.address - b.address);

export function decode(data: Buffer, reg: Register): number | string | null {
  const raw = reg.words === 4 ? data.readBigInt64BE() :
    BigInt(reg.words === 2 ? data.readInt32BE() : data.readInt16BE());
  if (raw === -(1n << BigInt(reg.words * 16 - 1))) return null;
  if (reg.key.includes("_time")) {
    const millis = Number(raw) * 1000;
    return millis > 0 ? new Date(millis).toISOString() : null;
  }
  if (raw > BigInt(Number.MAX_SAFE_INTEGER) || raw < BigInt(Number.MIN_SAFE_INTEGER)) {
    // Preserve exact decimal precision for very large 64-bit counters.
    if (reg.scale === 0.001) {
      const sign = raw < 0n ? "-" : "";
      const abs = raw < 0n ? -raw : raw;
      return `${sign}${abs / 1000n}.${String(abs % 1000n).padStart(3, "0")}`;
    }
    return raw.toString();
  }
  return Number((Number(raw) * reg.scale).toFixed(6));
}
