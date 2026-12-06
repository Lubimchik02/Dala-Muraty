/*
 * Netlify Function: /api/chat → api/chat.js
 * api/chat.js Node (req, res) стилінде жазылған (компьютер мен Vercel үшін).
 * Мұнда Netlify-дің event-ін соған ұқсас req/res-ке айналдырамыз — бүкіл қорғаныс өзгеріссіз қалады.
 * Кілттер: Netlify → Site configuration → Environment variables (GEMINI_API_KEY т.б.).
 */
"use strict";

const chat = require("../../api/chat.js");

exports.handler = async (event) => {
  const raw = event.body ? (event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body) : "";
  if (raw.length > 100_000) {
    return { statusCode: 413, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "too_large" }) };
  }

  const headers = {};
  for (const [k, v] of Object.entries(event.headers || {})) headers[k.toLowerCase()] = v;

  const req = {
    method: event.httpMethod,
    url: "/api/chat" + (event.rawQuery ? "?" + event.rawQuery : ""),
    headers,
    body: raw, // api/chat.js жолды өзі JSON-ға айналдырады
    socket: { remoteAddress: headers["x-nf-client-connection-ip"] || "unknown" },
  };

  return new Promise((resolve) => {
    const out = { statusCode: 200, headers: {} };
    const res = {
      set statusCode(v) { out.statusCode = v; },
      get statusCode() { return out.statusCode; },
      setHeader(k, v) { out.headers[k] = String(v); },
      end(body) { resolve({ ...out, body: body ? String(body) : "" }); },
    };
    Promise.resolve(chat(req, res)).catch((e) => {
      console.error("[netlify chat]", e);
      resolve({ statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "server_error" }) });
    });
  });
};
