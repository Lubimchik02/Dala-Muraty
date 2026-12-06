/*
 * Қауіпсіздік тақырыптары (HTTP headers). Бір жерде сипатталған:
 * server.js осыны қолданады, ал vercel.json-да дәл осы мәндер көшірілген.
 * Өзгертсеңіз — екеуін де жаңартыңыз (tests/ тексереді).
 */
"use strict";

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = {
  "Content-Security-Policy": CSP, // тек өз скриптеріміз; бөтен код енгізуге жол жоқ
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY", // сайтты бөтен бетке кіріктіруге тыйым
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(self)", // микрофон — болашақ дауыс режимі үшін
  "Cross-Origin-Opener-Policy": "same-origin",
};

module.exports = { SECURITY_HEADERS, CSP };
