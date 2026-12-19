// Netlify function: /.netlify/functions/analyze  (POST = analyse, GET = health). Zero npm dependencies.
import { analyzeCore, healthInfo, CORS } from "../../api/analyzeCore.js";

export const handler = async (event) => {
  const H = { ...CORS, "Content-Type": "application/json" };
  const key = process.env.GEMINI_API_KEY;
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: H, body: "" };
  if (event.httpMethod === "GET") return { statusCode: 200, headers: H, body: JSON.stringify(healthInfo(key)) };
  if (event.httpMethod !== "POST") return { statusCode: 400, headers: H, body: JSON.stringify({ error: "bad_request", detail: "Use POST." }) };
  let input = null;
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
    input = JSON.parse(raw);
  } catch (_) {
    return { statusCode: 400, headers: H, body: JSON.stringify({ error: "bad_request", detail: "Body is not valid JSON." }) };
  }
  const r = await analyzeCore(input, key);
  return { statusCode: r.status, headers: H, body: JSON.stringify(r.body) };
};
