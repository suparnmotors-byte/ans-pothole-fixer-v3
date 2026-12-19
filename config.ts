// API endpoint selection. CHANGE THE SITE NAME HERE if your Netlify site is not "auto-pothole-fixer":
export const NETLIFY_SITE = "https://auto-pothole-fixer.netlify.app";
const NETLIFY_PATH = "/.netlify/functions/analyze";
const EXPRESS_ANALYZE = "/api/analyze";
const EXPRESS_HEALTH = "/api/health";

export interface Endpoints { analyze: string; health: string; label: string }

export function getEndpoints(): Endpoints {
  const env: any = (import.meta as any).env || {};
  const w: any = typeof window !== "undefined" ? window : {};
  const host: string = (w.location && w.location.hostname) || "";
  const isNative = !!(w.Capacitor && w.Capacitor.isNativePlatform && w.Capacitor.isNativePlatform()) || (w.location && w.location.protocol === "capacitor:");
  // 1) explicit override
  if (env.VITE_API_BASE) { const b = String(env.VITE_API_BASE).replace(/\/$/, ""); return { analyze: b + NETLIFY_PATH, health: b + NETLIFY_PATH, label: b }; }
  // 2) APK / native wrapper -> always the deployed Netlify site
  if (isNative) return { analyze: NETLIFY_SITE + NETLIFY_PATH, health: NETLIFY_SITE + NETLIFY_PATH, label: NETLIFY_SITE };
  // 3) served from Netlify
  if (host.endsWith(".netlify.app")) return { analyze: NETLIFY_PATH, health: NETLIFY_PATH, label: "netlify" };
  // 4) AI Studio preview / localhost / Cloud Run style hosts -> Express server
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".run.app") || host.endsWith(".googleusercontent.com") || host.endsWith(".aistudio.google.com") || host.endsWith(".usercontent.goog"))
    return { analyze: EXPRESS_ANALYZE, health: EXPRESS_HEALTH, label: "express" };
  // 5) any other host (file://, custom) -> Netlify site
  return { analyze: NETLIFY_SITE + NETLIFY_PATH, health: NETLIFY_SITE + NETLIFY_PATH, label: NETLIFY_SITE };
}
