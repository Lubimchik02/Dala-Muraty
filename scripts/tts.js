/*
 * Әңгімелерді ИИ-мен дыбыстау (бір рет іске қосылады, файлдар сайтта сақталады).
 *
 *   node scripts/tts.js --dry-run        → не дыбысталатынын және символ санын көрсетеді (кілт керек емес)
 *   node scripts/tts.js                  → іріктеуге көрсетілетін сабақтарды (voices.json → showcase) дыбыстайды
 *   node scripts/tts.js --all            → барлық сабақтарды
 *   node scripts/tts.js --only mongol    → тек көрсетілген сабақтарды (үтір арқылы бірнешеуін)
 *   node scripts/tts.js --force          → бар файлдарды қайта жасайды
 *
 * Кілттер .env файлында:  ELEVENLABS_API_KEY=...   немесе   AZURE_SPEECH_KEY=... және AZURE_SPEECH_REGION=...
 * Дауыстар: scripts/voices.json
 * Нәтиже: public/audio/<сабақ>/<қадам>.mp3 және public/audio/manifest.json
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {
  /* .env жоқ — dry-run үшін керек емес */
}

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const FORCE = args.includes("--force");
const ALL = args.includes("--all");
const ONLY_ARG = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;

const COURSE = require(path.join(ROOT, "public/js/course.js"));
const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, "voices.json"), "utf8"));
// Қай сабақтар: --only a,b  →  --all (барлығы)  →  әдепкі: voices.json-дағы showcase (іріктеуге көрсетілетіндер)
const ONLY = ONLY_ARG ? ONLY_ARG.split(",") : ALL ? null : CFG.showcase || null;
const AUDIO_DIR = path.join(ROOT, "public/audio");
const MANIFEST = path.join(AUDIO_DIR, "manifest.json");

/* Әр сабақ: 0 — Ұлағат кіріспесі, 1..N — көріністер, N+1 — Ұлағат қорытындысы.
 * Қадам нөмірі сайттағы ойнатқыштың қадамымен бірдей. */
function segments() {
  const out = [];
  for (const l of COURSE.lessons) {
    if (ONLY && !ONLY.includes(l.id)) continue;
    const strip = (t) => t.replace(/^Ұлағат:\s*/, "");
    if (l.intro) out.push({ id: `${l.id}/0`, voice: "ulagat", text: strip(l.intro) }); // кіріспесі жоқ сабақты дыбыстамаймыз
    l.scenes.forEach((s, i) => out.push({ id: `${l.id}/${i + 1}`, voice: l.narrator, text: `${s.title}. ${s.text}` }));
    out.push({ id: `${l.id}/${l.scenes.length + 1}`, voice: "ulagat", text: strip(l.outro) });
  }
  return out;
}

function pickProvider() {
  const want = CFG.provider;
  if (want === "elevenlabs" && process.env.ELEVENLABS_API_KEY) return "elevenlabs";
  if (want === "azure" && process.env.AZURE_SPEECH_KEY) return "azure";
  if (process.env.ELEVENLABS_API_KEY) return "elevenlabs";
  if (process.env.AZURE_SPEECH_KEY) return "azure";
  return null;
}

async function elevenlabs(seg) {
  const c = CFG.elevenlabs;
  const voiceId = c.voices[seg.voice];
  if (!voiceId || voiceId.startsWith("ПОМЕСТИТЕ")) throw new Error(`voices.json: «${seg.voice}» үшін ElevenLabs voice_id жоқ`);
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text: seg.text, model_id: c.model, language_code: c.language_code }),
  });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return Buffer.from(await r.arrayBuffer());
}

const xml = (s) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);

async function azure(seg) {
  const v = CFG.azure.voices[seg.voice];
  if (!v) throw new Error(`voices.json: «${seg.voice}» үшін Azure дауысы жоқ`);
  const region = process.env.AZURE_SPEECH_REGION;
  if (!region) throw new Error(".env: AZURE_SPEECH_REGION жоқ (мысалы westeurope)");
  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="kk-KZ">` +
    `<voice name="${xml(v.name)}"><prosody pitch="${xml(v.pitch)}" rate="${xml(v.rate)}">${xml(seg.text)}</prosody></voice></speak>`;
  const r = await fetch(`https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3",
      "User-Agent": "ulagat-tts",
    },
    body: ssml,
  });
  if (!r.ok) throw new Error(`Azure ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return Buffer.from(await r.arrayBuffer());
}

async function main() {
  const segs = segments();
  const chars = segs.reduce((n, s) => n + s.text.length, 0);
  console.log(`Сегменттер: ${segs.length}, барлығы ${chars} символ.`);

  if (DRY) {
    const byLesson = {};
    for (const s of segs) {
      const l = s.id.split("/")[0];
      byLesson[l] = (byLesson[l] || 0) + s.text.length;
    }
    for (const [l, n] of Object.entries(byLesson)) console.log(`  ${l}: ${n} символ`);
    const byVoice = {};
    for (const s of segs) byVoice[s.voice] = (byVoice[s.voice] || 0) + 1;
    console.log("Дауыстар:", byVoice);
    return;
  }

  const provider = pickProvider();
  if (!provider) {
    console.error("Кілт жоқ: .env файлына ELEVENLABS_API_KEY немесе AZURE_SPEECH_KEY қосыңыз.");
    process.exit(1);
  }
  console.log(`Сервис: ${provider}`);

  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  let manifest = {};
  try {
    manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  } catch {
    /* жаңа манифест */
  }

  let made = 0;
  for (const seg of segs) {
    const rel = `audio/${seg.id}.mp3`;
    const file = path.join(ROOT, "public", rel);
    if (!FORCE && fs.existsSync(file)) {
      manifest[seg.id] = rel;
      continue;
    }
    process.stdout.write(`  ${seg.id} (${seg.voice}, ${seg.text.length} симв.)… `);
    try {
      const buf = provider === "elevenlabs" ? await elevenlabs(seg) : await azure(seg);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, buf);
      manifest[seg.id] = rel;
      made++;
      console.log(`✓ ${Math.round(buf.length / 1024)} КБ`);
    } catch (e) {
      console.log("✗");
      console.error(`    ${e.message}`);
      if (/401|403|quota|credits/i.test(e.message)) break; // кілт/лимит мәселесі — тоқтаймыз
    }
    fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
  }
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
  console.log(`Дайын: ${made} жаңа файл. Манифест: public/audio/manifest.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
