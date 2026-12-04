import { useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { useListRegisters, getListRegistersQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, PageHeader } from "@/components/bits";
import { categoryLabel, errMsg, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";

export default function Registers() {
  const regs = useListRegisters({ query: { queryKey: getListRegistersQueryKey() } });
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const cats = useMemo(() => Array.from(new Set((regs.data ?? []).map((r) => r.category))), [regs.data]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (regs.data ?? []).filter((r) => (cat === "all" || r.category === cat) && (!s || r.name.toLowerCase().includes(s) || r.key.toLowerCase().includes(s) || String(r.address).includes(s)));
  }, [regs.data, q, cat]);

  return (
    <>
      <PageHeader kicker="Referenz" title="Unterstützte Register">
        Aus dem Handbuch des EMU Professional. Gelesen mit Funktionscode 03, Adresse im Telegramm = Handbuchadresse minus 1, vorzeichenbehaftete Ganzzahlen in Big-Endian-Reihenfolge.
      </PageHeader>
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {["all", ...cats].map((c) => (
            <button key={c} data-testid={`filter-reg-${c}`} onClick={() => setCat(c)}
              className={cn("rounded-full border px-3 py-1 text-xs transition-all active:scale-95", cat === c ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/50")}>
              {c === "all" ? "Alle" : categoryLabel(c)}
            </button>
          ))}
        </div>
        <div className="relative md:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input data-testid="input-register-search" type="search" placeholder="Suchen" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
      </div>
      {regs.isLoading ? <Skeleton className="h-96 rounded-xl" /> : regs.isError ? <ErrorState detail={errMsg(regs.error)} onRetry={() => regs.refetch()} />
        : !list.length ? <EmptyState icon={<BookOpen className="h-5 w-5" />} title="Keine Register gefunden">Filter oder Suchbegriff anpassen.</EmptyState> : (
        <div className="rise overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <th className="px-4 py-3">Adresse</th><th className="px-4 py-3">Telegramm</th><th className="px-4 py-3">Bezeichnung</th><th className="px-4 py-3">Kategorie</th>
              <th className="px-4 py-3 text-right">Wörter</th><th className="px-4 py-3 text-right">Skalierung</th><th className="px-4 py-3">Einheit</th></tr></thead>
            <tbody className="divide-y">
              {list.map((r) => (
                <tr key={r.key} data-testid={`row-register-${r.key}`} className="transition-colors hover:bg-muted/50">
                  <td className="px-4 py-2.5 font-mono">{r.address}</td>
                  <td className="px-4 py-2.5 font-mono text-muted-foreground">{r.address - 1}</td>
                  <td className="px-4 py-2.5">{r.name}<div className="font-mono text-[10px] text-muted-foreground">{r.key}</div></td>
                  <td className="px-4 py-2.5 text-xs">{categoryLabel(r.category)}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{r.words}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{fmtNum(r.scale, 4)}</td>
                  <td className="px-4 py-2.5 font-mono">{r.unit || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
