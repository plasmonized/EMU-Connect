# EMU Connect

**Version 0.04 vorbereitet · Experimentelle Home-Assistant-App**

EMU Connect verbindet mehrere **EMU-Professional-Dreiphasen-Energiezähler mit
TCP/IP-Modul** über Modbus TCP mit Home Assistant. Eine deutschsprachige
Weboberfläche dient zum Verwalten der Geräte, Anzeigen der Messwerte und
Einrichten von MQTT Discovery.

Die App **liest ausschließlich**. Sie schreibt keine Modbus-Register und
verändert weder Einstellungen noch Zählerstände der EMU-Geräte.

## Funktionen

- Mehrere Zähler mit Name, Standort, privater IPv4-Adresse, Port, Unit-ID und
  Abfrageintervall anlegen, bearbeiten, pausieren und entfernen.
- Messwerte mit Suche und Kategorien anzeigen; 115 dokumentierte
  Registerdefinitionen für unter anderem:
  - Wirkenergie Bezug/Lieferung, Phasen und Tarife
  - Wirk-, Blind- und Scheinleistung
  - Spannung, Strom, Frequenz und Leistungsfaktor
  - Blindenergie, Minima/Maxima und Diagnosewerte
- Unterstützte Messwerte per **MQTT Discovery als Home-Assistant-Entitäten**
  veröffentlichen, einschließlich Gerätezuordnung und Verfügbarkeit.
- **Tages-, Monats- und Jahresverbrauch je Zähler** direkt in der App berechnen
  und als zusätzliche MQTT-Sensoren bereitstellen.
- Separater, bestätigungspflichtiger **App-Verbrauchsreset** – der physische
  Gesamtzählerstand bleibt unverändert.
- **48-Stunden-Diagramm** je Gerät: mittlere Leistung in kW und gemessener
  Verbrauch in kWh pro 15-Minuten-Intervall.
- Lokale, persistente Speicherung; keine zusätzliche Datenbank erforderlich.
- Home-Assistant-Ingress und automatische MQTT-Service-Erkennung über den
  Supervisor.

Nicht jedes Gerät liefert alle Register. Nicht unterstützte oder ungültige
Werte bleiben leer und werden nicht als Nullmessungen veröffentlicht.

## Schutz vor falschen Verbrauchssprüngen

Für **alle gelesenen physischen kWh-Zählerstände** speichert EMU Connect einen
dauerhaften Höchststand, bevor die Werte veröffentlicht werden.

```text
Vom Gerät:          900 → 0               → 903
In Home Assistant:  900 → nicht verfügbar → 903
```

Ein kleinerer Wert nach Stromausfall oder Reconnect wird nicht als Reset
interpretiert. Dieser Schutz bleibt über App-Neustarts und IP-Änderungen hinweg
erhalten. Bei einem tatsächlichen Zählertausch muss ein neues Gerät angelegt
werden.

Die kWh-Sensoren verwenden Home Assistants `state_class: total_increasing`.
Tages-, Monats- und Jahresverbrauch beginnen nur am jeweiligen
Kalenderwechsel neu; der separate App-Verbrauchszähler nur nach ausdrücklich
bestätigtem Reset. Die Standardzeitzone ist `Europe/Berlin`.

Die erste Erfassung eines Kalenderzeitraums ist ein Teilzeitraum. Nach einer
längeren Unterbrechung über eine Kalendergrenze wird unbekannter Verbrauch
nicht nachträglich auf Tage verteilt.

## Voraussetzungen

- **Home Assistant OS mit Supervisor** für die Installation als App.
- EMU Professional mit TCP/IP-Modul im vom Home-Assistant-Host erreichbaren LAN.
- Aktiviertes Modbus TCP; Standardport `502`, Standard-Unit-ID `1`.
- MQTT-Broker und eingerichtete MQTT-Integration in Home Assistant.
- Internetzugriff und ausreichend freier Speicher auf dem Home-Assistant-Host
  für Download und Entpacken des Images. Bis zur ersten Image-Freigabe wird
  noch lokal gebaut. Ein eigener Entwicklungsrechner wird nicht benötigt.
- Nur für die optionale manuelle Paketierung: **Node.js 24** und **pnpm 10**.

Die Implementierung basiert auf der EMU-Modbus-TCP-Spezifikation **V1.4 vom
13.06.2024** und verwendet ausschließlich FC03 / Read Holding Registers.
Andere EMU-Modelle sind nicht pauschal als kompatibel bestätigt.

## Installation direkt aus GitHub

1. In Home Assistant **Einstellungen → Apps → App installieren** öffnen
   (bei älteren Versionen **Add-ons → Add-on Store**).
2. Im Menü oben rechts **Repositories** öffnen und folgende Adresse hinzufügen:

   ```text
   https://github.com/plasmonized/EMU-Connect
   ```

3. Store neu laden, **EMU Connect** auswählen und installieren.
4. App starten, **Weboberfläche öffnen** wählen und unter **MQTT & Home Assistant**
   Broker, Port, Benutzername und Passwort direkt einrichten.

Nach der ersten erfolgreichen Image-Freigabe lädt Home Assistant ein fertiges
Image für `amd64` oder `aarch64` von GHCR. Der lange lokale Quellcode-Build
entfällt. Bis dahin bleibt der bisherige Buildweg aktiv und kann mehrere
Minuten dauern. Kein manuelles Kopieren oder eigener Entwicklungsrechner nötig.

Die Einrichtung der GitHub-Pipeline, das einmalige öffentliche Container-Paket
und die sichere Freigabe neuer Versionen sind in
[`docs/ADDON_RELEASE.md`](docs/ADDON_RELEASE.md) beschrieben.
Die Änderungen veröffentlichen selbst noch keine Images.

`repository.yaml` beschreibt das Repository. Die einzige App-Konfiguration
liegt zusammen mit dem Quellcode-Dockerfile im **Repository-Stammverzeichnis**.
Home Assistant findet App-Konfigurationen auch dort. Beim GitHub-Build steht so
der gesamte pnpm-Workspace zur Verfügung; der Freigabe-Commit ergänzt erst
nach erfolgreicher Prüfung den Verweis auf das fertige Image.

## Alternative: manuell als lokale App installieren

### 1. Paket auf dem Entwicklungsrechner erstellen

Das Git-Repository klonen, in dessen Stammverzeichnis wechseln und ausführen:

```sh
pnpm install --frozen-lockfile
node scripts/package-homeassistant.mjs
```

Das installierbare Quellpaket liegt anschließend hier:

```text
generated-artifacts/homeassistant/emu_connect/
```

### 2. In Home Assistant installieren

1. Den **gesamten erzeugten Ordner `emu_connect`** auf den Home-Assistant-Host
   nach `/addons/emu_connect` kopieren. Nicht nur den gleichnamigen
   Quellordner aus `homeassistant/` kopieren: Dieser enthält noch keine
   gebaute Weboberfläche und keinen gebauten Server.
2. Den App Store neu laden und **EMU Connect** unter den lokalen Apps
   installieren. Home Assistant baut das Paket auf dem Host.
3. Optional MQTT-Zugangsdaten in der Weboberfläche hinterlegen, falls kein
   MQTT-Service vom Supervisor bereitgestellt wird.
4. App starten und **Weboberfläche öffnen** wählen.

Unterstützte Architekturen: `amd64` und `aarch64`.
Der lokale Apps-Ordner `/addons` ist nicht der Home-Assistant-Konfigurationsordner.
Bezeichnungen wie „App“ und „Add-on“ unterscheiden sich je nach HA-Version.

## Zähler und MQTT einrichten

1. In der Oberfläche **Zähler anlegen** wählen.
2. Namen, Standort und private IPv4-Adresse des Zählers eintragen.
3. Modbus-Port, Unit-ID und Abfrageintervall prüfen und speichern.
4. Nach der ersten erfolgreichen Abfrage die Messwerte in den Zählerdetails
   kontrollieren.
5. Unter **MQTT & Home Assistant** die Brokerverbindung und Discovery prüfen.
6. Die erkannten Geräte und Entitäten in Home Assistants MQTT-Integration
   öffnen. Unterstützte Werte werden nach erfolgreicher Abfrage automatisch
   veröffentlicht.

Es wird kein Home-Assistant-API-Token benötigt. MQTT wird vollständig unter
**MQTT & Home Assistant** in der Weboberfläche eingerichtet, einschließlich
Passwort. Ein leeres Passwortfeld erhält das hinterlegte Passwort; eine eigene
Option entfernt es ausdrücklich. Es wird nie wieder an den Browser geliefert.
Bestehende App-Optionen bleiben zur Ersteinrichtung kompatibel; nach dem
Speichern sind die UI-Einstellungen maßgeblich. Das Passwort liegt mit
Dateirechten `0600`, aber unverschlüsselt im App-Datenverzeichnis.
Datensicherungen schützen; Zugangsdaten niemals in dieses Repository übernehmen.

## Verlauf und Speicherung

Das Diagramm zeigt die letzten 48 Stunden in 15-Minuten-Intervallen. Die
Aufzeichnung beginnt mit den ersten gültigen Messwerten; ein rückwirkender
Import aus Home Assistants Recorder findet nicht statt.

- Leistung: Mittelwert der erfassten Leistungsmessungen je Intervall.
- Verbrauch: Differenz gültiger Original-kWh-Zählerstände, nicht eine
  Schätzung aus der Leistung.
- Einzelne fehlerhafte Abfragen verwerfen nicht mehr alle gültigen Messungen
  des 15-Minuten-Intervalls. Teilintervalle sind gekennzeichnet und enthalten
  nur erfasste Anteile; sie können den Verbrauch unterschätzen.
- Vollständig fehlende Intervalle bleiben **Lücken statt künstlicher Nullwerte**.
- Über längere Ausfälle angesammelter Verbrauch wird nicht als einzelne
  Spitze beim Wiederverbinden dargestellt.
- Unvollständige Intervalle werden entsprechend gekennzeichnet.

Im App-Betrieb werden Daten unter `/data` gespeichert:

| Pfad | Inhalt |
| --- | --- |
| `/data/emu-config.json` | Geräte- und MQTT-Konfiguration, Energiehöchststände und Verbrauchsgrundlagen |
| `/data/history/` | Begrenzter Messverlauf je Zähler |

Ein App-Verbrauchsreset löscht den Verlauf nicht. Beim Entfernen eines Geräts
wird dessen lokaler Messverlauf gelöscht. Home Assistants bereits gespeicherter
Recorder-Verlauf bleibt unverändert. Für längere Historien und Statistiken
gelten die Recorder-Einstellungen von Home Assistant.

## Sicherheit und Grenzen

- Im Home-Assistant-App-Modus erfolgt der Zugriff über **Ingress mit
  Home-Assistant-Anmeldung**; standardmäßig wird kein Direktport freigegeben.
- Der Standalone-Server besitzt **keine eigene Anmeldung**. Niemals
  ungeschützt ins Internet stellen oder Modbus TCP öffentlich freigeben.
- Manuell eingegebene Zähler- und Brokeradressen müssen private IPv4-Adressen
  sein. Automatisch vom Supervisor bereitgestellte Broker-Hostnamen werden
  ebenfalls unterstützt.
- Vor Änderungen an Geräten oder einer Deinstallation `/data` sichern.
- Bereits veröffentlichte Discovery-Einträge können beim Löschen eines Zählers
  nur entfernt werden, wenn der bisherige Broker erreichbar ist.
- Haupt- und Unterzähler nicht ungeprüft gemeinsam als Hausgesamtverbrauch
  summieren; sie können denselben Verbrauch erfassen.
- Demo-Zähler gibt es ausschließlich in der Entwicklungsansicht. Ihre
  Beispieldaten werden niemals über Modbus abgefragt oder an MQTT gesendet.

**Entwicklungsstand:** Build, Rechenlogik, API und Webvorschau wurden geprüft.
Installation, Start und Messwerte echter EMU-Zähler wurden vom Nutzer bestätigt.
Die Stabilität im tatsächlichen Netzwerk, insbesondere mit parallel laufendem
zweitem Client, ist nach den Korrekturen noch zu bestätigen.
Auch die vorbereitete Version 0.04 bleibt deshalb ausdrücklich experimentell.
Ihre tatsächlichen Architektur-Builds und Container-Starttests laufen erst
nach der Übertragung zu GitHub.

## Entwicklung und Prüfungen

Das Projekt nutzt pnpm Workspaces, React/Vite, TypeScript und Express.
Die vorhandenen Replit-Workflows starten API und Weboberfläche.

```sh
# TypeScript-Prüfung
pnpm run typecheck

# Monotone kWh-Werte, Kalenderwechsel, Neustarts und Ausfälle
node scripts/test-energy-accounting.mjs

# 48h-Verlauf, Intervallverbrauch, Datenlücken und Aufbewahrung
node scripts/test-meter-history.mjs

# FC03, TCP-Antworten, Geräteauslastung und Teilmessungen simuliert prüfen
node scripts/test-modbus.mjs

# Sichere Image-Freigabe und manuelle Paketkonfiguration
pnpm run test:addon-release

# Nach Änderungen am OpenAPI-Vertrag
pnpm --filter @workspace/api-spec run codegen

# Home-Assistant-Paket neu bauen
node scripts/package-homeassistant.mjs
```

| Verzeichnis | Zweck |
| --- | --- |
| `artifacts/emu-connect/` | Deutschsprachige Weboberfläche |
| `artifacts/api-server/` | API, Modbus, MQTT, Energieabrechnung und Persistenz |
| `lib/api-spec/` | OpenAPI-Vertrag und Codegenerierung |
| `homeassistant/emu_connect/` | Vorlagen für die manuelle Paketierung, Startskript und Detaildokumentation |
| `repository.yaml`, `config.yaml`, `Dockerfile` | Repository-Metadaten, freigegebene App-Konfiguration und Image-Build |
| `.github/workflows/addon-images.yml` | Architektur-Builds, Starttests und geprüfte Image-Freigabe |
| `scripts/` | Paketierung und Prüfungen |

Generierte Pakete und lokale Gerätedaten sind von Git ausgeschlossen.
Zusätzliche Bedien- und Implementierungsdetails stehen in
[`homeassistant/emu_connect/DOCS.md`](homeassistant/emu_connect/DOCS.md).

## Versionierung

Die vorbereitete Programmversion lautet **0.04** und steht in [`VERSION`](VERSION).
Weboberfläche und MQTT-Discovery-Ursprungsangabe führen diese Versionsnummer.
Die technischen Programm-Pakete und der OpenAPI-Vertrag verwenden die
entsprechende SemVer-Schreibweise **`0.0.4`**.

Die Repository-`config.yaml` führt bewusst noch die zuletzt freigegebene
Home-Assistant-Version **0.02**. Erst wenn beide Images öffentlich geprüft sind,
aktualisiert die Pipeline diese Datei auf **0.04** und ergänzt `image`.
Versionshinweise stehen in [`CHANGELOG.md`](CHANGELOG.md).

## Referenz und Abgrenzung

Die Home-Assistant-Anbindung orientiert sich an den Ingress-, MQTT- und
Persistenzmustern von
[`homeassistant_blauberg_s21_ui`](https://github.com/plasmonized/homeassistant_blauberg_s21_ui).
Steuerfunktionen der Lüftungsanbindung werden nicht übernommen.

EMU Connect ist ein unabhängiges Projekt und kein offizielles Produkt von
EMU Electronic AG oder Home Assistant.
