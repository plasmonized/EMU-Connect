# EMU Connect

Deutschsprachige, ausschließlich lesende Modbus-TCP-Anbindung mehrerer EMU-Professional-Energiezähler mit Home-Assistant-MQTT-Sensoren.

## Run & Operate

- API und Web-Oberfläche über ihre bestehenden, verwalteten Workflows starten.
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `node scripts/test-energy-accounting.mjs` — Rücksprünge, Neustarts und Kalenderverbräuche prüfen
- `node scripts/test-meter-history.mjs` — 48h-Verlauf, Intervallverbrauch und Messlücken prüfen
- `pnpm run test:modbus` — FC03, kleine Blöcke, TCP-Framing/Duplikate, Geräteauslastung, begrenzte Socket-Erholung, Register-Cache und Teilmessungen prüfen
- `node scripts/package-homeassistant.mjs` — lokales HA-App-Paket unter `generated-artifacts/homeassistant/emu_connect` bauen
- `pnpm run test:addon-release` — Freigabesicherung und manuelle Paketkonfiguration offline prüfen
- `python3 scripts/addon-release.py metadata --repository plasmonized/EMU-Connect` — vorbereitete Image-Metadaten ohne Veröffentlichung prüfen

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- EMU-Konfiguration und Energie-Höchststände: atomare JSON-Datei mit fsync unter `EMU_DATA_DIR` (Home Assistant: `/data`)
- Die mitgelieferte PostgreSQL-Bibliothek wird von EMU Connect nicht benötigt oder verändert.
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/emu-connect/src/`: Oberfläche
- `artifacts/api-server/src/lib/emu/`: Register, Modbus, Energieabrechnung, MQTT, Persistenz
- `artifacts/api-server/src/routes/emu.ts`: HTTP-Schnittstellen
- `lib/api-spec/openapi.yaml`: API-Vertrag; nach Änderungen Codegen ausführen
- `homeassistant/emu_connect/`: Vorlagen für manuelle Paketierung, Startskript und Detaildokumentation; keine zweite config.yaml anlegen.
- `repository.yaml`, `config.yaml`, `Dockerfile`: direkt installierbares HA-Repository; einzige App-Konfiguration am Repository-Stamm für vollständigen Workspace-Buildkontext.

## Architecture decisions

- Für eine kleine lokale Home-Assistant-App keine zusätzliche Datenbankinstallation: Konfiguration und Energie-Höchststände unter `/data`.
- Bestehendes Blauberg-S21-Projekt des Nutzers als Muster für Ingress, Supervisor-MQTT-Service-Erkennung und MQTT Discovery; keine Lüftungssteuerung übernehmen.
- Home-Assistant-App nur über Ingress, ohne freigegebenen Direktport; Standalone-Oberfläche ohne Anmeldung niemals öffentlich betreiben.
- Keine Schätzung unbekannter Tagesanteile nach langen Lücken über Kalendergrenzen; betroffene Zeiträume als unvollständig kennzeichnen.

## Product

- Mehrere Zähler anlegen, bearbeiten, löschen, abfragen und pausieren; 115 dokumentierte Registerdefinitionen.
- MQTT-Sensoren mit stabiler Geräteidentität, Verfügbarkeit und `total_increasing` für kWh.
- Persistente Sicherung aller physischen kWh-Zähler gegen Rücksprünge bei Ausfall/Reconnect.
- Tages-, Monats- und Jahresverbrauch pro Zähler; separater App-Verbrauchszähler mit bestätigtem Reset.
- Persistentes 48h-Diagramm in den Zählerdetails: 15-Minuten-Mittelleistung und Bezugsverbrauch mit expliziten Datenlücken.
- Vollständige Live-Prüfung benötigt die EMU-Geräte, einen MQTT-Broker und einen Supervisor im lokalen Netzwerk. Das HA-Paket ist experimentell.

## User preferences

- Nur auslesen, keine Zählerregister schreiben.
- Reset ausschließlich als App-Verbrauchszähler; originalen EMU-Gesamtstand erhalten.
- Bei `900 → 0 → 903` den ungültigen Nullwert auslassen, nicht als Reset veröffentlichen.

## Gotchas

- EMU-Handbuch V1.4: Register 1-basiert, auf dem Draht minus 1; signed Big Endian, Minimalwert = nicht verfügbar.
- Manuelle Geräte-/Brokeradressen: private IPv4. Automatisch vom Supervisor provisionierte MQTT-Hostnamen ebenfalls erlaubt.
- MQTT vollständig in der UI einrichten, einschließlich Passwort. Passwort nur schreibend entgegennehmen, nie in Antworten zurückgeben. Leer lassen erhält es, explizites Entfernen verhindert auch den alten Startoptions-Fallback. Lokal atomar mit Rechten `0600` speichern; Backups enthalten das unverschlüsselte Passwort.
- Zeitbasis `EMU_TIME_ZONE` bzw. `TZ`, sonst `Europe/Berlin`.
- Zähleridentität ist die interne ID, nicht die IP. IP-Wechsel darf keine Höchststände löschen; physische Ersatzgeräte neu anlegen.
- Demo-Zähler nur in Entwicklung, nie als echte Verbindung oder MQTT-Quelle behandeln.
- Bearbeitungsdialoge nur beim Öffnen/Gerätewechsel initialisieren, nie aus aktualisierten Polling-Objekten zurücksetzen.
- Einzelne Ausfälle dürfen gültige 15-Minuten-Aggregate nicht verwerfen: Teilintervalle mit erfassten Anteilen anzeigen, fehlende Anteile nicht schätzen.
- Modbus: Gesamtbezug/-leistung getrennt zuerst; maximal 16 Wörter und 150 ms Pause pro Anfrage. Dauerhafte TCP-Pufferung; ungültige Header nie durch willkürliches Resynchronisieren als kWh akzeptieren. Nur ein Transport-Neuversuch je Abfrage, kein neuer Unsupported-Cache-Eintrag bei Timeouts.
- `VERSION` ist die vorbereitete Programmversion; Root-`config.yaml` bleibt auf der freigegebenen HA-Version. Nur die öffentlich geprüfte Freigabe darf dort `version`/`image` aktivieren. Anleitung: `docs/ADDON_RELEASE.md`.
- Image-Versionstags nicht ersetzen. Bei geänderten Image-Quellen neue Programmversion vorbereiten; den automatischen Freigabe-Commit vor weiteren Änderungen synchronisieren.
- Manuelle Pakete müssen die vorbereitete Version ohne `image`-Eintrag enthalten; sonst würde HA das entfernte Image statt des lokalen Pakets verwenden.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
