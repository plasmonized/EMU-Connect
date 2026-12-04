// Pure accounting: decimal kWh values are represented as integer Wh internally.
// Never treat missing readings, transport failures or lower counters as a reset.
export const energyTimezone = process.env.EMU_TIME_ZONE || process.env.TZ || "Europe/Berlin";
export type EnergyValue = number | string | null;
type Kind = "day" | "month" | "year";
interface CalendarCounter { key: string; baselineWh: string; startedAt: string; partial: boolean }
export interface EnergyLedger {
  highWater: Record<string, string>;
  calendar: Partial<Record<Kind, CalendarCounter>>;
  lastAcceptedAt: string | null;
  timezone: string;
}
interface EnergyReading { key: string; value: EnergyValue; unit: string }
export interface CalendarView { value: EnergyValue; period: string; startedAt: string | null; partial: boolean }
export interface PeriodsView { day: CalendarView; month: CalendarView; year: CalendarView; timezone: string }
const kinds: Kind[] = ["day", "month", "year"];

export function kwhToWh(value: number | string): bigint | null {
  if (typeof value === "number" && (!Number.isFinite(value) || value < 0)) return null;
  const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(String(value));
  if (!match) return null;
  return BigInt(match[1]!) * 1000n + BigInt((match[2] || "").padEnd(3, "0"));
}
export function whToKwh(value: bigint): number | string {
  if (value <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(value) / 1000;
  return `${value / 1000n}.${String(value % 1000n).padStart(3, "0")}`;
}
function calendarKeys(now: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (key: string) => parts.find(p => p.type === key)!.value;
  return { day: `${get("year")}-${get("month")}-${get("day")}`, month: `${get("year")}-${get("month")}`, year: get("year") };
}
export function emptyPeriods(now = new Date(), timezone = energyTimezone): PeriodsView {
  const keys = calendarKeys(now, timezone);
  const period = (kind: Kind): CalendarView => ({ value: null, period: keys[kind], startedAt: null, partial: true });
  return { day: period("day"), month: period("month"), year: period("year"), timezone };
}
export function calendarView(ledger: EnergyLedger | undefined, validImport: boolean, now = new Date(), timezone = energyTimezone): PeriodsView {
  const result = emptyPeriods(now, timezone);
  if (!ledger || ledger.timezone !== timezone) return result;
  const current = ledger.highWater.energy_import;
  for (const kind of kinds) {
    const counter = ledger.calendar[kind];
    if (counter && counter.key === result[kind].period) {
      const delta = current === undefined ? -1n : BigInt(current) - BigInt(counter.baselineWh);
      result[kind] = {
        value: validImport && delta >= 0n ? whToKwh(delta) : null,
        period: counter.key, startedAt: counter.startedAt, partial: counter.partial,
      };
    }
  }
  return result;
}
export function accountEnergy<T extends EnergyReading>(
  readings: T[], previous: EnergyLedger | undefined, now: Date, interval: number, timezone = energyTimezone,
) {
  const ledger: EnergyLedger = {
    highWater: { ...previous?.highWater },
    calendar: previous?.timezone === timezone ? { ...previous.calendar } : {},
    lastAcceptedAt: previous?.lastAcceptedAt || null, timezone,
  };
  let suppressed = 0;
  const accepted = readings.map(reading => {
    if (reading.unit !== "kWh") return reading;
    const prior = ledger.highWater[reading.key];
    if (reading.value === null) return reading;
    const next = kwhToWh(reading.value);
    if (next === null || (prior !== undefined && next < BigInt(prior))) {
      suppressed++;
      return { ...reading, value: null };
    }
    ledger.highWater[reading.key] = next.toString();
    return reading;
  });
  const importer = accepted.find(r => r.key === "energy_import");
  const validImport = importer?.value !== undefined && importer.value !== null;
  if (validImport) {
    const next = ledger.highWater.energy_import!;
    const previousWh = previous?.highWater.energy_import;
    const keys = calendarKeys(now, timezone);
    const smallGap = previous?.lastAcceptedAt &&
      now.getTime() - Date.parse(previous.lastAcceptedAt) <= Math.max(interval * 3000, 30000);
    for (const kind of kinds) {
      if (ledger.calendar[kind]?.key === keys[kind]) continue;
      // Normal rollover: assign the interval delta at its acquisition time.
      // After a long outage crossing a boundary, the split is unknowable:
      // restart that period at the first valid reading and flag it incomplete.
      const usePrior = !!smallGap && previousWh !== undefined && previous?.timezone === timezone;
      ledger.calendar[kind] = {
        key: keys[kind], baselineWh: usePrior ? previousWh : next,
        startedAt: now.toISOString(), partial: !usePrior,
      };
    }
    ledger.lastAcceptedAt = now.toISOString();
  }
  return {
    readings: accepted, ledger,
    periods: calendarView(ledger, validImport, now, timezone),
    warning: suppressed ? `${suppressed} rückläufige oder ungültige kWh-Werte ausgeblendet. Der letzte gültige Stand bleibt gespeichert; es wird kein künstlicher Nullwert gesendet.` : null,
  };
}
