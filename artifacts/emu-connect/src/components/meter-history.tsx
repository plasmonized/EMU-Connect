import { useMemo } from "react";
import { Activity } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TooltipProps } from "recharts";
import { useGetMeterHistory, getGetMeterHistoryQueryKey } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, Panel } from "@/components/bits";
import { errMsg } from "@/lib/format";

const ENERGY = "#61A9BD";
const POWER = "#A3A537";

type Row = { t: number; kw: number | null; kwh: number | null; partial: boolean };

const nf = (d: number) => new Intl.NumberFormat("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

function mkFmt(tz: string, opts: Intl.DateTimeFormatOptions) {
  try { return new Intl.DateTimeFormat("de-DE", { ...opts, timeZone: tz }); }
  catch { return new Intl.DateTimeFormat("de-DE", opts); }
}

export function MeterHistoryPanel({ meterId }: { meterId: string }) {
  const q = useGetMeterHistory(meterId, { query: { queryKey: getGetMeterHistoryQueryKey(meterId), refetchInterval: 30000, enabled: !!meterId } });
  const h = q.data;
  const tz = h?.timezone || "Europe/Berlin";
  const f = useMemo(() => ({
    tick: mkFmt(tz, { weekday: "short", hour: "2-digit", minute: "2-digit" }),
    full: mkFmt(tz, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }),
    time: mkFmt(tz, { hour: "2-digit", minute: "2-digit" }),
  }), [tz]);

  const rows = useMemo<Row[]>(() => (h?.points ?? []).map((p) => ({
    t: new Date(p.time).getTime(),
    kw: typeof p.powerW === "number" && Number.isFinite(p.powerW) ? p.powerW / 1000 : null,
    kwh: typeof p.energyKwh === "number" && Number.isFinite(p.energyKwh) ? p.energyKwh : null,
    partial: p.partial,
  })).filter((r) => Number.isFinite(r.t)).sort((a, b) => a.t - b.t), [h?.points]);

  const stats = useMemo(() => {
    const kws = rows.filter((r) => r.kw !== null);
    const kwhs = rows.filter((r) => r.kwh !== null);
    const sum = kwhs.reduce((s, r) => s + (r.kwh as number), 0);
    const peak = kws.reduce<Row | null>((m, r) => (!m || (r.kw as number) > (m.kw as number) ? r : m), null);
    const minKw = kws.reduce((m, r) => Math.min(m, r.kw as number), 0);
    return { valid: Math.max(kws.length, kwhs.length), withPower: kws.length, withEnergy: kwhs.length, sum, peak, hasNeg: minKw < 0, missing: rows.length - rows.filter((r) => r.kw !== null || r.kwh !== null).length };
  }, [rows]);

  const from = h ? new Date(h.from).getTime() : 0;
  const to = h ? new Date(h.to).getTime() : 0;
  const ticks = useMemo(() => {
    if (!from || !to) return [];
    const out: number[] = []; const step = 6 * 3600e3;
    for (let t = Math.ceil(from / step) * step; t <= to; t += step) out.push(t);
    return out;
  }, [from, to]);

  const badge = h?.demo && (
    <span data-testid="badge-history-demo" className="demo-stripes rounded-full border border-[hsl(44_70%_75%)] px-2.5 py-0.5 text-[11px] font-semibold text-[hsl(38_80%_28%)]">Demo · Beispielverlauf</span>
  );

  const title = <span className="flex flex-wrap items-center gap-2">Verlauf 48 Stunden {badge}</span>;

  if (q.isLoading) return (
    <Panel title="Verlauf 48 Stunden" className="mb-6"><div data-testid="history-loading" className="space-y-3"><Skeleton className="h-4 w-56" /><Skeleton className="h-56 w-full rounded-lg" /></div></Panel>
  );
  if (q.isError || !h) return (
    <div className="mb-6"><ErrorState title="Verlauf konnte nicht geladen werden" detail={errMsg(q.error)} onRetry={() => q.refetch()} /></div>
  );

  const summaryText = stats.valid === 0 ? "Keine Daten im Zeitraum." :
    (stats.withEnergy ? `${nf(2).format(stats.sum)} kWh in ${stats.withEnergy} Intervallen mit Daten` : "Noch keine gültigen Verbrauchsintervalle") +
    (stats.peak ? `, höchstes 15-Minuten-Mittel ${nf(2).format(stats.peak.kw as number)} kW um ${f.full.format(stats.peak.t)}` : "") +
    (stats.missing ? `, ${stats.missing} Intervalle ohne Daten` : "") + ".";

  return (
    <Panel title={title} className="rise mb-6" aside={<span className="font-mono text-[10px] text-muted-foreground">{f.full.format(from)} – {f.full.format(to)}</span>}>
      {h.demo && (
        <p className="mb-3 text-xs text-muted-foreground"><strong className="text-foreground">Beispieldaten:</strong> Dieser Verlauf stammt vom Demonstrationszähler und zeigt keine echten Messungen.</p>
      )}
      {stats.valid === 0 ? (
        <EmptyState icon={<Activity className="h-5 w-5" />} title="Noch kein Verlauf vorhanden">
          {h.recordingSince
            ? `Aufzeichnung läuft seit ${f.full.format(new Date(h.recordingSince).getTime())}. Sobald das erste 15-Minuten-Intervall vollständig ist, erscheint es hier.`
            : "EMU Connect speichert den Verlauf erst, während der Zähler abgefragt wird. Frühere Werte werden nicht nachträglich ergänzt."}
        </EmptyState>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <div data-testid="text-history-sum"><span className="tnum font-display text-2xl font-bold">{stats.withEnergy ? nf(2).format(stats.sum) : "–"}</span><span className="ml-1 text-xs text-muted-foreground">kWh erfasst · {stats.withEnergy} Intervalle</span></div>
            {stats.peak && <div data-testid="text-history-peak" className="text-xs text-muted-foreground">Höchstes 15-Min.-Mittel <span className="tnum font-mono text-foreground">{nf(2).format(stats.peak.kw as number)} kW</span> · {f.full.format(stats.peak.t)}</div>}
            <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" aria-hidden="true">
              <span className="flex items-center gap-1.5"><span className="h-3 w-2.5 rounded-sm" style={{ background: ENERGY }} />Verbrauch je 15 min (kWh)</span>
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: POWER }} />Leistung Ø (kW)</span>
            </div>
          </div>
          <figure role="img" aria-label={`Diagramm: Leistung und Verbrauch der letzten 48 Stunden. ${summaryText}`} data-testid="chart-history" className="h-60 min-w-0 w-full md:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} margin={{ top: 22, right: 4, bottom: 0, left: 4 }} barCategoryGap={0}>
                <CartesianGrid vertical={false} stroke="hsl(38 18% 88%)" />
                <XAxis dataKey="t" type="number" scale="time" domain={[from, to]} ticks={ticks} tickFormatter={(t: number) => f.tick.format(t)}
                  tick={{ fontSize: 10, fill: "hsl(205 14% 40%)", fontFamily: "JetBrains Mono" }} tickLine={false} axisLine={{ stroke: "hsl(38 18% 82%)" }} minTickGap={24} />
                <YAxis yAxisId="kwh" orientation="left" domain={[0, "auto"]} width={44} tickFormatter={(v: number) => nf(2).format(v)}
                  tick={{ fontSize: 10, fill: ENERGY, fontFamily: "JetBrains Mono" }} tickLine={false} axisLine={false}
                  label={{ value: "kWh", position: "insideTopLeft", offset: 0, dy: -14, fontSize: 10, fill: ENERGY }} />
                <YAxis yAxisId="kw" orientation="right" domain={[stats.hasNeg ? "auto" : 0, "auto"]} width={44} tickFormatter={(v: number) => nf(1).format(v)}
                  tick={{ fontSize: 10, fill: POWER, fontFamily: "JetBrains Mono" }} tickLine={false} axisLine={false}
                  label={{ value: "kW", position: "insideTopRight", offset: 0, dy: -14, fontSize: 10, fill: POWER }} />
                {stats.hasNeg && <ReferenceLine yAxisId="kw" y={0} stroke="hsl(205 14% 60%)" strokeDasharray="3 3" />}
                <Tooltip content={<HistTip fmt={f.full} />} cursor={{ fill: "hsl(187 30% 50% / .08)" }} />
                <Bar yAxisId="kwh" dataKey="kwh" name="Verbrauch" fill={ENERGY} fillOpacity={0.75} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                <Line yAxisId="kw" dataKey="kw" name="Leistung" type="linear" stroke={POWER} strokeWidth={1.75} dot={{ r: 1.5, strokeWidth: 0 }} connectNulls={false} isAnimationActive={false} activeDot={{ r: 3.5, fill: POWER, stroke: "hsl(40 40% 99%)" }} />
              </ComposedChart>
            </ResponsiveContainer>
          </figure>
          <p className="sr-only" data-testid="text-history-summary">{summaryText}</p>
        </>
      )}
      <p data-testid="text-history-footer" className="mt-3 border-t pt-3 text-[11px] leading-relaxed text-muted-foreground">
        Leistung als Mittel der gültigen Messungen je 15 Minuten; Balken zeigen den erfassten Intervallverbrauch (kein Zählerstand). Teilintervalle enthalten nur gemessene Anteile und können den Verbrauch unterschätzen. Vollständig fehlende Daten bleiben Lücken; Ausfälle werden nicht interpoliert. Lokal dauerhaft gespeichert. Zeitzone {tz}.
        {h.recordingSince ? ` Aufzeichnung seit ${f.full.format(new Date(h.recordingSince).getTime())}.` : " Aufzeichnung noch nicht gestartet."}
      </p>
    </Panel>
  );
}

function HistTip({ active, payload, fmt }: TooltipProps<number, string> & { fmt: Intl.DateTimeFormat }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload as Row;
  const end = r.t + 15 * 60e3;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-sm">
      <div className="mb-1 font-mono text-[10px] text-muted-foreground">{fmt.format(r.t)} – {new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: fmt.resolvedOptions().timeZone }).format(end)}</div>
      <div className="flex justify-between gap-4"><span style={{ color: POWER }}>Leistung Ø</span><span className="tnum font-mono">{r.kw === null ? "keine Daten" : `${nf(2).format(r.kw)} kW`}</span></div>
      <div className="flex justify-between gap-4"><span style={{ color: ENERGY }}>Verbrauch</span><span className="tnum font-mono">{r.kwh === null ? "keine Daten" : `${nf(3).format(r.kwh)} kWh`}</span></div>
      {r.partial && <div className="mt-1 text-[10px] font-medium text-[hsl(38_80%_28%)]">Teilintervall</div>}
    </div>
  );
}
