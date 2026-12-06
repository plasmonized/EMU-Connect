import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Send, ShieldCheck } from "lucide-react";
import {
  useGetMqtt, getGetMqttQueryKey, useUpdateMqtt, usePublishDiscovery,
  getGetOverviewQueryKey, getGetActivityQueryKey, type MqttStatus,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState, PageHeader, Panel } from "@/components/bits";
import { useToast } from "@/hooks/use-toast";
import { errMsg, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";

const slug = /^[a-zA-Z0-9_-]+$/;

export default function Mqtt() {
  const mq = useGetMqtt({ query: { queryKey: getGetMqttQueryKey(), refetchInterval: 5000 } });
  const update = useUpdateMqtt({ mutation: { gcTime: 0 } });
  const publish = usePublishDiscovery();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [f, setF] = useState({ host: "", port: "1883", username: "", tls: false, enabled: true, discoveryPrefix: "homeassistant", topicPrefix: "emu_connect" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [password, setPassword] = useState("");
  const [clearPassword, setClearPassword] = useState(false);
  const inited = useRef(false);

  useEffect(() => {
    const d = mq.data;
    if (d && !inited.current) {
      inited.current = true;
      setF({ host: d.host, port: String(d.port), username: d.username, tls: d.tls, enabled: d.enabled, discoveryPrefix: d.discoveryPrefix || "homeassistant", topicPrefix: d.topicPrefix || "emu_connect" });
    }
  }, [mq.data]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: getGetOverviewQueryKey() });
    qc.invalidateQueries({ queryKey: getGetActivityQueryKey() });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    const port = Number(f.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) er.port = "1 – 65535";
    if (!slug.test(f.discoveryPrefix)) er.discoveryPrefix = "Nur Buchstaben, Ziffern, _ und -";
    if (!slug.test(f.topicPrefix)) er.topicPrefix = "Nur Buchstaben, Ziffern, _ und -";
    setErrors(er);
    if (Object.keys(er).length) return;
    update.mutate({ data: {
      ...f, host: f.host.trim(), username: f.username.trim(), port,
      ...(clearPassword ? { clearPassword: true } : password ? { password } : {}),
    } }, {
      onSuccess: (d: MqttStatus) => {
        // Do not retain the submitted credential in the mutation result/cache.
        setPassword(""); setClearPassword(false); update.reset();
        qc.setQueryData(getGetMqttQueryKey(), d); refresh();
        toast({ title: "MQTT-Einstellungen gespeichert" });
      },
      onError: (err) => {
        update.reset();
        toast({ variant: "destructive", title: "Speichern fehlgeschlagen", description: errMsg(err) });
      },
    });
  };

  const doPublish = () => publish.mutate(undefined, {
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: getGetMqttQueryKey() }); refresh(); toast({ title: `${fmtNum(r.count, 0)} Discovery-Nachrichten gesendet`, description: r.message }); },
    onError: (err) => toast({ variant: "destructive", title: "Veröffentlichung fehlgeschlagen", description: errMsg(err) }),
  });

  const d = mq.data;
  const text = (k: "host" | "port" | "username" | "discoveryPrefix" | "topicPrefix", label: string, ph?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`m-${k}`} className="text-xs">{label}</Label>
      <Input id={`m-${k}`} data-testid={`input-mqtt-${k}`} value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={cn("font-mono", errors[k] && "border-destructive")} />
      {errors[k] && <p className="text-xs text-destructive">{errors[k]}</p>}
    </div>
  );

  return (
    <>
      <PageHeader kicker="Brücke" title="MQTT & Home Assistant">
        EMU Connect veröffentlicht Messwerte echter Zähler auf Ihrem MQTT-Broker. Home Assistant legt die Sensoren per MQTT Discovery automatisch an.
      </PageHeader>

      {mq.isLoading ? <div className="grid gap-6 lg:grid-cols-[1fr_320px]"><Skeleton className="h-96 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>
        : mq.isError || !d ? <ErrorState detail={errMsg(mq.error)} onRetry={() => mq.refetch()} /> : (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <Panel title="Broker-Verbindung">
            <form onSubmit={submit} className="space-y-5">
              <label className="flex items-center justify-between gap-4 rounded-lg border p-3">
                <span><span className="block text-sm font-medium">MQTT aktiv</span><span className="text-xs text-muted-foreground">Aus = keine Verbindung zum Broker</span></span>
                <Switch data-testid="switch-mqtt-enabled" checked={f.enabled} onCheckedChange={(v) => setF({ ...f, enabled: v })} />
              </label>
              <div className="grid grid-cols-3 gap-4">
                <div className="col-span-3 sm:col-span-2">{text("host", "Broker (private IPv4)", "192.168.1.10")}</div>
                {text("port", "Port")}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {text("username", "Benutzername", "optional")}
                <div className="space-y-1.5">
                  <Label htmlFor="m-password" className="text-xs">Passwort</Label>
                  <Input id="m-password" data-testid="input-mqtt-password" type="password"
                    autoComplete="new-password" maxLength={1024} value={password}
                    disabled={clearPassword || update.isPending}
                    placeholder={d.passwordConfigured ? "Leer lassen = unverändert" : "Broker-Passwort"}
                    onChange={(e) => setPassword(e.target.value)} />
                  <div data-testid="text-password-status" className="flex items-center gap-2 text-xs text-muted-foreground">
                    <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
                    {d.passwordConfigured ? "lokal hinterlegt" : "nicht hinterlegt"}
                  </div>
                  {d.passwordConfigured && <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" data-testid="checkbox-mqtt-clear-password"
                      checked={clearPassword} disabled={update.isPending}
                      onChange={(e) => { setClearPassword(e.target.checked); setPassword(""); }} />
                    Hinterlegtes Passwort entfernen
                  </label>}
                  <p className="text-[11px] text-muted-foreground">Leer lassen behält das Passwort. Ein neues Passwort wird nur gespeichert, nie zurückgegeben oder angezeigt.</p>
                </div>
              </div>
              <label className="flex items-center justify-between gap-4 rounded-lg border p-3">
                <span><span className="block text-sm font-medium">TLS verwenden</span><span className="text-xs text-muted-foreground">Üblich auf Port 8883</span></span>
                <Switch data-testid="switch-tls" checked={f.tls} onCheckedChange={(v) => setF({ ...f, tls: v })} />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                {text("discoveryPrefix", "Discovery-Präfix")}
                {text("topicPrefix", "Topic-Präfix")}
              </div>
              <div className="rounded-lg bg-muted/60 p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
                {f.discoveryPrefix}/sensor/&lt;zähler&gt;/&lt;wert&gt;/config<br />{f.topicPrefix}/&lt;zähler&gt;/state
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Alle MQTT-Einstellungen werden hier eingerichtet und bleiben nach einem Neustart erhalten.
                App-Optionen dienen nur noch als Startwerte bei der Ersteinrichtung.
                Das Passwort liegt zugriffsgeschützt, aber nicht verschlüsselt im lokalen App-Datenverzeichnis.
                Datensicherungen entsprechend schützen.
              </p>
              <div className="flex justify-end"><Button data-testid="button-save-mqtt" type="submit" disabled={update.isPending}>{update.isPending ? "Speichere …" : "Speichern"}</Button></div>
            </form>
          </Panel>

          <div className="space-y-6">
            <Panel title="Status">
              <div className="space-y-4 text-sm">
                <div className="flex items-center gap-3">
                  <span className={cn("h-2.5 w-2.5 rounded-full", d.connected ? "bg-[hsl(150_55%_38%)]" : "bg-muted-foreground/50")} />
                  <span data-testid="text-mqtt-connected" className="font-medium">{d.connected ? "Mit Broker verbunden" : d.enabled ? "Nicht verbunden" : "Deaktiviert"}</span>
                </div>
                {d.error && <div className="rounded-md bg-[hsl(356_70%_97%)] p-2 font-mono text-xs text-destructive">{d.error}</div>}
                <div className="flex justify-between"><span className="text-muted-foreground">Discovery-Entitäten gesendet</span><span data-testid="text-entities" className="tnum font-mono">{fmtNum(d.publishedEntities, 0)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Authentifizierung</span>
                  <span className="text-right text-xs">{d.username ? (d.passwordConfigured ? "Benutzer + Passwort" : "Benutzer ohne Passwort") : "keine"}</span></div>
                <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
                  „Gesendet“ heißt: Nachrichten liegen beim Broker. Ob Home Assistant sie übernommen hat, meldet HA nicht zurück. Prüfen Sie dies unter Einstellungen → Geräte & Dienste → MQTT.
                </p>
              </div>
            </Panel>
            <Panel title="Discovery">
              <p className="mb-4 text-xs leading-relaxed text-muted-foreground">Sendet die Konfiguration für alle echten, registrierten Zähler mit aktivierter MQTT-Option. Demonstrationszähler werden nie veröffentlicht.</p>
              <p className="mb-4 text-xs leading-relaxed text-muted-foreground">Alle kWh-Sensoren nutzen <code className="font-mono">state_class: total_increasing</code>. Physische Zählerstände sind gegen Rücksprünge geschützt; Tages-, Monats- und Jahressensoren beginnen nur beim Kalenderwechsel legitim neu bei null.</p>
              <Button data-testid="button-publish" className="w-full" variant="secondary" onClick={doPublish} disabled={publish.isPending || !d.connected}>
                <Send className={cn("mr-1.5 h-4 w-4", publish.isPending && "animate-pulse")} />{publish.isPending ? "Sende …" : "Discovery jetzt senden"}
              </Button>
              {!d.connected && <p className="mt-2 text-center text-[11px] text-muted-foreground">Erst möglich, wenn der Broker verbunden ist.</p>}
            </Panel>
            <div className="flex gap-2 rounded-xl border border-dashed p-4 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />Nur im lokalen Netz betreiben. Keine Cloud-Weiterleitung.
            </div>
          </div>
        </div>
      )}
    </>
  );
}
