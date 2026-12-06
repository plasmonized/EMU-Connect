---
name: EMU product scope
description: User-approved read-only scope, local consumption reset and reference Home Assistant app.
---

The EMU app is for reading meters, not controlling them. The user approved
resetting an app-side kWh consumption counter, not the physical meter's total.
Keep the original total and the resettable consumption as separate HA sensors.

**Why:** The user explicitly clarified "hier will ich ja nur auslesen" and then
selected "App-Verbrauchszähler zurücksetzen" after the distinction was explained.

**How to apply:** Do not introduce meter-register writes, physical resets or
other device control without a new explicit request and documented support.

All physical kWh values must be monotonically increasing across outages,
reconnects and app restarts. The user explicitly rejected `900 → 0 → 903`;
missing or lower samples should produce no value until a valid reading returns.
Provide day/month/year consumption entities per meter as well as the separately
resettable app counter.

**Why:** The user wants to avoid false consumption jumps and manual setup of
daily, monthly and yearly consumption sensors in Home Assistant.

**How to apply:** Persist high-water marks before publishing; never infer an
energy reset from a missing/lower sample. Calendar counters reset only at their
calendar boundaries, and the app counter only after confirmation.

Reuse applicable Home Assistant patterns from the user's existing Blauberg S21
project rather than inventing an unrelated setup:
https://github.com/plasmonized/homeassistant_blauberg_s21_ui

**Why:** The user explicitly identified this as their other project doing the
same HA/MQTT work, but with ventilation control, which is not needed here.

**How to apply:** Use it as the reference for Ingress, MQTT service discovery,
MQTT entity discovery and persistent app configuration; omit ventilation control.

The user wants all MQTT setup directly in the web UI, including credentials,
instead of switching to Home Assistant app options.

**Why:** The user explicitly said "lieber alles direkt in der ui machen" after
having to enter connection settings twice across app options and the UI.

**How to apply:** Keep MQTT setup in one UI flow. Do not require configuring the
password elsewhere; protect stored credentials and never return them in reads.
