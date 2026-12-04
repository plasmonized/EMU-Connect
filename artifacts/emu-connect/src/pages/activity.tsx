import { useMemo, useState } from "react";
import { ScrollText } from "lucide-react";
import { useGetActivity, getGetActivityQueryKey, type ActivityLevel } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, PageHeader } from "@/components/bits";
import { errMsg, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const lv: Record<ActivityLevel, { label: string; dot: string }> = {
  info: { label: "Info", dot: "bg-primary" },
  success: { label: "Erfolg", dot: "bg-[hsl(150_55%_38%)]" },
  error: { label: "Fehler", dot: "bg-destructive" },
};

export default function ActivityPage() {
  const act = useGetActivity({ query: { queryKey: getGetActivityQueryKey(), refetchInterval: 5000 } });
  const [level, setLevel] = useState<"all" | ActivityLevel>("all");
  const list = useMemo(() => (act.data ?? []).filter((a) => level === "all" || a.level === level), [act.data, level]);

  return (
    <>
      <PageHeader kicker="Protokoll" title="Verbindungsprotokoll">Abfragen, Verbindungsfehler und MQTT-Ereignisse des lokalen Dienstes. Aktualisiert sich alle 5 Sekunden.</PageHeader>
      <div className="mb-4 flex gap-1.5">
        {(["all", "info", "success", "error"] as const).map((l) => (
          <button key={l} data-testid={`filter-level-${l}`} onClick={() => setLevel(l)}
            className={cn("rounded-full border px-3 py-1 text-xs transition-all active:scale-95", level === l ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/50")}>
            {l === "all" ? "Alle" : lv[l].label}
          </button>
        ))}
      </div>
      {act.isLoading ? <div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}</div>
        : act.isError ? <ErrorState detail={errMsg(act.error)} onRetry={() => act.refetch()} />
        : !list.length ? <EmptyState icon={<ScrollText className="h-5 w-5" />} title="Keine Einträge">Sobald Zähler abgefragt oder MQTT-Aktionen ausgeführt werden, erscheinen sie hier.</EmptyState> : (
        <ol className="relative space-y-1 border-l pl-6">
          {list.map((a, i) => (
            <li key={a.id} data-testid={`row-activity-${a.id}`} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }} className="rise relative rounded-lg px-3 py-2.5 transition-colors hover:bg-card">
              <span className={cn("absolute -left-[29px] top-4 h-2 w-2 rounded-full ring-4 ring-background", lv[a.level].dot)} />
              <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
                <time className="shrink-0 font-mono text-xs text-muted-foreground sm:w-40">{fmtDate(a.time)}</time>
                <span className={cn("text-sm", a.level === "error" && "text-destructive")}>{a.message}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
