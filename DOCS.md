# EMU Connect 0.05

## Installation über das Repository

1. In Home Assistant **Einstellungen → Apps → App installieren** öffnen.
   Je nach Version heißt dieser Bereich noch **Add-ons → Add-on Store**.
2. Im Menü oben rechts **Repositories** wählen und diese Adresse hinzufügen:

   ```text
   https://github.com/plasmonized/EMU-Connect
   ```

3. Den Store gegebenenfalls neu laden, **EMU Connect** öffnen und installieren.
   Nach der ersten Image-Freigabe lädt Home Assistant ein fertiges Image
   für die passende Architektur. Bis dahin baut der Host noch aus dem
   Quellcode; dies kann mehrere Minuten dauern.
4. App starten und die Weboberfläche über Ingress öffnen. Unter **MQTT & Home
   Assistant** alle Brokerdaten einschließlich Passwort eintragen und speichern.
5. Zähler mit ihrer privaten IPv4-Adresse und Modbus-TCP-Port (Standard `502`)
   anlegen. Unterstützte Messwerte erscheinen nach erfolgreicher Abfrage
   über MQTT Discovery in Home Assistant.

Es ist kein vorheriger Build auf einem Entwicklungsrechner und kein manuelles
Kopieren nach `/addons` erforderlich. Unterstützt werden `amd64` und `aarch64`.

Version 0.05 wird erst nach erfolgreichen GitHub-Builds und öffentlicher Prüfung
beider Images angeboten. Bis dahin bleibt `config.yaml` auf 0.02.
Die einmalige GitHub-/GHCR-Einrichtung und der Freigabeablauf stehen in
[`docs/ADDON_RELEASE.md`](docs/ADDON_RELEASE.md). Versionshinweise:
[`CHANGELOG.md`](CHANGELOG.md). Ein normales Update erhält `/data` und die
Entitätskennungen; keine Neuinstallation erforderlich.

Das Passwortfeld bleibt nach dem Speichern leer: Leer lassen erhält das
hinterlegte Passwort. „Hinterlegtes Passwort entfernen“ löscht es ausdrücklich.
Alle in der UI gespeicherten MQTT-Einstellungen überstehen einen Neustart.
Die Datei unter `/data` hat Rechte `0600`, ist aber nicht verschlüsselt;
Datensicherungen entsprechend schützen.

Ausführliche Informationen zu Messwerten, monotonen kWh-Zählerständen,
Kalenderverbrauch, App-Verbrauchsreset, 48h-Diagramm und Datensicherung stehen in
[`homeassistant/emu_connect/DOCS.md`](homeassistant/emu_connect/DOCS.md).

Installation und Start in Home Assistant sowie das Lesen echter EMU-Zähler
wurden vom Nutzer bestätigt. Die App ist weiterhin experimentell:
Version 0.02 korrigiert zurückgesetzte Bearbeitungsfelder, fälschlich verworfene
Verlaufsintervalle und verbessert die Behandlung von Modbus-Störungen.
Die Stabilität mit den konkreten Geräten muss nach dem Update im tatsächlichen
Netzwerk beurteilt werden.

Version 0.05 liest Gesamt-kWh und Gesamtleistung separat und verwendet
höchstens 16 Wörter pro Block mit 150 ms Pause. Nach einem Transportfehler
kann einmal pro Zählerabfrage der betroffene Block frisch verbunden wiederholt
werden. Antwortbytes werden auch zwischen Anfragen gepuffert. Ungültige
Antworten bleiben ungültig; sie werden nie zu Nullmessungen umgedeutet.
Die neuen Simulationen ersetzen keine Bestätigung an den konkreten Geräten.
