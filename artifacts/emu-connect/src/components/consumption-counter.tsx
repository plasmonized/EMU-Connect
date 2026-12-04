import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { useResetConsumption, type Meter } from "@workspace/api-client-react";
import { Panel } from "@/components/bits";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useInvalidateMeters } from "@/components/meter-dialogs";
import { useToast } from "@/hooks/use-toast";
import { fmtDate, fmtNum, errMsg } from "@/lib/format";

export function ConsumptionCounter({ meter }: { meter: Meter }) {
  const [confirm, setConfirm] = useState(false);
  const reset = useResetConsumption();
  const invalidate = useInvalidateMeters();
  const { toast } = useToast();
  const available = !meter.demo && meter.enabled && meter.status === "online" &&
    meter.readings.some(r => r.key === "energy_import" && r.value !== null);
  function doReset() {
    reset.mutate({ id: meter.id }, {
      onSuccess: () => {
        invalidate(meter.id);
        setConfirm(false);
        toast({ title: "Verbrauchszähler zurückgesetzt", description: "Der EMU-Gesamtstand wurde nicht verändert." });
      },
      onError: error => toast({ variant: "destructive", title: "Reset nicht möglich", description: errMsg(error) }),
    });
  }
  return (
    <Panel title="Verbrauch seit Reset">
      <div data-testid="text-period-energy" className="tnum font-mono text-3xl font-semibold">
        {meter.periodEnergy === null ? "–" : typeof meter.periodEnergy === "number" ? fmtNum(meter.periodEnergy, 3) : meter.periodEnergy}
        <span className="ml-2 text-sm font-normal text-muted-foreground">kWh</span>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        {meter.periodStartedAt ? `Letzter Reset: ${fmtDate(meter.periodStartedAt)}` : "Noch kein Startwert gesetzt. Mit dem ersten Reset beginnt die Verbrauchsmessung."}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Nur der App-Zähler wird auf null gesetzt. Der originale Gesamtstand und der bisherige Home-Assistant-Verlauf bleiben erhalten.</p>
      {meter.periodStartedAt && meter.periodEnergy === null && <p className="mt-2 text-xs text-destructive">Kein gültiger Verbrauchswert. Bei Zählertausch oder gesunkenem Gesamtstand bitte einen neuen Startwert setzen.</p>}
      <Button data-testid="button-reset-consumption" variant="outline" className="mt-4 w-full" disabled={!available || reset.isPending} onClick={() => setConfirm(true)}>
        <RotateCcw className="mr-2 h-4 w-4" />Auf 0 kWh setzen
      </Button>
      {!available && <p className="mt-2 text-xs text-muted-foreground">Benötigt einen verbundenen echten Zähler.</p>}
      <AlertDialog open={confirm} onOpenChange={open => { if (!reset.isPending) setConfirm(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>App-Verbrauchszähler zurücksetzen?</AlertDialogTitle>
            <AlertDialogDescription>
              Für „{meter.name}“ wird ein frischer Gesamtstand gelesen und als neuer Startwert gespeichert. Der Verbrauch seit diesem Reset beginnt bei 0 kWh. Der bisherige App-Startwert wird ersetzt; das lässt sich nicht rückgängig machen. Der physische Zähler und der Home-Assistant-Verlauf werden nicht verändert.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reset.isPending}>Abbrechen</AlertDialogCancel>
            <Button data-testid="button-confirm-reset-consumption" disabled={reset.isPending} onClick={doReset}>
              {reset.isPending ? "Lese Zähler …" : "Verbrauch auf 0 setzen"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}
