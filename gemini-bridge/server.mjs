// Gemini bridge: receives a question from the page (or any client), forwards it
// to the Gemini API, and returns Gemini's answer as JSON.
//
// Run:   GEMINI_API_KEY=... node gemini-bridge/server.mjs
// Open:  http://localhost:8787
//
// No dependencies (Node 18+). The API key stays on the server; the browser
// only ever talks to /api/ask.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8787;
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const BASE_URL = (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com").replace(/\/$/, "");
const MAX_QUESTION_CHARS = 8000;

export async function askGemini(question, { apiKey = process.env.GEMINI_API_KEY, fetchImpl = fetch } = {}) {
  if (!apiKey) throw new HttpError(500, "GEMINI_API_KEY is not set on the server.");
  const url = `${BASE_URL}/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: question }] }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new HttpError(res.status >= 500 ? 502 : 400, data?.error?.message || `Gemini returned HTTP ${res.status}`);
  }
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const answer = parts.map((p) => p.text ?? "").join("").trim();
  if (!answer) {
    const reason = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || "no text returned";
    throw new HttpError(502, `Gemini gave no answer (${reason}).`);
  }
  return { answer, model: MODEL };
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, "Request body too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createAppServer() {
  return createServer(async (req, res) => {
    try {
      if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
        const html = await readFile(join(here, "index.html"));
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(html);
      }
      if (req.method === "POST" && req.url === "/api/ask") {
        let payload;
        try {
          payload = JSON.parse(await readBody(req));
        } catch (err) {
          if (err instanceof HttpError) throw err;
          throw new HttpError(400, "Body must be JSON: {\"question\": \"...\"}.");
        }
        const question = typeof payload.question === "string" ? payload.question.trim() : "";
        if (!question) throw new HttpError(400, "Question is empty.");
        if (question.length > MAX_QUESTION_CHARS) throw new HttpError(400, `Question is longer than ${MAX_QUESTION_CHARS} characters.`);
        return sendJson(res, 200, await askGemini(question));
      }
      sendJson(res, 404, { error: "Not found." });
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      sendJson(res, status, { error: err.message || "Unexpected error." });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createAppServer().listen(PORT, () => {
    console.log(`Gemini bridge on http://localhost:${PORT} (model: ${MODEL})`);
  });
}
