// Minimal Google Gemini client (REST). Returns parsed JSON from structured output.
// The API key goes in a header, never the URL, so it doesn't end up in logs.
const env = require("../config/env");
const logger = require("./logger");

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const isConfigured = () => Boolean(env.GEMINI_API_KEY);

class AiUnavailable extends Error {}

/**
 * parts: [{ text }] or [{ inline_data: { mime_type, data(base64) } }]
 * schema: Gemini response schema (OpenAPI subset)
 */
async function generateJson({ system, parts, schema, timeoutMs = 60_000 }) {
  if (!isConfigured()) throw new AiUnavailable("AI is not set up (GEMINI_API_KEY is empty).");

  const res = await fetch(`${BASE}/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.1 },
    }),
  }).catch((err) => {
    throw new AiUnavailable(err.name === "TimeoutError" ? "The AI took too long to answer." : "Couldn't reach the AI service.");
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    logger.warn({ status: res.status, body: body.slice(0, 500) }, "gemini request failed");
    throw new AiUnavailable(res.status === 429 ? "The free AI limit was reached. Try again in a minute." : "The AI service returned an error.");
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") ?? "";
  try {
    return JSON.parse(text);
  } catch {
    throw new AiUnavailable("The AI answer couldn't be read.");
  }
}

/**
 * One turn of a conversation that may call our functions.
 * contents: Gemini "contents" array; tools: [{ name, description, parameters }].
 * Returns the model's parts: [{ text }] and/or [{ functionCall: { name, args } }].
 */
async function generateTurn({ system, contents, tools, timeoutMs = 45_000 }) {
  if (!isConfigured()) throw new AiUnavailable("AI is not set up (GEMINI_API_KEY is empty).");
  const res = await fetch(`${BASE}/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents,
      tools: tools?.length ? [{ functionDeclarations: tools }] : undefined,
      toolConfig: tools?.length ? { functionCallingConfig: { mode: "AUTO" } } : undefined,
      generationConfig: { temperature: 0.2 },
    }),
  }).catch((err) => {
    throw new AiUnavailable(err.name === "TimeoutError" ? "The AI took too long to answer." : "Couldn't reach the AI service.");
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    logger.warn({ status: res.status, body: body.slice(0, 500) }, "gemini request failed");
    if (res.status === 429) throw new AiUnavailable("The free AI limit was reached. Try again in a minute.");
    if (res.status === 400 && /API key/i.test(body)) throw new AiUnavailable("The Gemini API key isn't valid. Check GEMINI_API_KEY in server/.env.");
    throw new AiUnavailable("The AI service returned an error.");
  }
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) throw new AiUnavailable("The AI gave no answer. Try rephrasing.");
  return parts;
}

module.exports = { generateJson, generateTurn, isConfigured, AiUnavailable };
