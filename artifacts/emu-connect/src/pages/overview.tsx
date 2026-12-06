import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Cable, Info, MoreHorizontal, Pause, Pencil, Play, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import {
  useListMeters, getListMetersQueryKey, useGetOverview, getGetOverviewQueryKey,
  usePollMeter, useUpdateMeter, type Meter,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState, ErrorState, PageHeader, StatusChip } from "@/components/bits";
import { DeleteMeterDialog, MeterFormDialog, useInvalidateMeters } from "@/components/meter-dialogs";
import { useToast } from "@/hooks/use-toast";
import { errMsg, fmtNum, fmtPower, fmtRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

function Stat({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className="px-5 py-4">
      <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{label}</div>
      <div className={cn("tnum mt-1 font-display text-2xl font-bold", accent && "text-accent")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function headline(m: Meter) {
  const nums = m.readings.filter((r) => typeof r.value === "number");
  const power = nums.find((r) => r.key === "power");
  const energy = nums.find((r) => r.key === "energy_import");
  return { power, energy, supported: m.readings.filter((r) => r.value !== null).length };
}

function MeterRow({ m, onEdit, onDelete, i }: { m: Meter; onEdit: () => void; onDelete: () => void; i: number }) {
  const poll = usePollMeter();
  const update = useUpdateMeter();
  const invalidate = useInvalidateMeters();
  const { toast } = useToast();
  const h = headline(m);

  const doPoll = () => poll.mutate({ id: m.id }, {
    onSuccess: (r) => { invalidate(m.id); toast({ title: r.status === "online" ? "Zähler abgefragt" : "Abfrage ohne Antwort", description: r.error ?? r.name }); },
    onError: (e) => toast({ variant: "destructive", title: "Abfrage fehlgeschlagen", description: errMsg(e) }),
  });
  const toggle = () => update.mutate({ id: m.id, data: { name: m.name, host: m.host, port: m.port, unitId: m.unitId, interval: m.interval, enabled: !m.enabled, mqttEnabled: m.mqttEnabled, location: m.location } }, {
    onSuccess: () => { invalidate(m.id); toast({ title: m.enabled ? "Abfrage pausiert" : "Abfrage fortgesetzt", description: m.name }); },
    onError: (e) => toast({ variant: "destructive", title: "Änderung fehlgeschlagen", description: errMsg(e) }),
  });

  return (
    <div data-testid={`card-meter-${m.id}`} style={{ animationDelay: `${i * 50}ms` }}
      className={cn("rise group relative flex flex-col gap-4 rounded-xl border bg-card p-4 transition-all hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-12px_hsl(205_45%_12%/0.25)] md:flex-row md:items-center", m.demo && "demo-stripes")}>
      <Link href={`/meters/${m.id}`} data-testid={`link-meter-${m.id}`} className="absolute inset-0 rounded-xl" aria-label={`${m.name} öffnen`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">{m.name}</span>
          <StatusChip status={m.status} />
          {m.demo && <span className="text-[11px] text-[hsl(38_80%_28%)]">Beispieldaten, keine echte Verbindung</span>}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 font-mono text-xs text-muted-foreground">
          <span>{m.host || "kein Host"}:{m.port}</span><span>Unit {m.unitId}</span><span>alle {m.interval} s</span>
          {m.location && <span className="font-sans">{m.location}</span>}
        </div>
        {m.error && !m.demo && <div title={m.error} className={cn("mt-1.5 break-words font-mono text-xs", m.status === "online" ? "text-[hsl(38_80%_28%)]" : "text-destructive")}>{m.error}</div>}
      </div>
      <div className="grid grid-cols-3 gap-6 text-right md:w-[340px]">
        <div><div className="text-[10px] uppercase tracking-wider text-muted-foreground">{h.power?.name ?? "Leistung"}</div>
          <div className="tnum font-mono text-sm">{h.power ? `${fmtNum(h.power.value as number)} ${h.power.unit}` : "–"}</div></div>
        <div><div className="text-[10px] uppercase tracking-wider text-muted-foreground">{h.energy?.name ?? "Energie"}</div>
          <div className="tnum font-mono text-sm">{h.energy ? `${fmtNum(h.energy.value as number)} ${h.energy.unit}` : "–"}</div></div>
        <div><div className="text-[10px] uppercase tracking-wider text-muted-foreground">Zuletzt</div>
          <div className="font-mono text-sm">{m.demo ? "Demo" : fmtRelative(m.lastSeen)}</div></div>
      </div>
      <div className="relative z-10 flex items-center gap-1">
        {!m.demo && (
          <Button data-testid={`button-poll-${m.id}`} size="icon" variant="ghost" onClick={doPoll} disabled={poll.isPending || !m.enabled} title="Jetzt abfragen / neu verbinden">
            <RefreshCw className={cn("h-4 w-4", poll.isPending && "animate-spin")} />
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button data-testid={`button-menu-${m.id}`} size="icon" variant="ghost"><MoreHorizontal className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit}><Pencil className="mr-2 h-3.5 w-3.5" />Bearbeiten</DropdownMenuItem>
            {!m.demo && <DropdownMenuItem onClick={toggle} disabled={update.isPending}>
              {m.enabled ? <><Pause className="mr-2 h-3.5 w-3.5" />Pausieren</> : <><Play className="mr-2 h-3.5 w-3.5" />Fortsetzen</>}
            </DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onDelete} className="text-destructive"><Trash2 className="mr-2 h-3.5 w-3.5" />Entfernen</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

export default function Overview() {
  const meters = useListMeters({ query: { queryKey: getListMetersQueryKey(), refetchInterval: 5000 } });
  const ov = useGetOverview({ query: { queryKey: getGetOverviewQueryKey(), refetchInterval: 5000 } });
  const [q, setQ] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Meter | undefined>();
  const [deleting, setDeleting] = useState<Meter | null>(null);

  const { real, demo } = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = (meters.data ?? []).filter((m) => !s || [m.name, m.host, m.location].some((v) => v.toLowerCase().includes(s)));
    return { real: list.filter((m) => !m.demo), demo: list.filter((m) => m.demo) };
  }, [meters.data, q]);

  const o = ov.data;
  const realCount = o ? o.totalMeters - o.demoMeters : 0;
  const openNew = () => { setEditing(undefined); setFormOpen(true); };

  return (
    <>
      <PageHeader kicker="Übersicht · nur lesend" title="Ihre Zähler im Blick"
        actions={<Button data-testid="button-add-meter" onClick={openNew}><Plus className="mr-1.5 h-4 w-4" />Zähler hinzufügen</Button>}>
        EMU Professional 3-Phasen-Zähler per Modbus TCP ausschließlich lesen und als Sensoren an Home Assistant übergeben.
      </PageHeader>

      {o?.localNotice && (
        <div data-testid="text-local-notice" className="rise mb-6 flex gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div><span>{o.localNotice}</span> <Link href="/help" className="font-medium text-primary underline-offset-2 hover:underline">Zur lokalen Einrichtung</Link></div>
        </div>
      )}

      {ov.isError ? <ErrorState detail={errMsg(ov.error)} onRetry={() => ov.refetch()} /> : (
        <div className="rise mb-10 grid grid-cols-2 divide-x divide-y overflow-hidden rounded-xl border bg-card md:grid-cols-4 md:divide-y-0">
          {ov.isLoading || !o ? Array.from({ length: 4 }).map((_, i) => <div key={i} className="px-5 py-4"><Skeleton className="h-3 w-20" /><Skeleton className="mt-2 h-7 w-24" /></div>) : <>
            <Stat label="Gesamtleistung" value={fmtPower(o.totalPower)} sub={o.onlineMeters ? "nur echte Zähler online" : "kein echter Zähler online"} accent={o.totalPower !== null} />
            <Stat label="Energie gesamt" value={o.totalEnergy === null ? "–" : `${fmtNum(o.totalEnergy, 1)} kWh`} sub="Summe der Online-Zähler" />
            <Stat label="Zähler" value={`${o.onlineMeters} / ${realCount}`} sub={o.demoMeters ? `online · zzgl. ${o.demoMeters} Demo` : "online"} />
            <Stat label="MQTT" value={o.mqttConnected ? "Verbunden" : "Getrennt"} sub={`${fmtNum(o.entities, 0)} Entitäten zur Discovery`} />
          </>}
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="font-display text-xl font-bold">Zähler</h2>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input data-testid="input-search" type="search" placeholder="Name, Host oder Standort" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
      </div>

      {meters.isLoading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : meters.isError ? (
        <ErrorState detail={errMsg(meters.error)} onRetry={() => meters.refetch()} />
      ) : (
        <div className="space-y-8">
          {real.length ? (
            <div className="space-y-3">{real.map((m, i) => <MeterRow key={m.id} i={i} m={m} onEdit={() => { setEditing(m); setFormOpen(true); }} onDelete={() => setDeleting(m)} />)}</div>
          ) : q ? (
            <EmptyState icon={<Search className="h-5 w-5" />} title="Keine Treffer">Kein eigener Zähler passt zu „{q}“.</EmptyState>
          ) : (
            <EmptyState icon={<Cable className="h-5 w-5" />} title="Noch kein eigener Zähler"
              action={<Button onClick={openNew} data-testid="button-add-first"><Plus className="mr-1.5 h-4 w-4" />Ersten Zähler verbinden</Button>}>
              Tragen Sie IP-Adresse, Port (meist 502) und Unit-ID Ihres EMU Professional ein. Die Abfrage funktioniert nur, wenn EMU Connect im selben lokalen Netzwerk läuft.
            </EmptyState>
          )}
          {demo.length > 0 && (
            <div>
              <div className="mb-3 flex items-baseline gap-3">
                <h3 className="text-sm font-semibold">Demonstrationszähler</h3>
                <span className="text-xs text-muted-foreground">Simulierte Werte zur Ansicht. Nicht verbunden, fließen nicht in Summen ein und werden nicht an MQTT veröffentlicht.</span>
              </div>
              <div className="space-y-3">{demo.map((m, i) => <MeterRow key={m.id} i={i} m={m} onEdit={() => { setEditing(m); setFormOpen(true); }} onDelete={() => setDeleting(m)} />)}</div>
            </div>
          )}
        </div>
      )}

      <MeterFormDialog open={formOpen} onOpenChange={setFormOpen} meter={editing} />
      <DeleteMeterDialog meter={deleting} onOpenChange={(o) => !o && setDeleting(null)} />
    </>
  );
}
