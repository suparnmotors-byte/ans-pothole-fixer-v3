// Shared Gemini logic. Used by server.ts (Express) AND netlify/functions/analyze.js.
// Zero dependencies: only the built-in fetch. The API key is passed in by the caller from process.env.
export const MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-flash-latest"];
export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS"
};
const DEADLINE_MS = 9000;
const MIN_LEFT_MS = 1500;
const WAITS = [400, 800, 1200];
let lastGood = null; // model that worked last time; tried first next time

const SYSTEM_PROMPT =
  "You are a road-inspection assistant for Indian roads. Look carefully at THIS photo only and report exactly what is visible. Never guess typical values. If the photo does not show a road surface, set is_road_surface=false. If water is inside the hole set water_present=true and surface_condition=waterlogged; if mud set mud_present=true; report plastic/polythene and garbage if visible. A speed breaker is NOT a pothole. Answer only with the JSON, be brief.";

const B = { type: "BOOLEAN" };
const NUM = { type: "NUMBER", nullable: true };
const SCHEMA = {
  type: "OBJECT",
  properties: {
    is_road_surface: B,
    photo_quality: { type: "STRING", enum: ["clear", "unclear"] },
    what_is_seen: { type: "STRING" },
    category: { type: "STRING", enum: ["pothole", "speed_breaker", "garbage_dump", "mud_patch", "plastic_waste", "waterlogged_pothole", "crack_only", "smooth_road", "not_a_road"] },
    is_real_pothole: B,
    confidence: { type: "INTEGER" },
    surface_condition: { type: "STRING", enum: ["dry", "wet", "muddy", "waterlogged"] },
    water_present: B,
    mud_present: B,
    polythene_or_plastic_present: B,
    garbage_present: B,
    road_type: { type: "STRING", enum: ["highway", "local_road", "unknown"] },
    whole_road_damaged: B,
    estimated_length_cm: NUM,
    estimated_width_cm: NUM,
    estimated_depth_cm: NUM,
    shape: { type: "STRING", nullable: true },
    severity: { type: "STRING", enum: ["none", "minor", "major", "critical"] },
    reason_en: { type: "STRING" },
    reason_hi: { type: "STRING" }
  },
  required: ["is_road_surface", "photo_quality", "what_is_seen", "category", "is_real_pothole", "confidence", "surface_condition", "water_present", "mud_present", "polythene_or_plastic_present", "garbage_present", "road_type", "whole_road_damaged", "severity", "reason_en", "reason_hi"]
};

const HINT = "Return ONE JSON object with exactly these keys: is_road_surface(bool), photo_quality(clear|unclear), what_is_seen(string), category(pothole|speed_breaker|garbage_dump|mud_patch|plastic_waste|waterlogged_pothole|crack_only|smooth_road|not_a_road), is_real_pothole(bool), confidence(0-100 integer), surface_condition(dry|wet|muddy|waterlogged), water_present(bool), mud_present(bool), polythene_or_plastic_present(bool), garbage_present(bool), road_type(highway|local_road|unknown), whole_road_damaged(bool), estimated_length_cm(number|null), estimated_width_cm(number|null), estimated_depth_cm(number|null), shape(regular|irregular|null), severity(none|minor|major|critical), reason_en(string), reason_hi(string, Devanagari).";
export function getModels() { return MODELS.slice(); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const err = (status, error, detail) => ({ status, body: { error, detail } });

function parseJsonText(text) {
  const clean = String(text || "").replace(/```json|```/gi, "").trim();
  try { return JSON.parse(clean); } catch (_) {}
  const a = clean.indexOf("{"), b = clean.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(clean.slice(a, b + 1)); } catch (_) {} }
  return null;
}

export function healthInfo(apiKey) {
  return { ok: true, hasKey: !!apiKey, models: getModels() };
}

// Returns { status, body }. Never throws.
export async function analyzeCore(input, apiKey) {
  try {
    if (!apiKey) return err(500, "missing_key", "GEMINI_API_KEY is not set on the server.");
    const imageBase64 = input && input.imageBase64;
    const mimeType = (input && input.mimeType) || "image/jpeg";
    const lang = input && input.lang === "hi" ? "hi" : "en";
    if (typeof imageBase64 !== "string" || imageBase64.length < 100 || !/^image\//.test(mimeType)) {
      return err(400, "bad_request", "imageBase64 (string) and an image/* mimeType are required.");
    }
    const t0 = Date.now();
    const left = () => DEADLINE_MS - (Date.now() - t0);
    const order = lastGood ? [lastGood, ...MODELS.filter((m) => m !== lastGood)] : MODELS.slice();
    const tried = [];
    let timedOut = false;

    outer: for (const model of order) {
      let useThinking = true, useSchema = true;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (left() < MIN_LEFT_MS) { timedOut = true; break outer; }
        const gen = { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: 900 };
        if (useSchema) gen.responseSchema = SCHEMA;
        if (useThinking) gen.thinkingConfig = { thinkingBudget: 0 };
        const payload = {
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [
            { inlineData: { mimeType, data: imageBase64 } },
            { text: "Inspect this photo. Write reason_en in English and reason_hi in Hindi (Devanagari). UI language: " + lang + (useSchema ? "" : " " + HINT) }
          ] }],
          generationConfig: gen
        };
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), Math.max(300, left() - 150));
        let status = 0, text = "";
        try {
          const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify(payload),
            signal: ctrl.signal
          });
          status = res.status;
          text = await res.text();
        } catch (e) {
          clearTimeout(timer);
          if (e && e.name === "AbortError") { tried.push(model + ":timeout"); timedOut = true; break outer; }
          tried.push(model + ":network(" + (e && e.message) + ")");
          status = 0;
        }
        clearTimeout(timer);

        if (status === 200) {
          let data = null;
          try { data = JSON.parse(text); } catch (_) {}
          const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
          const out = parts ? parseJsonText(parts.map((p) => p.text || "").join("")) : null;
          if (out && typeof out === "object" && typeof out.category === "string") {
            lastGood = model;
            out.model_used = model;
            return { status: 200, body: out };
          }
          tried.push(model + ":200(unreadable)");
          break; // next model
        }
        if (status !== 0) {
          let msg = "";
          try { msg = JSON.parse(text).error.message || ""; } catch (_) { msg = text.slice(0, 160); }
          tried.push(model + ":" + status + (msg ? "(" + msg.slice(0, 140) + ")" : ""));
          if (status === 400 && /API key/i.test(msg)) break;
          if (status === 400 && useThinking) { useThinking = false; continue; }
          if (status === 400 && useSchema) { useSchema = false; continue; }
          if (status === 404) { if (lastGood === model) lastGood = null; break; }
          if (status === 400 || status === 401 || status === 403) break;
        }
        // retryable: 0 (network), 429, 500, 503 and other 5xx
        if (attempt < 3) {
          if (left() < WAITS[attempt] + MIN_LEFT_MS) { timedOut = true; break outer; }
          await sleep(WAITS[attempt]);
        }
      }
    }
    const detail = "Models tried: " + (tried.join("; ") || "none");
    if (timedOut) return err(504, "timeout", detail);
    const busy = tried.length > 0 && tried.every((s) => /:(429|500|503|5\d\d|network)/.test(s));
    if (busy) return err(503, "busy", detail);
    return err(502, "gemini_api_error", detail);
  } catch (e) {
    return err(502, "gemini_api_error", "Unexpected: " + (e && e.message));
  }
}
