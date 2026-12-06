/*
 * POST /api/chat — тұлғамен сөйлесу (сұхбат, «Ұстаз» сабағы, «Айтыс»).
 * Vercel-де серверлік функция ретінде, ал компьютерде server.js арқылы жұмыс істейді.
 * API кілті тек серверде сақталады (GEMINI_API_KEY), браузерге ешқашан жіберілмейді.
 *
 * Қорғаныс (lib/security.js):
 *  - тек POST, тек JSON, тек өз сайтымыздан (Origin);
 *  - бір құрылғыдан сұраныс лимиті;
 *  - барлық мәтін тазаланып, ұзындығы шектеледі;
 *  - ИИ жауаптарына қол қойылады — браузерден келген «ИИ сөзі» тексеріледі.
 */
"use strict";

const { buildSystemPrompt, buildDebatePrompt, RESPONSE_SCHEMA } = require("../lib/prompt.js");
const sec = require("../lib/security.js");

const LIMITS = {
  history: 30, // сұхбаттағы хабарлар саны
  userText: 1000, // шәкірттің бір хабары
  modelText: 2000, // ИИ-дің бір жауабы
  totalChars: 30_000, // бүкіл тарих
  memory: 10, // есте сақталған сабақтар
  summary: 300,
  topic: 150,
  transcript: 12,
  reply: 3000,
};
const STARTER = {
  talk: "(Шәкірт сәлем берді.)",
  mentor: "(Шәкірт бүгінгі сабаққа келді. Сәлемдесіп, сабақты баста.)",
};
const SAFE_FALLBACK = "Бұл туралы сөйлеспей-ақ қояйық, шырағым. Басқа бір нәрсе сұрашы.";
const UNVERIFIED = "[…]";

function send(res, status, obj, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body !== undefined) {
    return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body;
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 100_000) throw new Error("too_large");
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

/** Сұхбат тарихы: шәкірт сөзі тазаланады, ИИ сөзі қолтаңба арқылы тексеріледі. */
function cleanHistory(history, personaId) {
  if (!Array.isArray(history)) return [];
  let total = 0;
  const out = [];
  for (const m of history.slice(-LIMITS.history).reverse()) {
    if (!m || (m.role !== "user" && m.role !== "model") || typeof m.text !== "string") continue;
    let text;
    if (m.role === "user") {
      text = sec.cleanText(m.text, LIMITS.userText);
    } else {
      const t = String(m.text).slice(0, LIMITS.modelText);
      text = sec.verify(`chat|${personaId}`, t, m.sig) ? t : UNVERIFIED;
    }
    if (!text) continue;
    total += text.length;
    if (total > LIMITS.totalChars) break;
    out.push({ role: m.role, parts: [{ text }] });
  }
  return out.reverse();
}

/** «Ұстаз» жады: тек сервер қол қойған жазбалар қабылданады. */
function cleanMemory(memory, personaId) {
  if (!Array.isArray(memory)) return [];
  return memory
    .slice(0, LIMITS.memory)
    .filter((m) => m && Number.isInteger(Number(m.day)) && typeof m.summary === "string")
    .filter((m) => sec.verify(`mem|${personaId}|${Number(m.day)}`, m.summary, m.sig))
    .map((m) => ({ day: Number(m.day), summary: sec.cleanLine(m.summary, LIMITS.summary) }));
}

/** «Айтыс» барысы: тек сервер қол қойған сөздер қабылданады. */
function cleanTranscript(transcript) {
  if (!Array.isArray(transcript)) return [];
  return transcript
    .slice(0, LIMITS.transcript)
    .filter((m) => m && typeof m.speaker === "string" && typeof m.text === "string")
    .filter((m) => sec.verify(`deb|${m.speaker}`, m.text, m.sig))
    .map((m) => ({ speaker: m.speaker, text: m.text.slice(0, LIMITS.modelText) }));
}

/* Кілтсіз сынау үшін: MOCK=1 болса, Gemini-ге бармай-ақ жасанды жауап береді. */
function mockReply(mode, contents, studentName) {
  const userTurns = contents.filter((c) => c.role === "user").length;
  if (mode === "mentor") {
    // Ат белгісіз болса — алдымен атын сұрайды, келесі хабарда атын «есте сақтайды».
    if (!studentName && userTurns === 1) {
      return { reply: "(MOCK) Сәлем, шырағым! Атың кім?", source: "", source_type: "none", lesson_complete: false, lesson_summary: "" };
    }
    if (!studentName && userTurns === 2) {
      const name = contents[contents.length - 1].parts[0].text;
      return { reply: `(MOCK) Танысқаныма қуаныштымын, ${name}! Сабақты бастайық.`, source: "", source_type: "none", lesson_complete: false, lesson_summary: "", student_name: name };
    }
    const done = userTurns >= 4;
    return {
      reply: done
        ? "(MOCK) Жарайсың, шырағым! Бүгінгі сабақ осымен бітті. Тапсырманы ұмытпа, ертең жалғастырамыз."
        : `(MOCK) Сабақтың ${userTurns}-қадамы. Ал сен бұл туралы қалай ойлайсың?`,
      source: "Қара сөздер, 7-сөз",
      source_type: "fact",
      lesson_complete: done,
      lesson_summary: done ? "(MOCK) Шәкірт жан құмары туралы жақсы ой айтты." : "",
    };
  }
  return {
    reply: "(MOCK) Е, шырағым, жақсы сұрақ қойдың. Мен бір қара сөзімде жазғандай, адам білуге құмар болып тууы керек. Сен не білгің келеді?",
    source: "Қара сөздер, 7-сөз",
    source_type: "fact",
    lesson_complete: false,
    lesson_summary: "",
  };
}

// Қатысушылардың бір бөлігі кәмелетке толмаған — қауіпті мазмұнды қатаңырақ сүземіз.
const SAFETY = ["HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"].map(
  (category) => ({ category, threshold: "BLOCK_MEDIUM_AND_ABOVE" })
);

const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";
const DEADLINE_MS = 26_000; // Netlify функциясы 30 секундта үзіледі — соған дейін жауап беру керек
let modelCache = null; // { list, at }

/* Қай модельдер? GEMINI_MODEL қойылса — тек сол. Әйтпесе кілтке қолжетімді тізімнен
 * ең жылдамдарын өзіміз таңдаймыз: алдымен «flash-lite», сосын «flash», жаңа нұсқасы бірінші.
 * Google модельдерді жиі ауыстырады — осылай код атау өзгерсе де жұмыс істей береді. */
async function candidateModels(key) {
  if (process.env.GEMINI_MODEL) return [process.env.GEMINI_MODEL];
  if (modelCache && Date.now() - modelCache.at < 6 * 3600e3) return modelCache.list;
  let names = [];
  try {
    const r = await fetch(`${GEMINI_API}/models?pageSize=200`, { headers: { "x-goog-api-key": key } });
    const d = await r.json();
    names = (d.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => m.name.replace("models/", ""));
  } catch {
    /* тізім келмесе — әдепкі модель */
  }
  const ver = (n) => parseFloat((n.match(/^gemini-([\d.]+)/) || [])[1] || 0);
  const score = (n) => (/lite/.test(n) ? 2 : 0) - (/preview/.test(n) ? 1 : 0);
  const good = names
    .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/(image|tts|audio|live|embed|exp|thinking|robotics|computer)/.test(n))
    .sort((a, b) => score(b) - score(a) || ver(b) - ver(a));
  const list = (good.length ? good : ["gemini-3.8-flash"]).slice(0, 3);
  modelCache = { list, at: Date.now() };
  console.log("[chat] models:", list.join(", "));
  return list;
}

function configFor(model, withThinking) {
  const generationConfig = {
    temperature: 0.85,
    maxOutputTokens: 1024,
    responseMimeType: "application/json",
    responseSchema: RESPONSE_SCHEMA,
  };
  if (withThinking) {
    // Ойлануды азайтамыз — жауап тезірек әрі лимит үнемделеді.
    if (/^gemini-2\./.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    else if (/^gemini-3/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: "low" };
  }
  return generationConfig;
}

async function callGemini({ system, contents }) {
  const key = process.env.GEMINI_API_KEY;
  const started = Date.now();
  const models = await candidateModels(key);
  let lastErr = null;
  let data = null;

  // Модельдерді кезекпен көреміз: бос емес (503), табылмады (404) немесе кешікті — келесісіне.
  outer: for (const model of models) {
    for (const withThinking of [true, false]) {
      const left = DEADLINE_MS - (Date.now() - started);
      if (left < 3000) break outer;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), left);
      try {
        const r = await fetch(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: configFor(model, withThinking), safetySettings: SAFETY }),
          signal: ctrl.signal,
        });
        const d = await r.json().catch(() => ({}));
        if (r.ok) { data = d; break outer; }
        const err = new Error(`${model}: ${(d.error && d.error.message) || `HTTP ${r.status}`}`);
        err.status = r.status;
        lastErr = err;
        if (r.status === 429) throw err; // лимит бітті — басқа модель де көмектеспейді
        if (r.status === 400 && /thinking/i.test(err.message) && withThinking) continue; // баптаусыз қайталаймыз
        break; // келесі модель
      } catch (e) {
        if (e.status === 429) throw e;
        lastErr = e;
        break; // кешікті/желі қатесі — келесі модель
      } finally {
        clearTimeout(timer);
      }
    }
  }
  if (!data) throw lastErr || new Error("no_model");
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
  if (!text) {
    // Қауіпсіздік сүзгісі жауапты тоқтатты — тұлға сыпайы бас тартады.
    return { reply: SAFE_FALLBACK, source: "", source_type: "none", lesson_complete: false, lesson_summary: "" };
  }
  try {
    return JSON.parse(text);
  } catch {
    return { reply: text.trim(), source: "", source_type: "none", lesson_complete: false, lesson_summary: "" };
  }
}

/** Жауапты тазалап, қол қойып жібереміз. */
function shape(out, { signContext, isMentor, personaId, lessonDay }) {
  const reply = sec.cleanText(out.reply, LIMITS.reply) || SAFE_FALLBACK;
  const result = {
    reply,
    sig: sec.sign(signContext, reply),
    source: sec.cleanLine(out.source, 200),
    source_type: ["fact", "interpretation", "none"].includes(out.source_type) ? out.source_type : "none",
    lesson_complete: isMentor && out.lesson_complete === true,
    lesson_summary: "",
  };
  // Ұстаз шәкірттің атын білгенде — тек әріптерден тұратын қысқа есім ғана өтеді.
  const name = isMentor ? sec.cleanName(out.student_name) : "";
  if (name) result.student_name = name;
  if (result.lesson_complete) {
    result.lesson_summary = sec.cleanLine(out.lesson_summary, LIMITS.summary);
    result.summary_sig = sec.sign(`mem|${personaId}|${lessonDay}`, result.lesson_summary);
  }
  return result;
}

async function respond(res, { system, contents, mockOut, ...ctx }) {
  if (process.env.MOCK === "1") return send(res, 200, shape(mockOut, ctx));
  if (!process.env.GEMINI_API_KEY) return send(res, 500, { error: "no_api_key" });
  try {
    const out = await callGemini({ system, contents });
    return send(res, 200, shape(out, ctx));
  } catch (e) {
    console.error("[chat] Gemini error:", e.status || "", e.message);
    if (e.status === 429) return send(res, 429, { error: "rate_limit" });
    return send(res, 502, { error: "ai_unavailable" });
  }
}

module.exports = async function handler(req, res) {
  // GET /api/chat — денсаулық тексерісі: сайт ИИ бөлімдерін (айтыс) көрсету керек пе, соны біледі.
  // Құпия ештеңе қайтармайды, Gemini-ге сұраныс жібермейді, лимит жұмсамайды.
  if (req.method === "GET") return send(res, 200, { ok: true, ai: process.env.MOCK === "1" || !!process.env.GEMINI_API_KEY });
  if (req.method !== "POST") return send(res, 405, { error: "method_not_allowed" }, { Allow: "GET, POST" });
  if (!sec.allowedOrigin(req)) return send(res, 403, { error: "forbidden" });
  if (!sec.isJson(req)) return send(res, 415, { error: "json_only" });

  const limit = sec.rateLimit(sec.clientIp(req));
  if (!limit.ok) return send(res, 429, { error: "too_many_requests" }, { "Retry-After": String(limit.retryAfter) });

  let body;
  try {
    body = await readBody(req);
  } catch {
    return send(res, 400, { error: "bad_json" });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: "bad_json" });

  const lang = ["kk", "ru", "en"].includes(body.lang) ? body.lang : "kk";
  const personaId = String(body.personaId || "");

  /* ---- «Айтыс» ---- */
  if (body.mode === "debate") {
    const built = buildDebatePrompt({
      personaId,
      opponentId: String(body.opponentId || ""),
      topic: sec.cleanLine(body.topic, LIMITS.topic),
      lang,
      transcript: cleanTranscript(body.transcript),
      totalTurns: body.totalTurns,
    });
    if (built.error) return send(res, 400, { error: built.error });
    return respond(res, {
      system: built.system,
      contents: built.contents,
      signContext: `deb|${personaId}`,
      isMentor: false,
      mockOut: {
        reply: `(MOCK) ${built.turn}-сөз. Құрметті ${built.opp.short.kk}, «${built.topic}» туралы менің ойым басқашалау. Мен өз еңбегімде жазғандай, адамға ең алдымен білім керек.`,
        source: personaId === "abai" ? "Қара сөздер, 7-сөз" : "",
        source_type: personaId === "abai" ? "fact" : "none",
      },
    });
  }

  /* ---- Сұхбат және «Ұстаз» ---- */
  const mode = body.mode === "mentor" ? "mentor" : "talk";
  const lessonDay = Number(body.lessonDay);
  const studentName = sec.cleanName(body.studentName);
  const built = buildSystemPrompt({
    personaId,
    mode,
    lang,
    studentName,
    lessonDay,
    memory: cleanMemory(body.memory, personaId),
  });
  if (built.error) return send(res, 400, { error: built.error });

  const contents = cleanHistory(body.history, personaId);
  // Gemini-ге сұхбат міндетті түрде шәкірттің хабарынан басталуы керек.
  if (!contents.length || contents[0].role !== "user") {
    contents.unshift({ role: "user", parts: [{ text: STARTER[mode] }] });
  }

  return respond(res, {
    system: built.system,
    contents,
    signContext: `chat|${personaId}`,
    isMentor: mode === "mentor",
    personaId,
    lessonDay,
    mockOut: mockReply(mode, contents, studentName),
  });
};
