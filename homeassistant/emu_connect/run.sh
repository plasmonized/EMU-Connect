#!/usr/bin/with-contenv bashio
set -e

# Adapted to read-only EMU meters from the user's Blauberg S21 app's
# Supervisor/MQTT startup pattern. No HA token, control engine or PostgreSQL.
export EMU_MQTT_HOST="$(bashio::config 'mqtt_host')"
export EMU_MQTT_PORT="$(bashio::config 'mqtt_port')"
export EMU_MQTT_USER="$(bashio::config 'mqtt_user')"
export EMU_MQTT_PASSWORD="$(bashio::config 'mqtt_password')"

if [ -z "$EMU_MQTT_HOST" ] && bashio::services.available "mqtt" 2>/dev/null; then
  bashio::log.info "MQTT-Service automatisch erkannt."
  export EMU_MQTT_HOST="$(bashio::services mqtt host)"
  export EMU_MQTT_PORT="$(bashio::services mqtt port)"
  export EMU_MQTT_USER="$(bashio::services mqtt username)"
  export EMU_MQTT_PASSWORD="$(bashio::services mqtt password)"
fi

export NODE_ENV=production
export PORT=8099
export EMU_DATA_DIR=/data
export EMU_STATIC_DIR=/app/public
export EMU_REQUIRE_INGRESS=true
cd /app
bashio::log.info "Starte EMU Connect – ausschließlich lesender Modbus-Zugriff."
exec node dist/index.mjs
