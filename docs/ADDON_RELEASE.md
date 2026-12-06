# Fertige Home-Assistant-Images veröffentlichen

EMU Connect verwendet den Freigabeablauf der Blauberg-App, angepasst an den
pnpm-Workspace und die ausschließlich lesende EMU-Anbindung.

## Was die Pipeline erledigt

1. Die vorbereitete Version aus `VERSION` lesen, die drei Programm-Paketversionen
   und den Eintrag in `CHANGELOG.md` prüfen.
2. Images für **amd64** und **aarch64** parallel auf nativen GitHub-Runnern bauen.
   Dabei laufen Typecheck, Energie-, Persistenz-, Modbus- und Paketierungstests.
3. Jedes gebaute Image ohne Netzwerkzugriff und ohne echte Nutzerdaten starten:
   API, ausgelieferte Webdateien, leere Produktionskonfiguration und
   Ingress-Zugriffsschutz prüfen.
4. Beide geprüften Plattformen unter einem unveränderlichen Versionstag
   zusammenführen, zum Beispiel `ghcr.io/plasmonized/emu-connect:0.03`.
5. **Ohne Anmeldung** Plattformen, Versionsangaben und Herkunft beider Images
   über die Registry prüfen.
6. Erst danach `image` und `version` in der einzigen App-Konfiguration
   `config.yaml` im Repository-Stamm mit einem Freigabe-Commit aktualisieren.

Home Assistant lädt anschließend das für den Host passende fertige Image,
statt pnpm, TypeScript und Vite auf dem eigenen Gerät auszuführen.
Download und Entpacken hängen weiterhin von Netzwerk, Speicher und vorhandenen
Image-Schichten ab. Registry-Ausfälle oder TLS-Timeouts bleiben möglich.

App-Slug, Repository-Adresse, MQTT-Entitätskennungen und `/data` ändern sich
nicht. Ein normales Update genügt; keine Neuinstallation oder Datenlöschung.

## Einmalige Einrichtung auf GitHub

1. Alle Änderungen einschließlich `.github/workflows/addon-images.yml`,
   `scripts/`, `VERSION`, `CHANGELOG.md` und `pnpm-lock.yaml` zu GitHub auf
   **main** übertragen.
2. Unter **Actions** den Workflow **Build and release Home Assistant images**
   öffnen. Er startet bei relevanten Änderungen auf `main` automatisch.
   Alternativ **Run workflow → main** verwenden.
3. Der Workflow nutzt ausschließlich den automatisch bereitgestellten
   **`GITHUB_TOKEN`**. Es wird kein persönlicher Zugangsschlüssel benötigt.
   Angefordert werden Schreibrechte für Container-Pakete sowie im Freigabejob
   für den Commit an `config.yaml`. Repository- oder Organisationsrichtlinien
   müssen diese Berechtigungen zulassen.
4. **Beim ersten Upload** ist das neue GHCR-Paket möglicherweise privat.
   Die öffentliche Prüfung schlägt dann absichtlich fehl, und die bisherige
   App-Version bleibt angeboten. Auf der Repository-Seite unter **Packages**
   das Paket **emu-connect** öffnen:
   **Package settings → Change visibility → Public**.
   Öffentlich wird das gebaute Programm, nicht deine Zählerkonfiguration,
   MQTT-Zugangsdaten oder `/data`. Lokale Daten, Uploads und Umgebungsdateien
   sind vom Docker-Buildkontext ausgeschlossen.
5. Danach den Workflow über **Run workflow** vom **aktuellen main** neu
   starten. Bereits veröffentlichte Versionen mit identischen Quellen werden
   wiederverwendet, nicht neu gebaut oder unter demselben Tag ersetzt.
6. Nach dem erfolgreichen Freigabe-Commit den Store in Home Assistant
   aktualisieren und das Update auf **0.04** installieren.
7. Vor weiteren lokalen Änderungen den automatischen Freigabe-Commit aus
   GitHub übernehmen. Sonst könnte eine alte lokale `config.yaml` die
   freigegebene Konfiguration versehentlich wieder zurücksetzen.

Die Änderungen hier veröffentlichen selbst keine Images. Erst die Übertragung
zu GitHub und der dortige Workflow führen die echten Architektur-Builds aus.
GitHub Actions und GHCR unterliegen den jeweiligen Kontolimits und Richtlinien.

## Vorbereitete und freigegebene Version

Für die erste Umstellung gilt absichtlich:

| Ort | Bedeutung | Vor der Freigabe |
| --- | --- | --- |
| `VERSION`, Oberfläche, MQTT-Ursprung | Vorbereitete Programmversion | `0.04` |
| Root- und beide App-`package.json` | Entsprechende SemVer-Schreibweise | `0.0.4` |
| `config.yaml` im Repository-Stamm | Zuletzt für Home Assistant freigegeben | `0.02`, noch ohne `image` |

**Nicht vorab von Hand `image` oder die neue Version in `config.yaml`
eintragen.** Sonst könnte Home Assistant ein Update auf ein noch nicht
herunterladbares Image anbieten. Bis zur ersten erfolgreichen Freigabe bleibt
der bisherige Quellcode-Build konfiguriert.

Bei weiteren Releases `VERSION`, die drei Programm-Paketversionen, die
Versionsangaben in Oberfläche/MQTT/API und `CHANGELOG.md` gemeinsam vorbereiten.
Die Home-Assistant-Schreibweise `0.03` entspricht `0.0.3` in Node/OpenAPI;
`0.10` entspricht `0.0.10`. `config.yaml` bleibt auf der freigegebenen Version,
bis die Pipeline die nächste erfolgreich geprüft hat.

Bereits veröffentlichte Versionstags werden von der Pipeline nicht ersetzt.
Wenn sich Image-Quellen geändert haben, eine neue Versionsnummer verwenden.
Auch der Quellabdruck muss übereinstimmen, bevor eine existierende Version
wiederverwendet werden darf. Die reine Aktivierung von `image` und `version`
ändert diesen Abdruck nicht.

## Wenn die Freigabe blockiert ist

- **Build oder Starttest fehlgeschlagen:** Kein Freigabe-Commit. Fehler in
  Actions ansehen und korrigieren; veröffentlichte Tags nicht überschreiben.
- **Paket privat:** Öffentlich schalten und den Workflow erneut starten.
- **Registry nicht erreichbar:** Später den Workflow erneut starten.
- **main während des Builds verändert:** Workflow vom aktuellen `main` starten.
  Bei geänderten Image-Quellen eine neue Version vorbereiten.
- **Branchschutz oder fehlende Commit-Rechte:** Nicht mit Force-Push umgehen
  und den Schutz nicht abschalten. Die öffentliche Prüfung und Aktivierung
  stattdessen auf einem aktuellen lokalen Stand ausführen:

  ```sh
  python3 scripts/addon-release.py activate --repository plasmonized/EMU-Connect
  ```

  Erst nach erfolgreicher Prüfung **nur die Änderung an `config.yaml`** über
  den üblichen Review-/Push-Weg übernehmen. Das Skript verweigert die Änderung,
  wenn Images fehlen, privat sind oder nicht zu den aktuellen Quellen passen.

Keine Registry-Versionen löschen, die noch auf einem Home-Assistant-System
installiert sein könnten.

## Lokale Prüfungen ohne Veröffentlichung

```sh
# Freigabesicherung und lokale Paketkonfiguration
pnpm run test:addon-release

# Nur Metadaten lesen; keine Registry-Anfrage und keine Konfigurationsänderung
python3 scripts/addon-release.py metadata --repository plasmonized/EMU-Connect

# Optionales manuelles Paket mit der vorbereiteten Version bauen
node scripts/package-homeassistant.mjs

# Dessen API/Webdateien und Ingress-Sperre ohne echte Geräte prüfen
EMU_SMOKE_APP_DIR=generated-artifacts/homeassistant/emu_connect \
  node scripts/smoke-homeassistant.mjs
```

Das manuelle Paket enthält seine eigene `config.yaml` mit der vorbereiteten
Version, aber **ohne** `image`-Eintrag. Es baut deshalb weiterhin lokal und zieht
nicht versehentlich das entfernte Image der zuletzt freigegebenen Version.
`CHANGELOG.md` wird mitkopiert. Die Repository-Konfiguration bleibt unverändert.

Der Starttest prüft außerdem MQTT-Einrichtung mit synthetischen Zugangsdaten:
Setzen, Ersetzen, Erhalten bei leerem UI-Feld, explizites Entfernen,
Übernahme bisheriger Startpasswörter, Neustart-Persistenz, Dateirechte `0600`
und Antworten ohne Passwortwerte. Es wird kein echter Broker kontaktiert.

Der lokale Starttest ersetzt nicht den Start innerhalb eines echten
Home-Assistant-Supervisors. Die Container-Starttests für beide Architekturen
laufen erst in GitHub Actions.
