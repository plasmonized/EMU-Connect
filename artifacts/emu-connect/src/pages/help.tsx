import { Link } from "wouter";
import { AlertTriangle, FlaskConical } from "lucide-react";
import { PageHeader } from "@/components/bits";

const code = "rounded bg-muted px-1 py-0.5 font-mono text-[12px]";

const steps = [
  { t: "Lokal betreiben", d: <>EMU Connect muss in Ihrem Heimnetz laufen: als experimentelle Home-Assistant-App mit Zugriff über Ingress (siehe rechts) oder eigenständig mit Backend und Oberfläche, z. B. auf einem Raspberry Pi. Aus dieser Web-Vorschau ist Ihr LAN nicht erreichbar, echte Zähler können hier nicht antworten.</> },
  { t: "Modbus TCP am Zähler", d: <>Am EMU Professional die Modbus-TCP-Schnittstelle aktivieren und eine feste private IPv4-Adresse vergeben (z. B. 192.168.1.50). Hostnamen bzw. DNS-Namen werden nicht akzeptiert. Standard sind Port 502 und Unit-ID 1.</> },
  { t: "Zähler eintragen", d: <>Auf der <Link href="/" className="text-primary hover:underline">Übersicht</Link> „Zähler hinzufügen“ wählen. Mit „Neu verbinden“ prüfen Sie die Verbindung sofort. Fehler stehen im <Link href="/activity" className="text-primary hover:underline">Protokoll</Link>.</> },
  { t: "MQTT in Home Assistant", d: <>Die MQTT-Integration einrichten (z. B. mit dem Mosquitto-Broker) und MQTT Discovery aktiviert lassen. Präfix standardmäßig <code className={code}>homeassistant</code>.</> },
  { t: "Broker verbinden", d: <>In der App erkennt EMU Connect den Broker des Supervisors (z. B. Mosquitto) automatisch; dabei ist auch der Hostname <code className={code}>core-mosquitto</code> zulässig. Alternativ unter <Link href="/mqtt" className="text-primary hover:underline">MQTT</Link> alle Daten einschließlich privater Broker-IP, Port, Benutzername und Passwort direkt eintragen und speichern. Ein leeres Passwortfeld erhält das bisherige Passwort; eine eigene Option entfernt es. Die gespeicherten Einstellungen bleiben nach Neustarts erhalten. Danach bei Bedarf „Discovery jetzt senden“.</> },
  { t: "In Home Assistant prüfen", d: <>Unter Einstellungen → Geräte & Dienste → MQTT sollten die Zähler als Geräte erscheinen. EMU Connect sieht nur, dass der Broker die Nachrichten angenommen hat, nicht ob Home Assistant sie übernommen hat. Um gespeicherte (retained) Discovery-Einträge früher veröffentlichter Zähler zu entfernen, muss der Broker beim Ändern bzw. Löschen erreichbar sein; einige Einstellungen lassen sich deshalb nur bei verbundenem Broker speichern.</> },
];

export default function Help() {
  return (
    <>
      <PageHeader kicker="Anleitung" title="Lokale Einrichtung">In sechs Schritten vom Zähler im Keller zu Sensoren in Home Assistant.</PageHeader>
      <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li key={s.t} style={{ animationDelay: `${i * 60}ms` }} className="rise group flex gap-4 rounded-xl border bg-card p-5 transition-transform hover:-translate-y-0.5">
              <span className="font-display text-2xl font-bold text-accent/80 transition-colors group-hover:text-accent">{String(i + 1).padStart(2, "0")}</span>
              <div><h3 className="font-semibold">{s.t}</h3><p className="mt-1 text-sm leading-relaxed text-muted-foreground">{s.d}</p></div>
            </li>
          ))}
        </ol>
        <aside className="space-y-4">
          <div data-testid="panel-ha-app" className="rise demo-stripes rounded-xl border border-[hsl(44_70%_75%)] p-5">
            <div className="mb-2 flex items-center gap-2 font-semibold"><FlaskConical className="h-4 w-4 text-[hsl(38_80%_28%)]" />Experimentelle HA-App</div>
            <p className="text-sm leading-relaxed text-muted-foreground">Ein App-Paket für amd64 und aarch64 ist vorbereitet, aber noch nicht auf Supervisor-Hardware installiert oder verifiziert. Es ist noch keine geprüfte Veröffentlichung.</p>
            <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-sm text-muted-foreground">
              <li>Paket bauen: <code className={code}>node scripts/package-homeassistant.mjs</code></li>
              <li><code className={code}>generated-artifacts/homeassistant/emu_connect</code> in den lokalen Apps-Ordner von Home Assistant kopieren.</li>
              <li>Im App Store neu laden, dann installieren.</li>
              <li>Unter <Link href="/mqtt" className="text-primary hover:underline">MQTT &amp; Home Assistant</Link> die Brokerdaten einschließlich Passwort eintragen, falls der Broker nicht automatisch erkannt wird.</li>
              <li>Über „Öffnen“ bzw. die Seitenleiste per Ingress aufrufen.</li>
            </ol>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Der Zugriff erfolgt über Home Assistant Ingress, geschützt durch die HA-Anmeldung. Das App-Paket gibt keinen direkten Port frei. Einstellungen werden dauerhaft im App-Datenverzeichnis gespeichert.</p>
          </div>
          <div className="rise rounded-xl border bg-card p-5">
            <div className="mb-2 font-semibold">Nur lesend</div>
            <p className="text-sm leading-relaxed text-muted-foreground">EMU Connect nutzt dieselbe Grundlage wie das Blauberg-S21-Projekt (App-Paket, Ingress, MQTT Discovery). Anders als dort gibt es hier keine Steuer-Entitäten, keine Modbus-Schreibzugriffe, keine Automationen und kein Home-Assistant-Token. Der Zähler wird ausschließlich gelesen.</p>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">In den Zählerdetails lässt sich zusätzlich ein App-Verbrauchszähler auf 0 kWh setzen. Dabei wird nur ein lokaler Startwert gespeichert: Der EMU-Gesamtstand und der Home-Assistant-Verlauf bleiben unverändert. Gesamtstand und Verbrauch seit Reset werden als separate Sensoren veröffentlicht.</p>
          </div>
          <div data-testid="panel-energy-help" className="rise rounded-xl border bg-card p-5">
            <div className="mb-2 font-semibold">Verbrauchszähler</div>
            <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-muted-foreground">
              <li>Physische kWh-Zählerstände steigen nur. Liefert der Zähler nach Ausfall oder Neuverbindung einen kleineren Wert oder keinen, wird er verworfen und nie als 0 gemeldet.</li>
              <li>Der höchste gültige Stand wird dauerhaft gespeichert und übersteht Neustarts.</li>
              <li>Tages-, Monats- und Jahresverbrauch beginnen ausschließlich beim Kalenderwechsel neu (Europe/Berlin oder EMU_TIME_ZONE/TZ).</li>
              <li>Die Erfassung startet mit der ersten Aktivierung; fehlender Verbrauch wird nicht nachträglich erfunden, Lücken sind als Teilzeitraum markiert.</li>
              <li>Der App-Verbrauchszähler lässt sich nur manuell und nach Bestätigung zurücksetzen. Das betrifft nur die lokale Zählung; am Zähler wird nichts geschrieben (nur FC03-Lesezugriff).</li>
            </ul>
          </div>
          <div className="rise rounded-xl border border-[hsl(356_50%_85%)] bg-[hsl(356_70%_97%)] p-5">
            <div className="mb-2 flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 text-destructive" />Sicherheit</div>
            <p className="text-sm leading-relaxed text-muted-foreground">Das App-Paket erlaubt nur den Zugriff über den Home-Assistant-Ingress-Proxy. Eigenständig besitzt die Oberfläche keine eigene Anmeldung: nur im vertrauenswürdigen Heimnetz betreiben und niemals per Portfreigabe ins Internet geben. Manuell eingetragene Zähler und Broker werden nur über private IPv4-Adressen angesprochen.</p>
          </div>
          <div className="rise rounded-xl border border-dashed p-5 text-xs leading-relaxed text-muted-foreground">
            EMU Connect ist ein unabhängiges Projekt und steht in keiner offiziellen Verbindung zur EMU Elektronik AG oder zu Home Assistant / Nabu Casa.
          </div>
        </aside>
      </div>
    </>
  );
}
