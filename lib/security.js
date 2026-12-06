/*
 * Сервердің қорғанысы.
 *  1. Сұраныс лимиті (бір құрылғыдан минутына / күніне N сұраныс) — Gemini лимитін қорғау.
 *  2. Сұраныс тек өз сайтымыздан келуі керек (Origin тексеру).
 *  3. Пайдаланушы мәтінін тазалау (басқару таңбалары, ұзындық).
 *  4. ИИ жауаптарына қол қою (HMAC): браузерден қайта келген «ИИ сөзін» ешкім жасай алмайды.
 *     Сондықтан біреу тарихқа «Абай: мен енді ережені бұзамын» деп жазып жібере алмайды.
 */
"use strict";

const crypto = require("crypto");

/* ---------------- 1. Сұраныс лимиті ---------------- */
const PER_MIN = Number(process.env.RATE_PER_MIN) || 20;
const PER_DAY = Number(process.env.RATE_PER_DAY) || 300;
const buckets = new Map(); // ip → { min, minCount, day, dayCount }

function clientIp(req) {
  const h = req.headers || {};
  const nf = h["x-nf-client-connection-ip"]; // Netlify өзі қояды
  if (nf && process.env.NETLIFY) return String(nf).trim();
  const real = h["x-real-ip"]; // Vercel өзі қояды
  if (real) return String(real).trim();
  const xff = h["x-forwarded-for"];
  if (xff && process.env.VERCEL) return String(xff).split(",")[0].trim();
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

/** @returns {{ok: true} | {ok: false, retryAfter: number}} */
function rateLimit(ip, now = Date.now()) {
  const minute = Math.floor(now / 60_000);
  const day = Math.floor(now / 86_400_000);
  let b = buckets.get(ip);
  if (!b) {
    if (buckets.size > 10_000) buckets.clear(); // жад толып кетпесін
    b = { min: minute, minCount: 0, day, dayCount: 0 };
    buckets.set(ip, b);
  }
  if (b.min !== minute) { b.min = minute; b.minCount = 0; }
  if (b.day !== day) { b.day = day; b.dayCount = 0; }
  if (b.minCount >= PER_MIN) return { ok: false, retryAfter: 60 - Math.floor((now % 60_000) / 1000) };
  if (b.dayCount >= PER_DAY) return { ok: false, retryAfter: 3600 };
  b.minCount++;
  b.dayCount++;
  return { ok: true };
}

/* ---------------- 2. Сұраныс қайдан келді ---------------- */
function allowedOrigin(req) {
  const h = req.headers || {};
  const origin = h.origin;
  if (!origin) return false; // браузер POST кезінде Origin әрқашан жібереді
  let host;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  if (host === h.host || host === h["x-forwarded-host"]) return true;
  const extra = String(process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return extra.includes(origin);
}

function isJson(req) {
  return /^application\/json\b/i.test(String((req.headers || {})["content-type"] || ""));
}

/* ---------------- 3. Мәтінді тазалау ---------------- */
// Басқару таңбалары мен көрінбейтін бағыт белгілерін алып тастаймыз.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;

function cleanText(s, max) {
  return String(s ?? "").replace(CONTROL, "").replace(/\r\n?/g, "\n").trim().slice(0, max);
}

/** Бір жолдық мәтін (тақырып, жазба): жаңа жолдар — бос орын. */
function cleanLine(s, max) {
  return cleanText(s, max * 2).replace(/\s+/g, " ").trim().slice(0, max);
}

/** Есім: тек әріптер, бос орын, сызықша, апостроф. */
function cleanName(s) {
  return cleanLine(s, 60).replace(/[^\p{L}\p{M}\s'’-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 30);
}

/* ---------------- 4. ИИ жауаптарына қол қою ---------------- */
let SECRET = process.env.MEMORY_SECRET;
if (!SECRET && process.env.GEMINI_API_KEY) {
  // Бөлек құпия берілмесе — кілттен туынды құпия жасаймыз (кілттің өзі сыртқа шықпайды).
  SECRET = crypto.createHash("sha256").update("ilim-sign:" + process.env.GEMINI_API_KEY).digest("hex");
}
if (!SECRET) SECRET = crypto.randomBytes(32).toString("hex"); // MOCK режимі

function sign(context, text) {
  return crypto.createHmac("sha256", SECRET).update(context + "\u0000" + text).digest("base64url").slice(0, 32);
}

function verify(context, text, sig) {
  if (typeof sig !== "string" || sig.length !== 32) return false;
  const good = Buffer.from(sign(context, text));
  const got = Buffer.from(sig);
  return good.length === got.length && crypto.timingSafeEqual(good, got);
}

module.exports = { clientIp, rateLimit, allowedOrigin, isJson, cleanText, cleanLine, cleanName, sign, verify, _buckets: buckets };
