import { AlertTriangle } from "lucide-react";
import type { EnergyPeriod, Meter } from "@workspace/api-client-react";
import { fmtDate, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";

function val(v: EnergyPeriod["value"]): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? fmtNum(v, 2) : null;
  const n = Number(v);
  return Number.isFinite(n) ? fmtNum(n, 2) : v;
}

function Cell({ label, p, i }: { label: string; p: EnergyPeriod; i: number }) {
  const v = val(p.value);
  return (
    <div data-testid={`energy-${label}`} style={{ animationDelay: `${i * 60}ms` }} className="rise min-w-0 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{label}</span>
        {p.partial && (
          <span title="Erfassung begann nach Beginn des Zeitraums oder enthält Lücken" className="rounded-full border border-[hsl(44_70%_75%)] bg-[hsl(44_90%_92%)] px-1.5 py-px text-[10px] font-medium text-[hsl(38_80%_28%)]">Teilzeitraum</span>
        )}
      </div>
      <div className={cn("tnum mt-1 font-display text-2xl font-bold", v === null && "text-muted-foreground/60")}>
        {v ?? "–"}<span className="ml-1 font-sans text-xs font-normal text-muted-foreground">kWh</span>
      </div>
      <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">{p.period || "–"}</div>
      {p.startedAt && <div className="text-[10px] text-muted-foreground">erfasst seit {fmtDate(p.startedAt)}</div>}
    </div>
  );
}

export function EnergyPeriodsPanel({ meter }: { meter: Meter }) {
  const ep = meter.energyPeriods;
  if (!ep) return null;
  return (
    <section className="rise mb-6 overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
        <h2 className="text-sm font-semibold">Verbrauch nach Kalenderzeitraum</h2>
        <span className="font-mono text-[11px] text-muted-foreground">Zeitzone {ep.timezone}</span>
      </div>
      <div className="grid grid-cols-1 divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Cell label="Tagesverbrauch" p={ep.day} i={0} />
        <Cell label="Monatsverbrauch" p={ep.month} i={1} />
        <Cell label="Jahresverbrauch" p={ep.year} i={2} />
      </div>
      {meter.energyWarning && (
        <div data-testid="text-energy-warning" className="flex gap-2 border-t bg-[hsl(44_90%_95%)] px-5 py-2.5 text-xs text-[hsl(38_80%_24%)]">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />{meter.energyWarning}
        </div>
      )}
      <p className="border-t px-5 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
        Die Erfassung beginnt mit der ersten Aktivierung; früherer Verbrauch lässt sich nicht rekonstruieren. Zeiträume mit Lücken sind als Teilzeitraum gekennzeichnet. Zeitzone: Europe/Berlin, sofern lokal nicht per EMU_TIME_ZONE oder TZ anders gesetzt.
      </p>
    </section>
  );
}
