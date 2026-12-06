import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateMeter, useUpdateMeter, useDeleteMeter,
  getListMetersQueryKey, getGetOverviewQueryKey, getGetMeterQueryKey, getGetActivityQueryKey, getGetMeterHistoryQueryKey,
  type Meter, type MeterInput,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/format";

const blank: MeterInput = { name: "", host: "", port: 502, unitId: 1, interval: 10, enabled: true, mqttEnabled: true, location: "" };

export function useInvalidateMeters() {
  const qc = useQueryClient();
  return (id?: string) => {
    qc.invalidateQueries({ queryKey: getListMetersQueryKey() });
    qc.invalidateQueries({ queryKey: getGetOverviewQueryKey() });
    qc.invalidateQueries({ queryKey: getGetActivityQueryKey() });
    if (id) {
      qc.invalidateQueries({ queryKey: getGetMeterQueryKey(id) });
      qc.invalidateQueries({ queryKey: getGetMeterHistoryQueryKey(id) });
    }
  };
}

type Str<T> = { [K in keyof T]: T[K] extends number ? string : T[K] };

export function MeterFormDialog({ open, onOpenChange, meter }: { open: boolean; onOpenChange: (o: boolean) => void; meter?: Meter }) {
  const [f, setF] = useState<Str<Required<MeterInput>>>({ ...toStr(blank) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useCreateMeter();
  const update = useUpdateMeter();
  const invalidate = useInvalidateMeters();
  const { toast } = useToast();
  const pending = create.isPending || update.isPending;
  const editing = useRef<string | null>(null);

  useEffect(() => {
    if (!open) { editing.current = null; return; }
    const key = meter?.id ?? "new";
    // Polling replaces the meter object every few seconds. Initialize once per
    // dialog/device, not on every refresh, so an unsaved draft stays untouched.
    if (editing.current === key) return;
    editing.current = key;
    setErrors({});
    setF(toStr(meter ? { name: meter.name, host: meter.host, port: meter.port, unitId: meter.unitId, interval: meter.interval, enabled: meter.enabled, mqttEnabled: meter.mqttEnabled, location: meter.location } : blank));
  }, [open, meter]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    const port = Number(f.port), unitId = Number(f.unitId), interval = Number(f.interval);
    if (!f.name.trim()) er.name = "Bitte einen Namen angeben.";
    if (!f.host.trim()) er.host = "Private IPv4-Adresse des Zählers.";
    if (!Number.isInteger(port) || port < 1 || port > 65535) er.port = "1 – 65535";
    if (!Number.isInteger(unitId) || unitId < 0 || unitId > 255) er.unitId = "0 – 255";
    if (!Number.isInteger(interval) || interval < 5 || interval > 3600) er.interval = "5 – 3600 s";
    setErrors(er);
    if (Object.keys(er).length) return;
    const data: MeterInput = { name: f.name.trim(), host: f.host.trim(), port, unitId, interval, enabled: f.enabled, mqttEnabled: f.mqttEnabled, location: f.location.trim() };
    const done = {
      onSuccess: (m: Meter) => { invalidate(m.id); toast({ title: meter ? "Zähler gespeichert" : "Zähler hinzugefügt", description: m.name }); onOpenChange(false); },
      onError: (err: unknown) => toast({ variant: "destructive", title: "Speichern fehlgeschlagen", description: errMsg(err) }),
    };
    if (meter) update.mutate({ id: meter.id, data }, done);
    else create.mutate({ data }, done);
  };

  const field = (k: "name" | "host" | "port" | "unitId" | "interval" | "location", label: string, props: Record<string, unknown> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`f-${k}`} className="text-xs">{label}</Label>
      <Input id={`f-${k}`} data-testid={`input-${k}`} value={f[k] as string} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={errors[k] ? "border-destructive" : ""} {...props} />
      {errors[k] && <p className="text-xs text-destructive">{errors[k]}</p>}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">{meter ? "Zähler bearbeiten" : "Zähler hinzufügen"}</DialogTitle>
          <DialogDescription>EMU Professional 3/75 mit Modbus-TCP-Schnittstelle im lokalen Netzwerk.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {field("name", "Name", { placeholder: "z. B. Hauptzähler Keller", maxLength: 80 })}
            {field("location", "Standort (optional)", { placeholder: "Verteilerkasten UG", maxLength: 80 })}
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="col-span-3 sm:col-span-2">{field("host", "IP-Adresse (privat, IPv4)", { placeholder: "192.168.1.50", className: "font-mono", maxLength: 253 })}</div>
            {field("port", "Port", { inputMode: "numeric", className: "font-mono" })}
          </div>
          <div className="grid grid-cols-2 gap-4">
            {field("unitId", "Unit-ID", { inputMode: "numeric", className: "font-mono" })}
            {field("interval", "Abfrageintervall (s)", { inputMode: "numeric", className: "font-mono" })}
          </div>
          <div className="divide-y rounded-lg border">
            <label className="flex items-center justify-between gap-4 p-3">
              <span><span className="block text-sm font-medium">Abfrage aktiv</span><span className="text-xs text-muted-foreground">Aus = Zähler pausieren</span></span>
              <Switch data-testid="switch-enabled" checked={f.enabled} onCheckedChange={(v) => setF({ ...f, enabled: v })} />
            </label>
            <label className="flex items-center justify-between gap-4 p-3">
              <span><span className="block text-sm font-medium">An MQTT veröffentlichen</span><span className="text-xs text-muted-foreground">Messwerte und Discovery für Home Assistant</span></span>
              <Switch data-testid="switch-mqtt" checked={f.mqttEnabled} onCheckedChange={(v) => setF({ ...f, mqttEnabled: v })} />
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Abbrechen</Button>
            <Button data-testid="button-save-meter" type="submit" disabled={pending}>{pending ? "Speichere …" : meter ? "Speichern" : "Hinzufügen"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function toStr(m: MeterInput): Str<Required<MeterInput>> {
  return { ...m, location: m.location ?? "", port: String(m.port), unitId: String(m.unitId), interval: String(m.interval) };
}

export function DeleteMeterDialog({ meter, onOpenChange, onDeleted }: { meter: Meter | null; onOpenChange: (o: boolean) => void; onDeleted?: () => void }) {
  const del = useDeleteMeter();
  const invalidate = useInvalidateMeters();
  const { toast } = useToast();
  return (
    <AlertDialog open={!!meter} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display">Zähler „{meter?.name}“ entfernen?</AlertDialogTitle>
          <AlertDialogDescription>
            Die Verbindung wird beendet und der lokal gespeicherte 48-Stunden-Messverlauf dieses Zählers unwiderruflich gelöscht. MQTT-Discovery-Einträge werden beim verbundenen Broker entfernt. Der originale EMU-Zählerstand und der bisherige Home-Assistant-Verlauf bleiben unverändert.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Abbrechen</AlertDialogCancel>
          <AlertDialogAction data-testid="button-confirm-delete" className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => meter && del.mutate({ id: meter.id }, {
              onSuccess: () => { invalidate(); toast({ title: "Zähler entfernt", description: meter.name }); onDeleted?.(); },
              onError: (e) => toast({ variant: "destructive", title: "Löschen fehlgeschlagen", description: errMsg(e) }),
            })}>
            Entfernen
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
