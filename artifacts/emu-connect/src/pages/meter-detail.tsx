import { useMemo, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { ArrowLeft, Pause, Pencil, Play, RefreshCw, Search, Trash2 } from "lucide-react";
import { useGetMeter, getGetMeterQueryKey, usePollMeter, useUpdateMeter } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, Panel, StatusChip } from "@/components/bits";
import { DeleteMeterDialog, MeterFormDialog, useInvalidateMeters } from "@/components/meter-dialogs";
import { useToast } from "@/hooks/use-toast";
import { categoryLabel, errMsg, fmtDate, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ConsumptionCounter } from "@/components/consumption-counter";
import { EnergyPeriodsPanel } from "@/components/energy-periods";
import { MeterHistoryPanel } from "@/components/meter-history";

export default function MeterDetail() {
  const { id = "" } = useParams<{ id: string }>();
  const [, nav] = useLocation();
  const meter = useGetMeter(id, { query: { queryKey: getGetMeterQueryKey(id), refetchInterval: 5000, enabled: !!id } });
  const poll = usePollMeter();
  const update = useUpdateMeter();
  const invalidate = useInvalidateMeters();
  const { toast } = useToast();
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const [hideNull, setHideNull] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);

  const m = meter.data;
  const cats = useMemo(() => Array.from(new Set((m?.readings ?? []).map((r) => r.category))), [m?.readings]);
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const rs = (m?.readings ?? []).filter((r) => (cat === "all" || r.category === cat) && (!hideNull || r.value !== null)
      && (!s || r.name.toLowerCase().includes(s) || r.key.toLowerCase().includes(s) || String(r.address).includes(s)));
    const g = new Map<string, typeof rs>();
    rs.forEach((r) => g.set(r.category, [...(g.get(r.category) ?? []), r]));
    return Array.from(g.entries());
  }, [m?.readings, cat, q, hideNull]);

  if (meter.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40 rounded-xl" /><Skeleton className="h-72 rounded-xl" /></div>;
  if (meter.isError || !m) return <ErrorState title="Zähler nicht gefunden" detail={errMsg(meter.error)} onRetry={() => meter.refetch()} />;

  const doPoll = () => poll.mutate({ id: m.id }, {
    onSuccess: (r) => { invalidate(m.id); toast({ title: r.status === "online" ? r.error ? "Gültige Teilmessung empfangen" : "Neu verbunden und abgefragt" : "Keine Antwort vom Zähler", description: r.error ?? undefined }); },
    onError: (e) => toast({ variant: "destructive", title: "Abfrage fehlgeschlagen", description: errMsg(e) }),
  });
  const toggle = () => update.mutate({ id: m.id, data: { name: m.name, host: m.host, port: m.port, unitId: m.unitId, interval: m.interval, enabled: !m.enabled, mqttEnabled: m.mqttEnabled, location: m.location } }, {
    onSuccess: () => { invalidate(m.id); toast({ title: m.enabled ? "Abfrage pausiert" : "Abfrage fortgesetzt" }); },
    onError: (e) => toast({ variant: "destructive", title: "Änderung fehlgeschlagen", description: errMsg(e) }),
  });
  const supported = m.readings.filter((r) => r.value !== null).length;

  return (
    <>
      <Link href="/" data-testid="link-back" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Übersicht
      </Link>
      <header className="rise mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2"><StatusChip status={m.status} />{m.location && <span className="text-xs text-muted-foreground">{m.location}</span>}</div>
          <h1 data-testid="text-meter-name" className="font-display text-3xl font-bold md:text-4xl">{m.name}</h1>
          <div className="mt-1 font-mono text-xs text-muted-foreground">{m.host || "kein Host"}:{m.port} · Unit {m.unitId} · FC03</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!m.demo && <>
            <Button data-testid="button-poll" variant="outline" onClick={doPoll} disabled={poll.isPending || !m.enabled}><RefreshCw className={cn("mr-1.5 h-4 w-4", poll.isPending && "animate-spin")} />Neu verbinden</Button>
            <Button data-testid="button-toggle" variant="outline" onClick={toggle} disabled={update.isPending}>
              {m.enabled ? <><Pause className="mr-1.5 h-4 w-4" />Pausieren</> : <><Play className="mr-1.5 h-4 w-4" />Fortsetzen</>}</Button>
          </>}
          <Button data-testid="button-edit" variant="outline" onClick={() => setEditOpen(true)}><Pencil className="mr-1.5 h-4 w-4" />Bearbeiten</Button>
          <Button data-testid="button-delete" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDelOpen(true)}><Trash2 className="h-4 w-4" /></Button>
        </div>
      </header>

      {m.demo && (
        <div className="demo-stripes rise mb-6 rounded-xl border border-[hsl(44_70%_75%)] p-4 text-sm">
          <strong>Demonstrationszähler.</strong> Alle Werte sind Beispieldaten. Es besteht keine Verbindung zu einem Gerät, und nichts wird an MQTT oder Home Assistant gesendet.
        </div>
      )}
      {m.error && !m.demo && (
        <div className={cn("rise mb-6 rounded-xl border p-4", m.status === "online" ? "border-[hsl(44_70%_75%)] bg-[hsl(44_90%_95%)]" : "border-[hsl(356_50%_85%)] bg-[hsl(356_70%_97%)]")}>
          <div className="text-sm font-medium">{m.status === "online" ? "Abfrage unvollständig" : "Letzter Verbindungsfehler"}</div>
          <div className="mt-1 break-words font-mono text-xs">{m.error}</div>
          <p className="mt-2 text-xs text-muted-foreground">Netzwerk, TCP-Modul und dessen Client-Limit prüfen. Parallele Modbus-Clients können das Modul zusätzlich auslasten. Gültige Teilmessungen bleiben erhalten; fehlende Werte werden nicht durch Null ersetzt.</p>
        </div>
      )}

      {!m.demo && <EnergyPeriodsPanel meter={m} />}
      <MeterHistoryPanel meterId={m.id} />
      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <Panel title={<>Messwerte <span className="ml-1 font-mono text-xs font-normal text-muted-foreground">{supported}/{m.readings.length} mit gültigen Daten</span></>}>
          <div className="mb-5 flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              {["all", ...cats].map((c) => (
                <button key={c} data-testid={`filter-${c}`} onClick={() => setCat(c)}
                  className={cn("rounded-full border px-3 py-1 text-xs transition-all active:scale-95", cat === c ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary/50")}>
                  {c === "all" ? "Alle" : categoryLabel(c)}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input data-testid="input-reading-search" type="search" placeholder="Messwert, Schlüssel oder Adresse" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input data-testid="checkbox-hide-null" type="checkbox" checked={hideNull} onChange={(e) => setHideNull(e.target.checked)} className="accent-[hsl(187_72%_28%)]" />
                Werte ohne gültige Daten ausblenden
              </label>
            </div>
          </div>
          {!m.readings.length ? (
            <EmptyState icon={<RefreshCw className="h-5 w-5" />} title="Noch keine Messwerte">
              {m.enabled ? "Sobald der Zähler antwortet, erscheinen hier alle gelesenen Register." : "Die Abfrage ist pausiert."}
            </EmptyState>
          ) : !groups.length ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Keine Messwerte für diesen Filter.</p>
          ) : (
            <div className="space-y-6">
              {groups.map(([c, rs]) => (
                <div key={c}>
                  <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.16em] text-accent">{categoryLabel(c)}</div>
                  <div className="divide-y rounded-lg border">
                    {rs.map((r) => (
                      <div key={r.key} data-testid={`row-reading-${r.key}`} className="flex items-center gap-3 px-3 py-2 transition-colors hover:bg-muted/50">
                        <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{r.address}</span>
                        <span className="min-w-0 flex-1 truncate text-sm">{r.name}</span>
                        {r.value === null
                          ? <span className="text-xs italic text-muted-foreground">keine gültigen Daten</span>
                          : <span className="tnum font-mono text-sm">{typeof r.value === "number" ? fmtNum(r.value, 3) : r.value}<span className="ml-1 text-muted-foreground">{r.unit}</span></span>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <div className="space-y-6">
          <ConsumptionCounter meter={m} />
          <Panel title="Verbindung" aside={<button onClick={() => setEditOpen(true)} className="text-xs text-primary hover:underline">ändern</button>}>
            <dl className="space-y-2.5 text-sm">
              {[
                ["Host", m.host || "–"], ["Port", String(m.port)], ["Unit-ID", String(m.unitId)],
                ["Intervall", `${m.interval} s`], ["Abfrage", m.enabled ? "aktiv" : "pausiert"],
                ["MQTT", m.demo ? "nie (Demo)" : m.mqttEnabled ? "veröffentlichen" : "aus"],
                ["Zuletzt gesehen", m.demo ? "–" : fmtDate(m.lastSeen)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-mono text-xs leading-5">{v}</dd></div>
              ))}
            </dl>
          </Panel>
          <div className="rounded-xl border border-dashed p-4 text-xs leading-relaxed text-muted-foreground">
            Gelesen per Funktionscode 03 (Holding Register). Adressen laut Handbuch, intern minus 1. Werte als vorzeichenbehaftete Ganzzahlen (Big Endian) mit Skalierung. <Link href="/registers" className="text-primary hover:underline">Registerliste</Link>
          </div>
        </div>
      </div>

      <MeterFormDialog open={editOpen} onOpenChange={setEditOpen} meter={m} />
      <DeleteMeterDialog meter={delOpen ? m : null} onOpenChange={setDelOpen} onDeleted={() => nav("/")} />
    </>
  );
}
