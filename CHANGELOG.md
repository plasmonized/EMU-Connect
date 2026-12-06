# Änderungsübersicht

## 0.05

### Schonendere Modbus-Abfragen

- Gesamtbezug und Gesamtleistung werden jeweils einzeln vor den Zusatzwerten
  gelesen. Ein Fehler bei Systemzeit oder Tarifwerten verwirft dadurch nicht
  denselben Leseblock wie die primären Messwerte.
- Leseblöcke auf höchstens 16 Wörter statt bisher 100 begrenzt und die Pause
  zwischen Anfragen auf 150 ms erhöht. Spannungen, Ströme, Leistungen und
  Netzqualität werden vor weiteren Tarif- und Diagnosedaten abgefragt.
- Bei ausdrücklich abgelehnter Registeranzahl werden Blöcke weiter aufgeteilt.
  Zeitüberschreitungen werden nicht als „Register nicht unterstützt“ gespeichert.
- Ein Transportfehler darf den betroffenen Block einmal mit einer frischen
  Verbindung wiederholen. Dieses Budget gilt für die gesamte Zählerabfrage;
  bestehende Verbindungen werden vor dem Neuversuch geschlossen.

### TCP-Verarbeitung und Diagnose

- Antwortbytes bleiben auch zwischen Anfragen gepuffert. Geteilte und
  zusammengefasste Telegramme werden vollständig verarbeitet.
- Vollständige zusätzliche Antworten der unmittelbar vorigen Transaktion
  werden nicht als aktuelle Messwerte verwendet. Fremde Transaktionen,
  unplausible Header und unvollständige Antworten werden weiterhin verworfen.
- Fehler nennen Registerbereich, Wortanzahl und bei Headerfehlern den
  MBAP-Header ohne Messwert-Nutzdaten. Dies erleichtert die Eingrenzung
  verbleibender Geräte- oder Kompatibilitätsprobleme.
- Das 30-Sekunden-Abfragebudget wird auch vor Pausen, Verbindungsaufbau und
  Antwortwartezeiten berücksichtigt.

### Prüfung und Kompatibilität

- Neue TCP-Simulationen prüfen alle 16 Trennstellen einer Beispielantwort,
  geteilte zusätzliche Antworten, Headerfehler, Teilantworten, Geräteschluss
  und den Ausschluss paralleler Anfragen auf derselben Verbindung.
- Ausschließlich FC03; keine Registerschreibzugriffe. kWh-Höchststände,
  Kalenderverbräuche und persistente Daten bleiben unverändert.
- Die Tests verwenden simulierte Geräte. Ob die beim Nutzer unter 0.02
  gemeldeten Timeouts damit vollständig entfallen, ist noch nicht bestätigt.
- Enthält auch die vorigen Verbesserungen für fertige Home-Assistant-Images
  und die vollständige MQTT-Einrichtung in der Oberfläche.

## 0.04

- MQTT lässt sich vollständig unter **MQTT & Home Assistant** einrichten,
  einschließlich Passwort. Kein Wechsel in die Home-Assistant-App-Optionen nötig.
- Broker, Port, Benutzername, TLS, Präfixe, Aktivierung und Passwort bleiben
  lokal über Neustarts erhalten. In der Oberfläche gespeicherte Einstellungen
  haben Vorrang vor Startoptionen.
- Ein leeres Passwortfeld erhält das bisherige Passwort. Ein neues Passwort
  ersetzt es; eine separate Option entfernt es ausdrücklich, ohne auf ein
  altes Passwort aus den App-Optionen zurückzufallen.
- Bestehende Startoptionen bleiben zur Kompatibilität nutzbar. Beim ersten
  Speichern in der Oberfläche wird auch ein bisheriges Startpasswort lokal
  übernommen, wenn kein neues eingegeben wird.
- Passwortwerte werden nie über Lese- oder Speicherantworten zurückgegeben.
  Die atomar gespeicherte App-Konfiguration hat Dateirechte `0600`.
  Das Passwort ist nicht verschlüsselt; Datensicherungen müssen geschützt werden.

## 0.03

### Schnellere Installation und Updates

- GitHub Actions baut vorgefertigte Images für `amd64` und `aarch64` auf
  nativen Runnern. Nach der Freigabe lädt Home Assistant nur noch das
  passende Image, statt Server und Weboberfläche selbst zu kompilieren.
- Jede Architektur durchläuft Rechen-, Persistenz-, Modbus- und
  Paketprüfungen sowie einen isolierten Starttest mit API, Webdateien und
  Ingress-Zugriffsschutz.
- Eine Version wird erst in `config.yaml` freigeschaltet, wenn beide Images
  gebaut und ohne Anmeldung mit korrekten Plattform- und Versionsangaben
  abrufbar sind. Bereits veröffentlichte Versionstags werden nicht ersetzt.
- `CHANGELOG.md` wird im Repository und im manuellen App-Paket mitgeliefert.
- Manuelle lokale Pakete bleiben möglich: Sie verwenden die vorbereitete
  Programmversion und enthalten keinen Verweis auf das entfernte Image.

### Hinweise zur Umstellung

- App-Identität, MQTT-Entitäten und persistente Daten unter `/data` bleiben
  unverändert. Eine Neuinstallation ist nicht nötig.
- Der erste GitHub-Build benötigt ein öffentliches GHCR-Container-Paket und
  passende Workflow-Berechtigungen. Bis zur erfolgreichen Freigabe bleibt
  die bisherige Home-Assistant-Version aktiv.
- Es wurden hier keine Images veröffentlicht. Die tatsächlichen
  Architektur-Builds und Container-Starttests laufen erst auf GitHub.

## 0.02

### Fehlerkorrekturen

- **Zähler bearbeiten:** Automatische Messwertaktualisierungen überschreiben
  keine ungespeicherten Eingaben mehr. Abbrechen verwirft den Entwurf;
  erneutes Öffnen lädt die gespeicherten Einstellungen.
- **48-Stunden-Verlauf:** Eine einzelne fehlgeschlagene Abfrage verwirft nicht
  mehr das gesamte 15-Minuten-Intervall. Gültige Messungen bleiben sichtbar.
  Unvollständige Intervalle werden als Teilintervalle gekennzeichnet und
  enthalten nur die tatsächlich erfassten Anteile.
- **Vorhandene Historie:** Bereits gespeicherte, bisher ausgeblendete gültige
  Intervallanteile werden wieder angezeigt. Konfiguration und Verlaufsdateien
  müssen dafür nicht gelöscht werden.
- **Diagramm und mobile Ansicht:** Einzelne Leistungsmesspunkte bleiben auch
  ohne durchgehende Kurve sichtbar. Überschriften, Legende und Zeitraum können
  auf schmalen Bildschirmen umbrechen.

### Modbus-Verbindungen

- Gesamtbezug und Gesamtleistung werden zuerst gelesen.
- Verbindungs- und Antworttimeout auf fünf Sekunden erhöht; begrenzte
  Wiederholungen und kurze Pausen zwischen Anfragen ergänzt.
- „Gerät beschäftigt“ wird begrenzt erneut abgefragt. Nicht unterstützte
  Register werden vorübergehend gemerkt, um unnötige Anfragen zu vermeiden.
- Scheitert eine spätere Teilabfrage, bleiben bereits gelesene gültige Werte
  erhalten. Die Oberfläche weist auf die unvollständige Abfrage hin.
- Fehlende Werte werden weiterhin nicht durch Null ersetzt. Der Schutz
  physischer kWh-Zählerstände gegen Rücksprünge bleibt unverändert.

### Hinweise zum Update

- Ein reguläres Update erhält die vorhandene Konfiguration und Historie.
  Eine Neuinstallation ist nicht erforderlich.
- Die Korrekturen wurden mit Rechen-, Persistenz-, simulierten Modbus- und
  gezielten Browserprüfungen getestet. Die Stabilität mit konkreten Geräten
  und einem parallel laufenden zweiten Modbus-Client ist noch nicht bestätigt.

## 0.01

- Erste experimentelle Version von EMU Connect.
- Mehrere EMU-Professional-Zähler über ausschließlich lesenden Modbus-TCP-Zugriff
  verwalten und auslesen.
- MQTT Discovery zur Bereitstellung der Messwerte als Home-Assistant-Entitäten.
- Persistenter Schutz physischer kWh-Zählerstände gegen Rücksprünge.
- Tages-, Monats- und Jahresverbrauch sowie separater, rücksetzbarer
  App-Verbrauchszähler ohne Änderung des physischen Zählerstands.
- Persistenter 48-Stunden-Verlauf für Leistung und Intervallverbrauch.
- Installation über das GitHub-Repository, Home-Assistant-Ingress und
  automatische MQTT-Service-Erkennung.
