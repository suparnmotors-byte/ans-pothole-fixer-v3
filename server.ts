// Express server for AI Studio preview / local dev / any Node host.
// POST /api/analyze, GET /api/health. Key comes from process.env.GEMINI_API_KEY only.
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
// @ts-ignore shared plain-JS module
import { analyzeCore, healthInfo, CORS } from "./api/analyzeCore.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use((req, res, next) => {
  for (const [k, v] of Object.entries(CORS as Record<string, string>)) res.setHeader(k, v);
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  next();
});
app.use(express.json({ limit: "8mb" }));

app.get("/api/health", (_req, res) => { res.json(healthInfo(process.env.GEMINI_API_KEY)); });
app.post("/api/analyze", async (req, res) => {
  const r = await analyzeCore(req.body, process.env.GEMINI_API_KEY);
  res.status(r.status).json(r.body);
});
app.use("/api", (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!err) return next();
  res.status(400).json({ error: "bad_request", detail: String(err && err.message) });
});

async function start() {
  const port = Number(process.env.PORT) || 3000;
  if (process.env.NODE_ENV !== "production") {
    const { createServer } = await import("vite");
    const vite = await createServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const dist = path.join(__dirname, "dist");
    app.use(express.static(dist));
    app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
  }
  app.listen(port, "0.0.0.0", () => console.log("Auto-Pothole Fixer on http://localhost:" + port));
}
start();
