# EMU Connect 0.01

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

Die App ist experimentell. Ein Betrieb mit echtem Home-Assistant-Supervisor,
EMU-Zähler und MQTT-Broker ist in der Entwicklungsumgebung nicht nachgewiesen.
