# EMU Connect 0.02

## Installation über das Repository

1. In Home Assistant **Einstellungen → Apps → App installieren** öffnen.
   Je nach Version heißt dieser Bereich noch **Add-ons → Add-on Store**.
2. Im Menü oben rechts **Repositories** wählen und diese Adresse hinzufügen:

   ```text
   https://github.com/plasmonized/EMU-Connect
   ```

3. Den Store gegebenenfalls neu laden, **EMU Connect** öffnen und installieren.
   Home Assistant baut Server und Weboberfläche aus dem Quellcode. Dafür
   benötigt der Host Internetzugriff und ausreichend freien Speicher; der
   erste Build kann einige Minuten dauern.
4. Bei Bedarf MQTT in den App-Optionen konfigurieren, App starten und die
   Weboberfläche über Ingress öffnen.
5. Zähler mit ihrer privaten IPv4-Adresse und Modbus-TCP-Port (Standard `502`)
   anlegen. Unterstützte Messwerte erscheinen nach erfolgreicher Abfrage
   über MQTT Discovery in Home Assistant.

Es ist kein vorheriger Build auf einem Entwicklungsrechner und kein manuelles
Kopieren nach `/addons` erforderlich. Unterstützt werden `amd64` und `aarch64`.

Ausführliche Informationen zu Messwerten, monotonen kWh-Zählerständen,
Kalenderverbrauch, App-Verbrauchsreset, 48h-Diagramm und Datensicherung stehen in
[`homeassistant/emu_connect/DOCS.md`](homeassistant/emu_connect/DOCS.md).

Installation und Start in Home Assistant sowie das Lesen echter EMU-Zähler
wurden vom Nutzer bestätigt. Die App ist weiterhin experimentell:
Version 0.02 korrigiert zurückgesetzte Bearbeitungsfelder, fälschlich verworfene
Verlaufsintervalle und verbessert die Behandlung von Modbus-Störungen.
Die Stabilität mit den konkreten Geräten und parallelem zweiten Client
muss nach dem Update im tatsächlichen Netzwerk beurteilt werden.
