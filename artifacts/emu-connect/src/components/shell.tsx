import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Activity, BookOpen, Gauge, LifeBuoy, Menu, Radio, X } from "lucide-react";
import { useGetOverview, getGetOverviewQueryKey } from "@workspace/api-client-react";
import { cn } from "@/lib/utils";

const nav = [
  { href: "/", label: "Übersicht", icon: Gauge },
  { href: "/mqtt", label: "MQTT & Home Assistant", icon: Radio },
  { href: "/registers", label: "Register", icon: BookOpen },
  { href: "/activity", label: "Protokoll", icon: Activity },
  { href: "/help", label: "Lokale Einrichtung", icon: LifeBuoy },
];

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden>
        <rect x="1" y="1" width="30" height="30" rx="8" fill="hsl(22 88% 56%)" />
        <path d="M8 11h16M8 16h16M8 21h16" stroke="hsl(205 48% 11%)" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="12" cy="11" r="2.4" fill="hsl(40 40% 98%)" />
        <circle cx="20" cy="16" r="2.4" fill="hsl(40 40% 98%)" />
        <circle cx="15" cy="21" r="2.4" fill="hsl(40 40% 98%)" />
      </svg>
      <div className="leading-tight">
        <div className="font-display text-base font-bold text-sidebar-accent-foreground">EMU Connect <span className="font-mono text-[10px] font-normal text-sidebar-foreground/60">v0.01</span></div>
        <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-sidebar-foreground/60">Modbus TCP → MQTT</div>
      </div>
    </div>
  );
}

function NavLinks({ onNav }: { onNav?: () => void }) {
  const [loc] = useLocation();
  return (
    <nav className="flex flex-col gap-0.5">
      {nav.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? loc === "/" || loc.startsWith("/meters") : loc.startsWith(href);
        return (
          <Link key={href} href={href} onClick={onNav} data-testid={`link-nav-${href.replace("/", "") || "home"}`}
            className={cn("group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
              active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground")}>
            <span className={cn("absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-sidebar-primary transition-transform", active ? "scale-y-100" : "scale-y-0")} />
            <Icon className={cn("h-4 w-4 transition-transform group-hover:translate-x-0.5", active && "text-sidebar-primary")} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function BridgeStatus() {
  const { data } = useGetOverview({ query: { queryKey: getGetOverviewQueryKey(), refetchInterval: 5000 } });
  return (
    <div className="rounded-lg border border-sidebar-border p-3 font-mono text-[11px] text-sidebar-foreground/80">
      <div className="flex justify-between"><span>Zähler online</span><span className="text-sidebar-accent-foreground">{data ? `${data.onlineMeters}/${data.totalMeters - data.demoMeters}` : "–"}</span></div>
      <div className="mt-1 flex justify-between"><span>MQTT-Broker</span>
        <span className={data?.mqttConnected ? "text-[hsl(150_55%_60%)]" : "text-sidebar-foreground/50"}>{data ? (data.mqttConnected ? "verbunden" : "getrennt") : "–"}</span></div>
      <div className="relative mt-3 h-px overflow-hidden bg-sidebar-border">
        {data?.mqttConnected && <span className="flow absolute inset-y-0 w-1/3 bg-sidebar-primary" />}
      </div>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-[100dvh] md:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col gap-6 bg-sidebar p-5 md:flex">
        <Logo />
        <NavLinks />
        <div className="mt-auto space-y-3">
          <BridgeStatus />
          <p className="text-[10px] leading-snug text-sidebar-foreground/45">Unabhängiges Projekt. Nicht offiziell mit EMU Elektronik AG oder Home Assistant verbunden.</p>
        </div>
      </aside>
      <div className="sticky top-0 z-30 flex items-center justify-between bg-sidebar px-4 py-3 md:hidden">
        <Logo />
        <button data-testid="button-menu" onClick={() => setOpen(!open)} className="rounded-md p-2 text-sidebar-foreground" aria-label="Menü">
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {open && (
        <div className="fixed inset-x-0 top-[56px] z-20 space-y-4 bg-sidebar p-4 shadow-xl md:hidden">
          <NavLinks onNav={() => setOpen(false)} />
          <BridgeStatus />
        </div>
      )}
      <main className="mx-auto max-w-6xl px-4 py-8 md:px-10 md:py-12">{children}</main>
    </div>
  );
}
