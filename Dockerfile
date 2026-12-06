# Supervisor discovers config.yaml at the repository root. Its build context
# therefore contains the complete workspace, not just a prebuilt app folder.
FROM node:24-bookworm-slim AS builder
WORKDIR /source
RUN corepack enable && corepack prepare pnpm@10.26.1 --activate
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm run typecheck \
    && node scripts/test-energy-accounting.mjs \
    && node scripts/test-meter-history.mjs \
    && node scripts/test-modbus.mjs \
    && node --test scripts/test-homeassistant-config.mjs \
    && node scripts/package-homeassistant.mjs

# Multi-architecture base: works on amd64 and aarch64 without cross-compilation.
FROM ghcr.io/home-assistant/base:3.24
ARG BUILD_ARCH
ARG BUILD_VERSION=dev
LABEL io.hass.name="EMU Connect" \
      io.hass.description="Read-only EMU Professional Modbus TCP and MQTT bridge" \
      io.hass.type="app" \
      io.hass.arch="${BUILD_ARCH}" \
      io.hass.version="${BUILD_VERSION}"
RUN apk add --no-cache nodejs \
    && node -e "if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Node.js 24+ erforderlich')"
WORKDIR /app
COPY --from=builder /source/generated-artifacts/homeassistant/emu_connect/dist/ ./dist/
COPY --from=builder /source/generated-artifacts/homeassistant/emu_connect/public/ ./public/
COPY homeassistant/emu_connect/run.sh /run.sh
RUN chmod a+x /run.sh
ENV NODE_ENV=production
EXPOSE 8099
CMD ["/run.sh"]
