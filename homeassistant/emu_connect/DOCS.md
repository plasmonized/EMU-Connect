# EMU Connect 0.05 – lokale Home Assistant App

## Installation und Updates

Nach der ersten erfolgreichen Freigabe liefert das GitHub-Repository fertige
Images für `amd64` und `aarch64`. Home Assistant lädt das passende Image,
statt die App auf dem Host zu kompilieren. Beide Architekturen werden vor
der Freigabe gebaut, gestartet und auf öffentlichen Abruf geprüft.
Version 0.05 bleibt bis zu dieser Freigabe vorbereitet; die Repository-
Konfiguration bietet weiterhin die zuletzt freigegebene Version an.

App-Identität, MQTT-Entitäten und `/data` bleiben erhalten. Keine
Neuinstallation erforderlich. Die Versionshinweise stehen in `CHANGELOG.md`.
Die einmalige GHCR-Einrichtung ist im Repository unter
`docs/ADDON_RELEASE.md` beschrieben.

Bei manueller Paketierung wird weiterhin lokal gebaut. Das erzeugte Paket
verwendet die vorbereitete Version und enthält keinen entfernten Image-Verweis.

## Umfang

Modbus liest Gesamtbezug und Gesamtleistung separat zuerst, weitere Werte
in kleinen Blöcken von höchstens 16 Wörtern mit 150 ms Pause.
Pro Abfrage gibt es höchstens einen Transport-Neuversuch mit frischer
Verbindung. TCP-Teilantworten bleiben gepuffert; unplausible Antworten werden
nicht als Messwerte verwendet. Headerfehler enthalten nun reine MBAP-
Diagnosedaten, keine Messwert-Nutzdaten. Gesamtabfragebudget: 30 Sekunden.
Die zusätzlichen Prüfungen laufen mit `pnpm run test:modbus` ohne echte Zähler.

Mehrere **EMU Professional mit TCP/IP-Modul** auslesen. Grundlage:
EMU Modbus TCP Spezifikation V1.4 vom 13.06.2024. Ausschließlich FC03
(Read Holding Registers); keine Schreibfunktion, keine `/set`-Topics,
keine Schalter oder Automationen. Die Messwerte werden nicht im Zähler verändert.

Pro Zähler steht ein **lokaler, rücksetzbarer Verbrauchszähler** zur Verfügung.
Ein bestätigter Reset liest den aktuellen Original-Gesamtstand und speichert
ihn als Startwert. Die Differenz wird separat in kWh angezeigt und als eigener
MQTT-Sensor veröffentlicht. Der physische Zählerstand und der Recorder-Verlauf
bleiben unverändert. Startwert und Zeitpunkt bleiben über App-Neustarts erhalten.
Ohne ersten Reset oder bei einem unter den Startwert gesunkenen Originalstand
ist der Verbrauchssensor nicht verfügbar; es wird kein negativer Wert erzeugt.
Es gibt absichtlich keinen MQTT-Steuerbefehl für den Reset.

## Monotone kWh-Werte und Kalenderverbräuche

Für **jeden** gelesenen kWh-Zähler (auch Bezug/Lieferung, Phasen und Tarife)
wird ein gültiger Höchststand dauerhaft gespeichert, bevor Daten veröffentlicht
werden. Kleinere Werte wie ein temporärer Nullstand nach Stromausfall werden
ausgeblendet und niemals als Reset behandelt. `900 → 0 → 903` wird dadurch zu
`900 → nicht verfügbar → 903`. Fehlende Daten werden nicht durch Null ersetzt.
Diese Sicherung bleibt auch nach App-Neustart und Änderung der Geräte-IP erhalten.
Bei einem tatsächlichen Zählertausch ein neues Gerät anlegen.

Zusätzlich gibt es pro Gerät Tages-, Monats- und Jahresverbrauch auf Basis des
Gesamtbezugs. Alle kWh-Sensoren verwenden `state_class: total_increasing`.
Die drei Kalenderzähler beginnen **nur** am entsprechenden Kalenderwechsel neu;
der manuelle Verbrauchszähler nur nach bestätigtem Reset.
Standard-Zeitzone ist `Europe/Berlin` (änderbar über `EMU_TIME_ZONE`/`TZ`).

Die erstmalige Erfassung beginnt beim ersten gültigen Stand und wird als
Teilzeitraum gekennzeichnet. Beim normalen Kalenderwechsel wird die Differenz
zum vorigen Messintervall dem Erfassungszeitpunkt zugeordnet (Genauigkeit des
Abfrageintervalls). Nach längerer Unterbrechung über eine Kalendergrenze wird
kein unbekannter Verbrauch auf Tage geschätzt: Der betroffene neue Zeitraum
beginnt bei der nächsten gültigen Ablesung und bleibt als Teilzeitraum markiert.
Größere, unverändert laufende Zeiträume behalten die gesamte messbare Differenz.
Ein späterer App-Reset verändert die Kalenderzähler nicht.

Die lokale Rechenlogik ist mit `node scripts/test-energy-accounting.mjs` prüfbar.

## Diagramm der letzten 48 Stunden

Die Zählerdetails zeigen die mittlere Wirkleistung und den gemessenen
Bezugsverbrauch je 15-Minuten-Intervall. Der Verbrauch wird ausschließlich
aus Differenzen der abgesicherten Original-kWh-Zählerstände berechnet, nicht
aus geschätzter Leistung oder dem manuell rücksetzbaren App-Zähler.

Die Aufzeichnung beginnt beim ersten gültigen Messwert. Es gibt keinen
nachträglichen Import aus Home Assistants Recorder und keine erfundene Historie.
Einzelne fehlende/ungültige Messungen löschen nicht die gültigen Messungen
des gesamten Intervalls. Solche Intervalle sind als Teilintervalle markiert
und enthalten nur die tatsächlich erfassten Anteile; der Verbrauch kann
dadurch zu niedrig ausfallen. Vollständig fehlende Intervalle bleiben Lücken.
Bereits gespeicherte gültige Anteile vormals ausgeblendeter Intervalle werden
ohne Datenlöschung wieder angezeigt. Ein Verbrauch über
eine längere Verbindungsunterbrechung wird nicht als Spitze beim Reconnect
einem einzelnen Intervall zugeschrieben. An Randintervallen und bei
unvollständiger Erfassung wird auf Teilintervalle hingewiesen.

Der begrenzte Messverlauf liegt pro Zähler unter `/data/history/` und bleibt
über App-Neustarts erhalten. Ein App-Verbrauchsreset löscht diesen Verlauf
nicht. Beim Löschen eines Geräts wird auch dessen Messverlauf entfernt.
Demo-Verläufe sind klar bezeichnet, synthetisch und strikt von realen
Messaufzeichnungen und MQTT getrennt.

Prüfung: `node scripts/test-meter-history.mjs`.

Die Home-Assistant-Anbindung folgt den Mustern des vom Nutzer genannten
[Blauberg-S21-Projekts](https://github.com/plasmonized/homeassistant_blauberg_s21_ui):
Ingress auf Port 8099, MQTT-Service-Erkennung, MQTT Discovery und persistente
Daten unter `/data`. Es werden keine Lüftungssteuerungen oder deren Datenbank übernommen.

## Experimenteller Stand

Installation und Start auf Home Assistant sowie Messwerte echter EMU-Zähler
wurden vom Nutzer bestätigt. Die Laufzeitstabilität, insbesondere bei parallelen
Modbus-Clients, ist noch nicht bestätigt. Transport- und Rechenprüfungen in der
Entwicklungsumgebung ersetzen keine Prüfung am tatsächlichen TCP-Modul.

## Parallele Modbus-Clients und Störungen

Zwei nur lesende Clients verändern den Zähler nicht, können aber die
Verbindungs-/Abfragekapazität des TCP-Moduls beanspruchen. Das vorliegende
Handbuch nennt keine verbindliche Anzahl gleichzeitiger TCP-Clients.
Die App kann das Verhalten eines zweiten, unabhängig laufenden Clients
nicht koordinieren und setzt dessen Abschaltung nicht voraus.

Ab Version 0.02: 5 Sekunden Verbindungs-/Antworttimeout, ein begrenzter
Verbindungsretry, kurze Pausen zwischen Anfragen, Wiederholung bei
„Gerät beschäftigt“ und temporäres Merken nicht unterstützter Register.
Gesamtbezug und Gesamtleistung werden zuerst gelesen. Scheitert danach
ein weiteres Register, bleiben bereits gültige Messwerte erhalten; die UI
zeigt ausdrücklich eine Teilabfrage. Fehlende Werte werden als nicht
verfügbar übertragen, nie durch Null oder alte Messwerte ersetzt.

Prüfung: `node scripts/test-modbus.mjs`.

## Direkt über das GitHub-Repository installieren

Im Home-Assistant-App-Store unter **Repositories** diese Adresse hinzufügen:

```text
https://github.com/plasmonized/EMU-Connect
```

Danach den Store neu laden, **EMU Connect** installieren und starten.
Home Assistant baut die App aus den Quellen; der erste Build benötigt
Internetzugriff und kann einige Minuten dauern. Es müssen keine Dateien
vorab gebaut oder manuell kopiert werden.

Die Repository-Metadaten, die einzige App-Konfiguration und der Dockerfile
für den Quellcodebuild liegen im Repository-Stammverzeichnis. Der
Unterordner `homeassistant/emu_connect` enthält nur die Vorlagen für das
optionale manuell erstellte Paket und diese Detaildokumentation.

## Alternative: Paket manuell erstellen und installieren

1. Im Projekt `pnpm install --frozen-lockfile` ausführen.
2. `node scripts/package-homeassistant.mjs` ausführen.
3. Den erzeugten Ordner `generated-artifacts/homeassistant/emu_connect`
   in den lokalen Apps-/Add-ons-Ordner des Home-Assistant-Hosts kopieren
   (bei bestehenden Installationen normalerweise `/addons/emu_connect`).
   Den Ordner `/addons` nicht mit dem normalen HA-Konfigurationsordner verwechseln.
4. Den App Store über das Menü neu laden, unter „Lokale Apps“ EMU Connect
   installieren und starten. Home Assistant OS mit Supervisor ist erforderlich.
5. Web-Oberfläche über „Weboberfläche öffnen“/Ingress aufrufen.
   Es gibt standardmäßig keinen freigegebenen Direktzugriffsport.
6. Zähler mit jeweils eigener privater IPv4-Adresse anlegen; Standardport 502.
   Das Modul ignoriert laut EMU-Handbuch die Unit-ID. Standard 1 bleibt konfigurierbar.
7. MQTT wird aus dem Supervisor-Service übernommen, wenn vorhanden.
   Alternativ alle Brokerdaten einschließlich Passwort unter **MQTT & Home
   Assistant** direkt in der Weboberfläche konfigurieren.
   MQTT-Passwörter niemals in Git oder im Chat hinterlegen.
8. MQTT-Integration in Home Assistant aktivieren. Nach erfolgreichem Lesen
   werden unterstützte Sensoren per Discovery mit stabilen IDs veröffentlicht.

## Konfiguration und Sicherheit

- Ingress nutzt die Home-Assistant-Anmeldung. Der Server akzeptiert im
  App-Modus nur den offiziellen Ingress-Proxy `172.30.32.2`.
- Kein `homeassistant_api`, kein `hassio_api` und kein manuell eingegebener
  Home-Assistant-Token erforderlich. Der MQTT-Service wird per Bashio abgefragt.
- Standalone-Modus besitzt keine eigene Anmeldung: nur im vertrauenswürdigen LAN
  verwenden, niemals ungeschützt im Internet veröffentlichen.
- Manuell eingegebene Geräte-/Broker-Adressen müssen private IPv4-Adressen sein.
  Automatisch vom Supervisor gelieferte Broker-DNS-Namen sind ebenfalls erlaubt.
- Zähler-/MQTT-Einstellungen liegen atomar geschrieben unter `/data/emu-config.json`.
  Es wird keine zusätzliche PostgreSQL-Installation benötigt.
- In der UI gespeicherte MQTT-Einstellungen einschließlich Passwort haben
  Vorrang vor Startoptionen und bleiben nach Neustarts erhalten. Das Passwort
  ist nur schreibbar und wird nie in Antworten an die Weboberfläche geliefert.
  Leer lassen erhält es; eine separate Option entfernt es ausdrücklich.
  Ein beim ersten UI-Speichern noch genutztes Startpasswort wird lokal übernommen.
  Die Datei hat Rechte `0600`, ist aber nicht verschlüsselt; Backups schützen.
- Bereits veröffentlichte Discovery-Einträge werden bei Zählerlöschung bzw.
  Konfigurationswechsel entfernt. Dazu muss der vorherige Broker erreichbar sein.
- Demo-Zähler gibt es nur in der Entwicklungsansicht. Sie sind klar markiert,
  werden nie abgefragt und senden niemals MQTT-Daten.

## Messwerte

Wirkenergie Bezug/Lieferung, Tarifzähler, induktive/kapazitive Blindenergie,
Wirk-/Blind-/Scheinleistung, Spannung und Strom, phasenbezogene Werte,
Minima/Maxima und Zeitpunkte, Leistungsfaktor, Frequenz, Spannungsausfälle,
Stromwandlerfaktor und aktiver Tarif. Nicht unterstützte Werte bleiben leer
und erhalten keine Discovery-Entität. Die redundanten 32-Bit-Energiezähler
werden zugunsten der 64-Bit-Versionen nicht doppelt veröffentlicht.

Register sind im Handbuch 1-basiert: auf dem Draht wird genau einmal 1
abgezogen. Werte sind vorzeichenbehaftete Big-Endian-Ganzzahlen. Der kleinste
Wert des jeweiligen Datentyps bedeutet „nicht vorhanden“, nicht einen Messwert.
Im Handbuch ist die Phasenbezeichnung bei Register 4581 widersprüchlich;
die Oberfläche benennt diesen Zeitpunkt deshalb über die Registeradresse.

Discovery erzeugt Home-Assistant-Entitäten, aber keine eigene Langzeitdatenbank:
Verlauf und Langzeitstatistik speichert Home Assistants Recorder entsprechend
der dortigen Einstellungen. Energiezähler tragen `total_increasing` und kWh.
Die Übersicht summiert aktuell erreichbare Zähler; überlappende Haupt- und
Unterzähler nicht als gemeinsamen Hausverbrauch interpretieren.
