import type { ReactNode } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";
import type { MeterStatus } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { statusMeta } from "@/lib/format";
import { cn } from "@/lib/utils";

export function StatusChip({ status, className }: { status: MeterStatus; className?: string }) {
  const m = statusMeta[status];
  return (
    <span data-testid={`status-${status}`} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider", m.chip, className)}>
      <span className="relative flex h-1.5 w-1.5">
        {(status === "online" || status === "pending") && <span className={cn("pulse-ring absolute inset-0 rounded-full", m.dot)} />}
        <span className={cn("relative h-1.5 w-1.5 rounded-full", m.dot)} />
      </span>
      {m.label}
    </span>
  );
}

export function PageHeader({ kicker, title, children, actions }: { kicker: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="rise mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="max-w-2xl">
        <div className="mb-2 font-mono text-[11px] uppercase tracking-[0.18em] text-accent">{kicker}</div>
        <h1 className="font-display text-3xl font-bold md:text-4xl">{title}</h1>
        {children && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function ErrorState({ title = "Daten konnten nicht geladen werden", detail, onRetry }: { title?: string; detail?: string; onRetry?: () => void }) {
  return (
    <div data-testid="state-error" className="rise rounded-xl border border-[hsl(356_50%_85%)] bg-[hsl(356_70%_97%)] p-6">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
        <div className="flex-1">
          <div className="font-medium">{title}</div>
          {detail && <div className="mt-1 font-mono text-xs text-muted-foreground">{detail}</div>}
          <p className="mt-1 text-sm text-muted-foreground">Läuft der lokale EMU-Connect-Dienst? Die Oberfläche benötigt das Backend im selben Netzwerk.</p>
        </div>
        {onRetry && (
          <Button data-testid="button-retry" size="sm" variant="outline" onClick={onRetry}>
            <RotateCw className="mr-1.5 h-3.5 w-3.5" /> Erneut
          </Button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div data-testid="state-empty" className="rise flex flex-col items-center rounded-xl border border-dashed bg-card/60 px-6 py-14 text-center">
      <div className="mb-4 grid h-12 w-12 place-items-center rounded-full border bg-background text-primary">{icon}</div>
      <div className="font-display text-lg font-bold">{title}</div>
      {children && <p className="mt-1 max-w-md text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Panel({ title, aside, children, className }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rise min-w-0 rounded-xl border bg-card", className)}>
      {title && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <h2 className="min-w-0 text-sm font-semibold">{title}</h2>
          {aside}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}
