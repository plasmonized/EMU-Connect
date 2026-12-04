import type { MeterStatus } from "@workspace/api-client-react";

const nf = (d: number) =>
  new Intl.NumberFormat("de-DE", { maximumFractionDigits: d, minimumFractionDigits: 0 });

export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  return nf(digits).format(v);
}

export function fmtPower(w: number | null | undefined): string {
  if (w === null || w === undefined) return "–";
  if (Math.abs(w) >= 1000) return `${nf(2).format(w / 1000)} kW`;
  return `${nf(0).format(w)} W`;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "noch nie";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "–";
  return d.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "medium" });
}

export function fmtRelative(iso: string | null | undefined): string {
  if (!iso) return "noch nie";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 0 || Number.isNaN(diff)) return fmtDate(iso);
  if (diff < 60) return `vor ${Math.round(diff)} s`;
  if (diff < 3600) return `vor ${Math.round(diff / 60)} min`;
  if (diff < 86400) return `vor ${Math.round(diff / 3600)} h`;
  return fmtDate(iso);
}

export const statusMeta: Record<MeterStatus, { label: string; dot: string; chip: string }> = {
  online: { label: "Online", dot: "bg-[hsl(150_55%_38%)]", chip: "bg-[hsl(150_45%_92%)] text-[hsl(150_55%_24%)] border-[hsl(150_40%_80%)]" },
  offline: { label: "Nicht erreichbar", dot: "bg-destructive", chip: "bg-[hsl(356_70%_95%)] text-destructive border-[hsl(356_50%_85%)]" },
  pending: { label: "Verbinde …", dot: "bg-accent", chip: "bg-[hsl(22_90%_94%)] text-[hsl(22_80%_36%)] border-[hsl(22_70%_82%)]" },
  disabled: { label: "Pausiert", dot: "bg-muted-foreground", chip: "bg-muted text-muted-foreground border-border" },
  demo: { label: "Demo", dot: "bg-[hsl(44_90%_48%)]", chip: "bg-[hsl(44_90%_92%)] text-[hsl(38_80%_28%)] border-[hsl(44_70%_75%)]" },
};

export const categoryLabel = (c: string) =>
  ({
    voltage: "Spannung", current: "Strom", power: "Leistung", energy: "Energie",
    frequency: "Frequenz", power_factor: "Leistungsfaktor", info: "Gerät", device: "Gerät",
  } as Record<string, string>)[c.toLowerCase()] ?? c.charAt(0).toUpperCase() + c.slice(1);

export function errMsg(e: unknown): string {
  if (!e) return "Unbekannter Fehler";
  const anyE = e as { data?: { error?: string; message?: string }; message?: string };
  return anyE.data?.error ?? anyE.data?.message ?? anyE.message ?? "Unbekannter Fehler";
}
