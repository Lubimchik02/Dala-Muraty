/*
 * Сұхбаттағы демо-жауаптарды дыбыстау (data.js → personas[*].demo).
 *   node scripts/tts-chat.js            → жоқ файлдарды жасайды
 *   node scripts/tts-chat.js --force    → бәрін қайта жасайды
 * Кілт: .env → ELEVENLABS_API_KEY. Дауыс: scripts/voices.json → elevenlabs.voices[<тұлға id>].
 * Нәтиже: public/audio/chat/<id>.mp3
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
try {
  process.loadEnvFile(path.join(ROOT, ".env"));
} catch {
  /* .env жоқ */
}
const KEY = (process.env.ELEVENLABS_API_KEY || "").trim();
const FORCE = process.argv.includes("--force");
const DATA = require(path.join(ROOT, "public/js/data.js"));
const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, "voices.json"), "utf8")).elevenlabs;
const OUT = path.join(ROOT, "public/audio/chat");

(async () => {
  if (!KEY) throw new Error(".env ішінде ELEVENLABS_API_KEY жоқ");
  fs.mkdirSync(OUT, { recursive: true });
  for (const p of Object.values(DATA.personas)) {
    const items = (p.demo && p.demo.kk) || [];
    const voiceId = CFG.voices[p.id];
    for (const d of items) {
      const file = path.join(OUT, `${d.id}.mp3`);
      if (!FORCE && fs.existsSync(file)) { console.log(`  ${d.id}: бар`); continue; }
      if (!voiceId) throw new Error(`voices.json-да ${p.id} үшін дауыс жоқ`);
      process.stdout.write(`  ${d.id} (${p.id}, ${d.a.length} симв.)… `);
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": KEY, "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify({ text: d.a, model_id: CFG.model, language_code: CFG.language_code }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const buf = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(file, buf);
      console.log(`✓ ${Math.round(buf.length / 1024)} КБ`);
    }
  }
})().catch((e) => {
  console.error("Қате:", e.message);
  process.exit(1);
});
