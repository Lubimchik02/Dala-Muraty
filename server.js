/*
 * Компьютерде іске қосу үшін шағын сервер (қосымша кітапхана қажет емес).
 *   npm start      → http://localhost:3000  (Gemini)
 *   npm run mock   → ИИ-сіз сынақ режимі
 * .env файлынан GEMINI_API_KEY оқиды. Vercel-де бұл файл қолданылмайды (vercel.json қараңыз).
 * Сыртқа ТЕК public/ папкасы беріледі; .env, lib/, api/ және т.б. жабық.
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

try {
  process.loadEnvFile(path.join(__dirname, ".env"));
} catch {
  /* .env жоқ болса — жүйелік айнымалылар қолданылады */
}

const chat = require("./api/chat.js");
const { SECURITY_HEADERS } = require("./lib/headers.js");

const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

function notFound(res) {
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end("Not found");
}

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);

  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    return notFound(res);
  }
  if (url.pathname === "/api/chat") return chat(req, res);
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    return res.end();
  }

  let p;
  try {
    p = decodeURIComponent(url.pathname);
  } catch {
    return notFound(res);
  }
  if (p.endsWith("/")) p += "index.html";
  const file = path.resolve(PUBLIC_DIR, "." + p);
  // public/ папкасынан тыс шығуға (../) және жасырын файлдарға (.env) жол жоқ
  if (!file.startsWith(PUBLIC_DIR + path.sep) || p.split("/").some((seg) => seg.startsWith("."))) {
    return notFound(res);
  }
  fs.readFile(file, (err, buf) => {
    if (err) return notFound(res);
    res.setHeader("Content-Type", TYPES[path.extname(file).toLowerCase()] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-cache"); // өзгерістер бірден көрінсін
    res.end(req.method === "HEAD" ? undefined : buf);
  });
});

server.listen(PORT, () => {
  const mode = process.env.MOCK === "1" ? "MOCK (ИИ-сіз сынақ)" : process.env.GEMINI_API_KEY ? "Gemini" : "КІЛТ ЖОҚ — .env файлын толтырыңыз";
  console.log(`Тұлғамен сөйлесу → http://localhost:${PORT}  [${mode}]`);
});
