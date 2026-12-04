import express, { type Express, type ErrorRequestHandler } from "express";
import path from "node:path";
import { readFileSync } from "node:fs";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use((req, res, next) => {
  if (process.env.EMU_REQUIRE_INGRESS === "true") {
    const remote = req.socket.remoteAddress?.replace(/^::ffff:/, "");
    // Home Assistant official Ingress proxy. No public port is exposed by default.
    if (remote !== "172.30.32.2") { res.status(403).json({ error: "Zugriff nur über Home Assistant Ingress." }); return; }
  }
  next();
});
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
// LAN bridge is not a public API: no permissive CORS and no cross-origin writes.
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && process.env.EMU_REQUIRE_INGRESS !== "true" && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    let host: string;
    try { host = new URL(origin).host; } catch { res.sendStatus(403); return; }
    const forwarded = req.get("x-forwarded-host")?.split(",")[0]?.trim();
    if (host !== req.get("host") && host !== forwarded) { res.sendStatus(403); return; }
  }
  next();
});
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

if (process.env.EMU_STATIC_DIR) {
  const publicDir = path.resolve(process.env.EMU_STATIC_DIR);
  app.use(express.static(publicDir, { index: false }));
  app.get("/{*splat}", (req, res) => {
    if (req.path.startsWith("/api/")) { res.sendStatus(404); return; }
    const prefix = process.env.EMU_REQUIRE_INGRESS === "true" ? req.get("x-ingress-path") || "" : "";
    if (prefix && !/^\/api\/hassio_ingress\/[a-zA-Z0-9_-]+$/.test(prefix)) { res.sendStatus(400); return; }
    const html = readFileSync(path.join(publicDir, "index.html"), "utf8");
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(html.replace("<head>", `<head><base href="${prefix || ""}/"><meta name="emu-base" content="${prefix}">`));
  });
}
const handleError: ErrorRequestHandler = (err, req, res, _next) => {
  req.log.warn({ error: err instanceof Error ? err.message : "Unknown" }, "EMU request failed");
  const status = err.status || (err.name === "ZodError" ? 400 : 400);
  res.status(status).json({ error: err.name === "ZodError" ? "Ungültige Eingaben. Bitte Felder prüfen." : err.message || "Anfrage fehlgeschlagen." });
};
app.use(handleError);
export default app;
