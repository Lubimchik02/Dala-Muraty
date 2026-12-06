/*
 * «Тұлғамен сөйлесу» — браузердегі қосымша.
 * Беттер (hash-маршруттар):
 *   #/                     — ғасырлар лентасы
 *   #/p/:id                — тұлғамен еркін сұхбат
 *   #/p/:id/mentor         — «Ұстаз» курсы және прогресс
 *   #/p/:id/lesson/:day    — күндік сабақ
 * Прогресс пен сұхбаттар браузер жадында (localStorage) сақталады.
 */
(function () {
  "use strict";

  const D = window.TULGA_DATA;
  const C = window.ULAGAT_COURSE; // ҰБТ курсы: тақырыптар картасы мен әңгімелер
  // Ашық сабақтар: course.js → demo (іріктеуге дайын). demo = null болса — барлығы.
  const LESSONS = C.lessons.filter((l) => !C.demo || C.demo.includes(l.id));
  const Q = window.ULAGAT_QUIZ || {}; // ҰБТ форматындағы тесттер (options[0] — дұрыс жауап)
  const KEY = "tulga.v1";
  const app = document.getElementById("app");
  let apiAvailable = true; // төменде тексеріледі: сервер жоқ болса — false

  /* ---------------- Күй (state) ---------------- */
  // course: { [lessonId]: { step, done } } — әңгімелер бойынша прогресс
  // tests: { [lessonId]: { best, last, total } } — тест нәтижелері
  const defaults = () => ({ name: "", avatar: "", lang: "kk", demo: false, chats: {}, lessons: {}, progress: {}, course: {}, tests: {} });
  let state = (() => {
    try {
      return Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || "{}"));
    } catch {
      return defaults();
    }
  })();
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* жеке режимде жад болмауы мүмкін — қосымша жұмысын жалғастырады */
    }
  }

  const t = (k) => (D.ui[state.lang] || D.ui.kk)[k] ?? D.ui.kk[k];
  const L = (o) => (o ? o[state.lang] || o.kk : "");

  const ERR = {
    kk: {
      no_api_key: "Сервердің ИИ кілті қойылмаған (.env файлындағы GEMINI_API_KEY).",
      rate_limit: "Тұлғалар сәл демалып алсын — бір минуттан кейін қайталаңыз (тегін лимит бітті).",
      too_many_requests: "Тым жиі жазып жатырсың — бір минут күте тұр, сосын жалғастырайық.",
      forbidden: "Бұл сұраныс рұқсат етілмеген. Бетті жаңартып көріңіз.",
    },
    ru: {
      no_api_key: "На сервере не задан ключ ИИ (GEMINI_API_KEY в файле .env).",
      rate_limit: "Пусть личности немного отдохнут — повторите через минуту (закончился бесплатный лимит).",
      too_many_requests: "Слишком много сообщений подряд — подожди минуту и продолжим.",
      forbidden: "Этот запрос не разрешён. Попробуйте обновить страницу.",
    },
  };

  /* ---------------- Көмекші функциялар ---------------- */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "style") el.style.cssText = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  function today(offset = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // Тұлғаның фотосы: img/people/<id>.jpg. Файл жоқ болса — әріп (монограмма) қалады.
  const monogram = (p, size) => {
    const el = h("span", { class: `monogram ${size || ""}`, style: `--pc:${p.color}`, "aria-hidden": "true", text: p.monogram });
    const img = h("img", { src: p.photo || `img/people/${p.id}.jpg`, alt: "" });
    img.addEventListener("load", () => { el.textContent = ""; el.classList.add("has-photo"); el.append(img); });
    return el;
  };

  /* ---------------- Прогресс ---------------- */
  function progressOf(pid) {
    state.progress[pid] = state.progress[pid] || { done: {} };
    return state.progress[pid];
  }
  function lessonStatus(pid, day) {
    const done = progressOf(pid).done;
    if (done[day]) return "done";
    if (day === 1) return "open";
    const prev = done[day - 1];
    if (!prev) return "locked";
    return state.demo || prev.date < today() ? "open" : "tomorrow";
  }
  function streak() {
    const dates = new Set();
    Object.values(state.progress).forEach((p) => Object.values(p.done || {}).forEach((d) => dates.add(d.date)));
    let n = 0;
    let i = dates.has(today()) ? 0 : -1;
    while (dates.has(today(i))) {
      n++;
      i--;
    }
    return n;
  }
  function totalDone() {
    return Object.values(state.progress).reduce((s, p) => s + Object.keys(p.done || {}).length, 0);
  }
  function level() {
    const n = totalDone() + Object.values(state.course).filter((c) => c && c.done).length;
    return t("level")[n < 2 ? 0 : n < 5 ? 1 : 2];
  }

  /* ---------------- Беттер ---------------- */
  /* ---------------- ҰБТ курсы ---------------- */
  const narratorOf = (lesson) => {
    const n = C.narrators[lesson.narrator];
    return { ...n, id: lesson.narrator };
  };
  const lessonState = (id) => state.course[id] || { step: 0, done: false };

  /* ---------------- Дыбыстау (аудиокітап режимі) ----------------
   * audio/manifest.json — scripts/tts.js жасаған файлдар тізімі: { "mongol/2": "audio/mongol/2.mp3" }.
   * «Тыңдау» басылса — тыңдау режимі қосылады: көрініс біткенде келесісіне өзі өтіп, ойната береді. */
  let audioManifest = {};
  const player = new Audio();
  player.preload = "auto";
  let listening = false;
  let openLesson = null; // сабақ жаңа ашылғанда дауыс өзі қосылады
  fetch("audio/manifest.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : {}))
    .then((m) => {
      audioManifest = m && typeof m === "object" ? m : {};
      if (location.hash.startsWith("#/lesson/")) route();
    })
    .catch(() => {});

  function stopAudio() {
    listening = false;
    player.pause();
  }
  function playSegment(url) {
    if (!player.src.endsWith(url)) player.src = url;
    player.play().catch(() => {
      listening = false; // браузер автоойнатуды бұғаттаса
      if (location.hash.startsWith("#/lesson/")) route();
    });
  }
  const stepsOf = (lesson) => lesson.scenes.length + 2; // кіріспе + көріністер + қорытынды
  const minutesOf = (lesson) => Math.max(1, Math.round(lesson.scenes.reduce((n, s) => n + s.text.split(/\s+/).length, 0) / 110));

  /* ---------------- ҰБТ курсы: 55 сабақ, 7 бөлім ----------------
   * 1 ҰБТ тақырыбы = 1 сабақ. Тақырыпқа әңгіме дайын болса — сол әңгімеге сілтеме. */
  const lessonFor = (n) => LESSONS.find((l) => l.ubtTopics.includes(n));
  // Демо-нұсқа: тек дайын сабақтар және солар бар бөлім(дер) ғана көрсетіледі.
  const topicsOf = (m) => (C.demo ? m.topics.filter(([n]) => lessonFor(n)) : m.topics);
  const MAP = C.demo ? C.map.filter((m) => topicsOf(m).length) : C.map;
  const allTopics = MAP.flatMap((m) => topicsOf(m).map(([n]) => n));
  const topicDone = (n) => { const l = lessonFor(n); return !!(l && lessonState(l.id).done); };
  const secOfLesson = (l) => (C.map.find((m) => m.topics.some(([n]) => n === l.ubtTopics[0])) || C.map[1]).id;
  const nextLesson = () =>
    LESSONS.find((l) => lessonState(l.id).step > 0 && !lessonState(l.id).done) ||
    LESSONS.find((l) => !lessonState(l.id).done) ||
    LESSONS[0];
  const countQuestions = () => Object.entries(Q).filter(([id]) => LESSONS.some((l) => l.id === id)).map(([, d]) => d).reduce((n, d) => n + d.questions.length + (d.context ? d.context.questions.length : 0), 0);
  // Орыс тілінде санға қарай жалғау: 1 урок, 2 урока, 5 уроков.
  const RU_FORMS = {
    lessonWord: ["урок", "урока", "уроков"],
    statSections: ["раздел", "раздела", "разделов"],
    statHours: ["час", "часа", "часов"],
    statQuestions: ["вопрос ЕНТ", "вопроса ЕНТ", "вопросов ЕНТ"],
  };
  const tn = (n, key) => {
    const f = state.lang === "ru" && RU_FORMS[key];
    if (!f) return t(key);
    const a = n % 100, b = n % 10;
    return f[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b >= 2 && b <= 4 ? 1 : 2];
  };
  const progressBar = (pct) => h("span", { class: "bar" }, h("i", { style: "width:" + pct + "%" }));

  /* «ҰБТ-ға дайындық»: жоспар + 7 бөлім карточкасы (тақырыптар — бөлімнің ішінде) */
  function renderHome() {
    const next = nextLesson();
    const started = LESSONS.some((l) => state.course[l.id]);
    const readyN = allTopics.filter(lessonFor).length;
    const doneN = allTopics.filter(topicDone).length;
    const hours = Math.max(1, Math.round((allTopics.length * 10) / 60)); // ~5 мин әңгіме + ~5 мин тест

    const cards = MAP.map((m) => {
      const tp = topicsOf(m);
      const ready = tp.filter(([n]) => lessonFor(n)).length;
      const done = tp.filter(([n]) => topicDone(n)).length;
      return h("a", { class: "sec-card " + (ready ? "" : "soon"), href: "#/ubt/" + m.id },
        h("span", { class: "mod-num", text: String(m.id) }),
        h("span", { class: "sec-card-body" },
          h("strong", { text: m.title }),
          h("span", { class: "sec-card-desc", text: m.desc || "" }),
          h("span", { class: "sec-card-meta" },
            h("span", { text: tp.length + " " + tn(tp.length, "lessonWord") }),
            h("span", { class: ready ? "ok" : "", text: ready ? ready + " " + t("readyWord") : t("soonBadge") })
          ),
          progressBar(Math.round((done / tp.length) * 100))
        ),
        h("span", { class: "sec-card-go", "aria-hidden": "true", text: "→" })
      );
    });

    return h("div", { class: "home" },
      h("section", { class: "plan-card" },
        h("p", { class: "hero-kicker", text: t("courseKicker") }),
        h("h1", { text: t(C.demo ? "demoPlanTitle" : "planTitle") }),
        h("p", { class: "plan-text", text: t(C.demo ? "demoPlanText" : "planText") }),
        h("div", { class: "plan-stats" },
          h("span", null, h("b", { text: String(allTopics.length) }), tn(allTopics.length, "lessonWord")),
          h("span", null, h("b", { text: String(MAP.length) }), tn(MAP.length, "statSections")),
          h("span", null, h("b", { text: "~" + hours }), tn(hours, "statHours")),
          h("span", null, h("b", { text: String(countQuestions()) }), tn(countQuestions(), "statQuestions"))
        ),
        h("div", { class: "plan-foot" },
          h("a", { class: "start-btn", href: "#/lesson/" + next.id, text: (started ? t("continueCourse") : t("startCourse")) + " →" }),
          h("span", { class: "plan-ready", text: t("youPassed") + ": " + doneN + "/" + allTopics.length + " · " + t("readyLessons") + ": " + readyN })
        )
      ),
      C.demo ? h("p", { class: "demo-note", text: t("demoNote") }) : null,
      h("h2", { class: "sec-grid-title", text: t("sectionsTitle") }),
      h("div", { class: "sec-grid" }, cards)
    );
  }

  /* Бөлім беті: сабақтар 1, 2, 3… ретімен */
  function renderSection(m) {
    const tp = topicsOf(m);
    const ready = tp.filter(([n]) => lessonFor(n)).length;
    const done = tp.filter(([n]) => topicDone(n)).length;
    const firstOpen = tp.map(([n]) => lessonFor(n)).find((l) => l && !lessonState(l.id).done) || null;

    const row = ([num, name], i) => {
      const l = lessonFor(num);
      if (!l) {
        return h("li", null,
          h("div", { class: "syl-lesson locked" },
            h("span", { class: "syl-num", text: String(i + 1) }),
            h("span", { class: "syl-body" },
              h("strong", { text: name }),
              h("span", { class: "syl-meta" }, h("span", { text: t("ubtNo") + num }))
            ),
            h("span", { class: "syl-badge muted", text: t("soonBadge") })
          ));
      }
      const st = lessonState(l.id);
      const test = state.tests[l.id];
      const badge = test ? test.best + "/" + test.total : st.done ? "✓" : st.step > 0 ? t("continueCourse") : "→";
      return h("li", null,
        h("a", { class: "syl-lesson " + (st.done ? "done" : ""), href: "#/lesson/" + l.id },
          h("span", { class: "syl-num", text: st.done ? "✓" : String(i + 1) }),
          h("span", { class: "syl-body" },
            h("strong", { text: name }),
            h("span", { class: "syl-meta" },
              h("span", { text: t("ubtNo") + num + " · " + t("storyWord") + ": " + (l.short || l.title) + " · " + minutesOf(l) + " " + t("minShort") + (Q[l.id] ? " · " + t("testWord") : "") })
            )
          ),
          h("span", { class: "syl-badge " + (st.done ? "ok" : ""), text: badge })
        ));
    };

    return h("div", { class: "home" },
      h("header", { class: "sec-head" },
        h("a", { class: "back-btn", href: "#/ubt", "aria-label": t("back"), text: "‹" }),
        h("span", { class: "mod-num big", text: String(m.id) }),
        h("div", { class: "sec-head-text" },
          h("p", { class: "hero-kicker", text: t("sectionWord") + " " + m.id + (C.demo ? "" : " / " + C.map.length) }),
          h("h1", { text: m.title }),
          h("p", { text: m.desc || "" })
        )
      ),
      h("div", { class: "sec-progress" },
        h("span", { text: tp.length + " " + tn(tp.length, "lessonWord") + " · " + ready + " " + t("readyWord") + " · " + t("youPassed") + ": " + done + "/" + tp.length }),
        progressBar(Math.round((done / tp.length) * 100)),
        firstOpen ? h("a", { class: "start-btn", href: "#/lesson/" + firstOpen.id, text: (lessonState(firstOpen.id).step > 0 ? t("continueCourse") : t("startLesson")) + " →" }) : null
      ),
      h("section", { class: "module" },
        h("ol", { class: "syl-list" }, tp.map(row))
      ),
      C.demo ? null : h("nav", { class: "sec-pager" },
        m.id > 1 ? h("a", { class: "ghost-btn", href: "#/ubt/" + (m.id - 1), text: "← " + C.map[m.id - 2].title }) : h("span"),
        m.id < C.map.length ? h("a", { class: "ghost-btn", href: "#/ubt/" + (m.id + 1), text: C.map[m.id].title + " →" }) : h("span")
      )
    );
  }

  /* Әңгіме ойнатқышы: кіріспе → көріністер → қорытынды → «ҰБТ-ға керек». */
  function renderStory(lesson) {
    const n = narratorOf(lesson);
    const total = stepsOf(lesson);
    const st = lessonState(lesson.id);
    const step = Math.min(st.step || 0, total); // total = аяқталу беті

    const go = (to) => {
      const cur = lessonState(lesson.id);
      state.course[lesson.id] = { step: to, done: cur.done || to >= total };
      save();
      route();
      window.scrollTo({ top: 0, behavior: "smooth" });
    };

    // Осы қадамның дыбысы бар ма?
    const noIntro = step === 0 && !lesson.intro; // кіріспесі жоқ сабақ — 0-қадамда дауыс жоқ
    const audioUrl = step < total && !noIntro ? audioManifest[`${lesson.id}/${step}`] : null;
    const listenBtn = audioUrl
      ? h("button", {
          type: "button", class: `listen-btn ${listening ? "on" : ""}`, "aria-pressed": String(listening),
          text: listening ? `❚❚ ${t("pauseAudio")}` : `▶ ${t("listen")}`,
          onclick: () => {
            if (listening) stopAudio();
            else { listening = true; playSegment(audioUrl); }
            route();
          },
        })
      : step < total && !noIntro
        ? h("span", { class: "listen-btn soon", title: t("audioSoonHint"), text: `🔇 ${t("audioSoon")}` })
        : null;
    player.onended = () => {
      if (!listening) return;
      if (step + 1 < total) go(step + 1); // келесі көрініс өзі ойнайды
      else { listening = false; go(total); }
    };
    if (listening && audioUrl) setTimeout(() => playSegment(audioUrl), 0);
    if (!audioUrl && listening && step >= total) listening = false;

    const dots = h("div", { class: "story-dots", "aria-hidden": "true" },
      Array.from({ length: total }, (_, i) => h("i", { class: i < step ? "past" : i === step ? "now" : "" })));

    let card;
    if (step === 0 || step === total - 1) {
      // Ұлағат даусы: сөз кезегін келесі ғасырға беру
      const text = (step === 0 ? lesson.intro : lesson.outro).replace(/^Ұлағат:\s*/, "");
      card = h("article", { class: "story-card guide" },
        text ? h("span", { class: "guide-label", text: t("guideVoice") }) : null,
        text ? h("p", { class: "story-text", text }) : null,
        listenBtn ? h("div", { class: "guide-listen" }, listenBtn) : null,
        // Сабақтың басында: «Бұл сабақта:» — нақты тақырыптар тізімі
        step === 0
          ? h("div", { class: "lesson-plan" },
              h("p", { class: "plan-label", text: t("inThisLesson") }),
              h("ol", null, lesson.scenes.map((s) => h("li", { text: s.topic })))
            )
          : null
      );
    } else if (step < total) {
      const s = lesson.scenes[step - 1];
      card = h("article", { class: "story-card", style: `--pc:${n.color}` },
        h("div", { class: "scene-meta" },
          h("span", { text: `${step}/${lesson.scenes.length}` }),
          h("span", { text: `📍 ${s.place}` }),
          h("span", { text: `🗓 ${s.years}` })
        ),
        h("p", { class: "scene-topic", text: `${t("topicLabel")}: ${s.topic}` }),
        h("h2", { class: "scene-title", text: s.title }),
        h("div", { class: "speaker" }, monogram(n, "sm"), h("span", { text: n.name }), listenBtn),
        // Абзацтар (\n\n) — бөлек, оқуға жеңіл болуы үшін
        h("div", { class: "story-text" }, s.text.split(/\n\n/).map((para) => h("p", { text: para.trim() })))
      );
    } else {
      // Аяқталу беті: ҰБТ-ға керек деректер
      card = h("article", { class: "story-card finish" },
        h("p", { class: "finish-badge", text: `✓ ${t("lessonComplete")}` }),
        h("h2", { text: t("ubtNeed") }),
        h("ul", { class: "fact-list" }, lesson.scenes.flatMap((s) => s.facts).map((f) => h("li", { text: f }))),
        h("p", { class: "sources" }, h("strong", { text: `${t("sourcesLabel")} ` }), lesson.sources.join("; ")),
        Q[lesson.id]
          ? h("a", { class: "start-btn test-cta", href: `#/test/${lesson.id}`, onclick: () => (quizRun = null), text: `📝 ${t("startTest")} →` })
          : h("p", { class: "test-soon", text: `📝 ${t("testSoon")}` })
      );
    }

    const idx = LESSONS.indexOf(lesson);
    const nextLesson = LESSONS[idx + 1];
    const nav = h("div", { class: "story-nav" },
      step > 0 ? h("button", { type: "button", class: "reset-btn", text: `← ${t("storyPrev")}`, onclick: () => go(step - 1) }) : h("span"),
      step < total
        ? h("button", { type: "button", class: "start-btn", text: step === total - 1 ? `${t("storyFinish")} ✓` : `${t("storyNext")} →`, onclick: () => go(step + 1) })
        : nextLesson
          ? h("a", { class: "start-btn", href: `#/lesson/${nextLesson.id}`, text: `${t("nextLesson")} →` })
          : h("a", { class: "start-btn", href: `#/ubt/${secOfLesson(lesson)}`, text: t("backHome") })
    );

    return h("div", { class: "story-page", style: `--persona:${n.color}` },
      h("header", { class: "story-head" },
        h("a", { class: "back-btn", href: `#/ubt/${secOfLesson(lesson)}`, "aria-label": t("back"), text: "‹" }),
        monogram(n, "md"),
        h("div", null,
          h("p", { class: "story-kicker", text: `${lesson.number}-${t("lessonWord")} · ${lesson.era} · ${t("ubtNo")} ${lesson.ubtTopics.join(", ")}` }),
          h("h1", { text: lesson.title }),
          h("p", { class: "story-narrator", text: `${n.name}${n.role ? " — " + n.role : ""}` })
        )
      ),
      dots,
      card,
      nav
    );
  }

  /* ---------------- ҰБТ тесті ----------------
   * Ретімен: бір дұрыс жауапты сұрақтар → контекстік тапсырма (дерек + 5 сұрақ).
   * Жауап берген сәтте: дұрыс/қате + әңгімешінің түсіндірмесі + «Әңгімеден оқу». Соңында — нәтиже мен қателер. */
  let quizRun = null; // { lessonId, items, i, picks: [] }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function startQuiz(lessonId) {
    const data = Q[lessonId];
    const prep = (q, ctx) => {
      const order = shuffle(q.options.map((_, k) => k));
      return { ...q, ctx, options: order.map((k) => q.options[k]), correct: order.indexOf(0), scene: q.scene || (ctx && ctx.scene) };
    };
    const items = [
      ...data.questions.map((q) => prep(q, null)),
      ...(data.context ? data.context.questions.map((q) => prep(q, data.context)) : []),
    ];
    quizRun = { lessonId, items, i: 0, picks: [] };
  }

  function renderTest(lesson) {
    if (!quizRun || quizRun.lessonId !== lesson.id) startQuiz(lesson.id);
    const run = quizRun;
    const n = narratorOf(lesson);
    const total = run.items.length;

    const head = h("header", { class: "story-head" },
      h("a", { class: "back-btn", href: `#/lesson/${lesson.id}`, "aria-label": t("back"), text: "‹" }),
      monogram(n, "md"),
      h("div", null,
        h("p", { class: "story-kicker", text: `${t("testTitle")} · ${t("ubtNo")} ${lesson.ubtTopics.join(", ")}` }),
        h("h1", { text: lesson.title })
      )
    );
    const bar = h("div", { class: "quiz-bar", "aria-hidden": "true" },
      run.items.map((_, k) => {
        const p = run.picks[k];
        return h("i", { class: p == null ? (k === run.i ? "now" : "") : p === run.items[k].correct ? "ok" : "bad" });
      }));

    /* --- Нәтиже беті --- */
    if (run.i >= total) {
      const right = run.items.filter((it, k) => run.picks[k] === it.correct).length;
      const pct = Math.round((right / total) * 100);
      const prev = state.tests[lesson.id];
      if (!run.saved) {
        state.tests[lesson.id] = { best: Math.max(right, (prev && prev.best) || 0), last: right, total };
        save();
        run.saved = true;
      }
      const byLevel = ["A", "B", "C"].map((lv) => {
        const its = run.items.map((it, k) => ({ it, k })).filter(({ it }) => it.level === lv);
        const ok = its.filter(({ it, k }) => run.picks[k] === it.correct).length;
        return h("div", { class: "lv" }, h("b", { text: `${ok}/${its.length}` }), h("span", { text: t(`level${lv}`) }));
      });
      const mistakes = run.items
        .map((it, k) => ({ it, k }))
        .filter(({ it, k }) => run.picks[k] !== it.correct)
        .map(({ it }) =>
          h("li", null,
            h("p", { class: "m-q", text: it.q }),
            h("p", { class: "m-a" }, h("span", { text: `${t("rightAnswer")} ` }), h("strong", { text: it.options[it.correct] })),
            it.scene ? h("a", { class: "m-link", href: `#/lesson/${lesson.id}`, onclick: () => openScene(lesson, it.scene), text: t("readInStory") }) : null
          ));
      const msg = pct >= 80 ? t("resultGreat") : pct >= 50 ? t("resultGood") : t("resultLow");
      return h("div", { class: "story-page", style: `--persona:${n.color}` }, head, bar,
        h("article", { class: "story-card quiz-result" },
          h("p", { class: "result-score" }, h("b", { text: String(right) }), h("span", { text: ` / ${total}` })),
          h("p", { class: "result-msg", text: msg }),
          h("div", { class: "lv-row" }, byLevel),
          mistakes.length ? h("h2", { text: t("mistakes") }) : null,
          mistakes.length ? h("ol", { class: "mistakes" }, mistakes) : null
        ),
        h("div", { class: "story-nav" },
          h("a", { class: "reset-btn", href: `#/ubt/${secOfLesson(lesson)}`, text: `← ${t("backHome")}` }),
          h("button", { type: "button", class: "start-btn", text: `↻ ${t("retake")}`, onclick: () => { startQuiz(lesson.id); route(); } })
        )
      );
    }

    /* --- Сұрақ беті --- */
    const it = run.items[run.i];
    const picked = run.picks[run.i];
    const answered = picked != null;
    const letters = ["A", "B", "C", "D", "E"];
    const options = it.options.map((opt, k) => {
      let cls = "opt";
      if (answered && k === it.correct) cls += " right";
      else if (answered && k === picked) cls += " wrong";
      return h("button", {
        type: "button", class: cls, disabled: answered,
        onclick: () => { run.picks[run.i] = k; route(); },
      }, h("span", { class: "opt-letter", text: letters[k] }), h("span", { text: opt }));
    });

    const ctxCard = it.ctx
      ? h("aside", { class: "ctx-card" },
          h("p", { class: "ctx-kind", text: `${t("contextTask")} · ${it.ctx.kind}` }),
          h("h3", { text: it.ctx.title }),
          h("p", { class: "ctx-text", text: it.ctx.text }),
          h("p", { class: "ctx-note", text: it.ctx.note })
        )
      : null;

    const feedback = answered
      ? h("div", { class: `feedback ${picked === it.correct ? "ok" : "bad"}`, role: "status" },
          h("strong", { text: picked === it.correct ? `✓ ${t("correct")}` : `✗ ${t("wrong")}` }),
          h("div", { class: "fb-body" },
            monogram(n, "sm"),
            h("p", { text: it.explain })
          ),
          it.scene ? h("a", { class: "m-link", href: `#/lesson/${lesson.id}`, onclick: () => openScene(lesson, it.scene), text: t("readInStory") }) : null
        )
      : null;

    return h("div", { class: "story-page", style: `--persona:${n.color}` }, head, bar,
      ctxCard,
      h("article", { class: "story-card quiz-card" },
        h("div", { class: "scene-meta" },
          h("span", { text: `${run.i + 1}/${total}` }),
          h("span", { class: `lv-badge lv-${it.level}`, text: t(`level${it.level}`) })
        ),
        h("h2", { class: "quiz-q", text: it.q }),
        h("div", { class: "opts" }, options),
        feedback
      ),
      h("div", { class: "story-nav" },
        h("span"),
        answered
          ? h("button", { type: "button", class: "start-btn", text: run.i + 1 < total ? `${t("nextQuestion")} →` : `${t("seeResults")} →`, onclick: () => { run.i++; route(); window.scrollTo({ top: 0, behavior: "smooth" }); } })
          : h("span", { class: "hint", text: t("pickAnswer") })
      )
    );
  }

  // «Әңгімеден оқу»: әңгімені жауап айтылған көрініске ашады
  function openScene(lesson, scene) {
    const cur = lessonState(lesson.id);
    state.course[lesson.id] = { step: scene, done: cur.done };
    save();
  }

  // Пернетақта: ← → әңгімені парақтайды
  document.addEventListener("keydown", (e) => {
    if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
    // Тест: 1–4 немесе A–D — жауап таңдау, Enter — келесі сұрақ
    if (location.hash.startsWith("#/test/")) {
      const k = "1234".indexOf(e.key) >= 0 ? "1234".indexOf(e.key) : "abcd".indexOf(e.key.toLowerCase());
      const opts = app.querySelectorAll(".opt:not([disabled])");
      if (k >= 0 && opts[k]) opts[k].click();
      else if (e.key === "Enter") app.querySelector(".story-nav .start-btn")?.click();
      return;
    }
    if (!location.hash.startsWith("#/lesson/")) return;
    const btn = e.key === "ArrowRight" ? app.querySelector(".story-nav .start-btn") : e.key === "ArrowLeft" ? app.querySelector(".story-nav .reset-btn") : null;
    if (btn) btn.click();
  });

  /* Тұлға беті: ықшам тақырып (монограмма, есім, «Бұл кім?») + «Сұхбат | Ұстаз» ауыстырғышы. */
  function personaHeader(p) {
    const bio = h("div", { class: "bio-sheet", hidden: true, id: `bio-${p.id}` },
      h("p", { class: "bio-role", text: `${L(p.name)} · ${L(p.role)}` }),
      h("p", { text: L(p.bio) }),
      h("h3", { text: t("works") }),
      h("ul", null, L(p.works).map((w) => h("li", { text: w }))),
      h("p", { class: "ai-note", text: t("disclaimer") })
    );
    const toggle = h("button", {
      type: "button", class: "who-btn", "aria-expanded": "false", "aria-controls": bio.id, text: t("whoIs"),
      onclick: () => {
        bio.hidden = !bio.hidden;
        toggle.setAttribute("aria-expanded", String(!bio.hidden));
      },
    });
    return h("header", { class: "p-head" },
      h("div", { class: "p-head-row" },
        h("a", { class: "back-btn", href: "#/talk", "aria-label": t("back"), text: "‹" }),
        monogram(p, "md"),
        h("div", { class: "p-head-text" },
          h("h1", { text: L(p.short) }),
          h("span", null, p.years, " · ", toggle)
        )
      ),
      bio
    );
  }

  function segmented(p, active) {
    const seg = (href, label, on) => h("a", { class: "seg", href, "aria-current": on ? "page" : null, text: label });
    return h("nav", { class: "segmented", "aria-label": L(p.short) },
      seg(`#/p/${p.id}`, t("talk"), active === "talk"),
      seg(`#/p/${p.id}/mentor`, t("mentor"), active === "mentor")
    );
  }

  function personaPage(p, active, content) {
    return h("div", { class: "persona-page", style: `--persona:${p.color}` },
      personaHeader(p),
      // «Сұхбат | Ұстаз» ауыстырғышы демо-нұсқада жасырылған: тек сұхбат көрсетіледі.
      content
    );
  }

  function renderTalk(p) {
    const chat = createChat({
      persona: p,
      mode: "talk",
      get: () => state.chats[p.id] || [],
      set: (hist) => { state.chats[p.id] = hist; save(); },
      greeting: L(p.greeting),
      suggestions: L(p.suggestions) || [],
      onReset: () => { delete state.chats[p.id]; save(); route(); },
    });
    return personaPage(p, "talk", chat.el);
  }

  function renderCourse(p) {
    const course = D.courses[p.id];
    const done = progressOf(p.id).done;
    const nDone = course.lessons.filter((l) => done[l.day]).length;
    const pct = Math.round((nDone / course.lessons.length) * 100);

    const items = course.lessons.map((l) => {
      const st = lessonStatus(p.id, l.day);
      const started = (state.lessons[`${p.id}:${l.day}`] || []).length > 0;
      let action;
      if (st === "done") {
        action = h("a", { class: "lesson-action done", href: `#/p/${p.id}/lesson/${l.day}`, text: `✓ ${t("done")}` });
      } else if (st === "open") {
        action = h("a", { class: "lesson-action open", href: `#/p/${p.id}/lesson/${l.day}`, text: started ? t("continue") : t("start") });
      } else {
        action = h("span", { class: "lesson-action locked", text: st === "tomorrow" ? `🔒 ${t("locked")}` : "🔒" });
      }
      return h("li", { class: `lesson ${st}` },
        h("span", { class: "day", text: String(l.day) }),
        h("span", { class: "info" }, h("strong", { text: L(l.title) }), h("span", { text: l.source })),
        action
      );
    });

    // Бір жолдық прогресс: жолақ + «1/3 сабақ · 🔥 1 · Шәкірт»
    const box = h("section", { class: "course" },
      h("h2", { text: L(course.title) }),
      h("p", { class: "subject", text: L(course.subject) }),
      h("div", { class: "bar", role: "progressbar", "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 }, h("i", { style: `width:${pct}%` })),
      h("p", { class: "progress-text" },
        h("span", { text: `${nDone}/${course.lessons.length} ${t("lessonsWord")}` }),
        h("span", { text: `🔥 ${streak()} ${t("streak")}` }),
        h("span", { text: state.name ? `${state.name} · ${level()}` : level() })
      ),
      h("ol", { class: "lessons" }, items)
    );
    return personaPage(p, "mentor", box);
  }

  function renderLesson(p, day) {
    const course = D.courses[p.id];
    const lesson = course && course.lessons.find((l) => l.day === day);
    const st = lesson && lessonStatus(p.id, day);
    if (!lesson || st === "locked" || st === "tomorrow") {
      location.hash = `#/p/${p.id}/mentor`;
      return h("div");
    }
    const key = `${p.id}:${day}`;
    const memory = course.lessons
      .filter((l) => l.day < day && progressOf(p.id).done[l.day])
      .map((l) => {
        const d = progressOf(p.id).done[l.day];
        return { day: l.day, summary: d.summary, sig: d.sig };
      });

    const chat = createChat({
      persona: p,
      mode: "mentor",
      lessonDay: day,
      memory,
      title: `${day}-${t("courseDay")}: ${L(lesson.title)}`,
      sub: lesson.source,
      backHref: `#/p/${p.id}/mentor`,
      get: () => state.lessons[key] || [],
      set: (hist) => { state.lessons[key] = hist; save(); },
      isDone: () => !!progressOf(p.id).done[day],
      doneNote: () => h("div", { class: "lesson-done", role: "status" },
        h("strong", { text: `✓ ${t("lessonDone")}` }),
        h("span", { class: "task-label", text: t("taskLabel") }),
        h("span", { text: lesson.task })
      ),
      onComplete: (summary, sig) => {
        progressOf(p.id).done[day] = { date: today(), summary: summary || "", sig: sig || "" };
        save();
      },
      autoStart: true,
    });
    return personaPage(p, "mentor", chat.el);
  }

  /* ---------------- Чат компоненті ---------------- */
  function createChat(o) {
    const p = o.persona;
    const list = h("div", { class: "messages", "aria-live": "polite" });
    const input = h("textarea", { rows: "1", maxlength: "1000", placeholder: t("placeholder"), "aria-label": t("placeholder") });
    const sendBtn = h("button", { type: "submit", class: "send-btn", "aria-label": t("send"), title: t("send") },
      h("span", { "aria-hidden": "true", text: "↑" }));
    const doneSlot = h("div");
    const suggestSlot = h("div", { class: "suggestions" });
    let busy = false;

    // Демо: дайын, дыбысталған жауаптар (data.js → persona.demo). ИИ-ге бармайды — бірден жауап береді.
    const demos = (p.demo && p.demo[state.lang]) || [];
    const demoFor = (q) => demos.find((d) => d.q === q);
    const voice = new Audio();
    voice.preload = "none";
    function toggleVoice(url, btn) {
      const same = voice.src.endsWith(url);
      if (same && !voice.paused) { voice.pause(); return; }
      if (!same) voice.src = url;
      stopAudio();
      voice.play().catch(() => {});
      const mark = (on) => list.querySelectorAll(".voice-btn").forEach((b) => b.classList.toggle("on", on && b === btn));
      mark(true);
      voice.onpause = voice.onended = () => mark(false);
    }

    // Сабақта — тақырып пен «курсқа оралу»; еркін сұхбатта — тек «жаңа сұхбат» (тарих бар болса).
    const resetBtn = o.onReset ? h("button", { type: "button", class: "reset-btn", text: `↺ ${t("newChat")}`, onclick: o.onReset }) : null;
    const head = o.title
      ? h("div", { class: "chat-head" },
          h("div", null,
            o.backHref ? h("a", { class: "back-link", href: o.backHref, text: t("backToCourse") }) : null,
            h("div", { class: "title", text: o.title }),
            h("div", { class: "sub", text: o.sub })
          ))
      : resetBtn
        ? h("div", { class: "chat-tools" }, resetBtn)
        : null;

    function bubble(m) {
      if (m.role === "user") {
        return h("div", { class: "msg user" }, h("div", { class: "bubble", text: m.text }));
      }
      const body = h("div", { class: "msg-body" }, h("div", { class: "bubble", text: m.text }));
      if (m.audio) {
        const vb = h("button", { type: "button", class: "voice-btn", "aria-label": t("listen") },
          h("span", { class: "voice-ico", "aria-hidden": "true" }), t("listen"));
        vb.addEventListener("click", () => toggleVoice(m.audio, vb));
        body.append(vb);
      }
      if (m.source && m.source_type && m.source_type !== "none") {
        const box = h("div", { class: "source-box", hidden: true },
          h("span", { class: `source-tag ${m.source_type}`, text: m.source_type === "fact" ? t("sourceFact") : t("sourceInterp") }),
          m.source
        );
        const btn = h("button", {
          type: "button", class: "source-btn", "aria-expanded": "false", text: t("whereFrom"),
          onclick: () => {
            box.hidden = !box.hidden;
            btn.setAttribute("aria-expanded", String(!box.hidden));
            if (!box.hidden) box.scrollIntoView({ block: "nearest", behavior: "smooth" });
          },
        });
        body.append(btn, box);
      }
      return h("div", { class: "msg model" }, monogram(p, "sm"), body);
    }

    function render() {
      const hist = o.get();
      const nodes = [];
      if (o.greeting && hist.length === 0) nodes.push(bubble({ role: "model", text: o.greeting }));
      hist.forEach((m) => nodes.push(bubble(m)));
      list.replaceChildren(...nodes);
      doneSlot.replaceChildren(o.isDone && o.isDone() ? o.doneNote() : "");
      // Дайын сұрақтар — сұхбат бос кезде ғана: не жазарын білмеген адамға көмек.
      // Демо-сұрақтар (🔊) сұралмағанша тұра береді — бірін сұрағаннан кейін екіншісі де көрінеді.
      const asked = new Set(hist.filter((m) => m.role === "user").map((m) => m.text));
      const qs = hist.length === 0 ? o.suggestions || [] : demos.map((d) => d.q).filter((q) => !asked.has(q));
      const chips = qs.map((q) => h("button", {
        type: "button", class: `chip ${demoFor(q) ? "voiced" : ""}`, text: demoFor(q) ? `🔊 ${q}` : q, onclick: () => ask(q),
      }));
      suggestSlot.replaceChildren(...chips);
      if (resetBtn) resetBtn.hidden = hist.length === 0;
      list.scrollTop = list.scrollHeight;
    }

    function showTyping() {
      const el = h("div", { class: "typing" }, monogram(p, "sm"), h("span", { text: L(p.thinking) }), h("span", { class: "dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")));
      list.append(el);
      list.scrollTop = list.scrollHeight;
      return el;
    }

    function showError(code) {
      const msg = (ERR[state.lang] || ERR.kk)[code] || t("errorGeneric");
      list.append(h("div", { class: "msg model error" }, h("div", { class: "bubble", text: msg })));
      list.scrollTop = list.scrollHeight;
    }

    async function ask(text) {
      if (busy) return;
      busy = true;
      sendBtn.disabled = true;
      const hist = o.get().slice();
      if (text) hist.push({ role: "user", text });
      o.set(hist);
      render();
      suggestSlot.replaceChildren();
      const typing = showTyping();
      const demo = text && o.mode === "talk" ? demoFor(text) : null;
      if (demo) {
        await new Promise((r) => setTimeout(r, 800)); // «ойланып» жауап береді
        typing.remove();
        const audio = `audio/chat/${demo.id}.mp3`;
        hist.push({ role: "model", text: demo.a, audio });
        o.set(hist);
        render();
        const btn = [...list.querySelectorAll(".voice-btn")].pop();
        if (btn) toggleVoice(audio, btn);
        busy = false;
        sendBtn.disabled = false;
        return;
      }
      try {
        const r = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            personaId: p.id,
            mode: o.mode,
            lang: state.lang,
            studentName: state.name,
            lessonDay: o.lessonDay,
            memory: o.memory || [],
            history: hist.map(({ role, text, sig }) => ({ role, text, sig })),
          }),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.reply) throw Object.assign(new Error("chat"), { code: data.error });
        hist.push({ role: "model", text: data.reply, sig: data.sig, source: data.source, source_type: data.source_type });
        o.set(hist);
        // Ұстаз шәкірттің атын сұрап білсе — есте сақтаймыз.
        if (data.student_name && !state.name) {
          state.name = data.student_name;
          save();
        }
        if (data.lesson_complete && o.onComplete) o.onComplete(data.lesson_summary, data.summary_sig);
        typing.remove();
        render();
      } catch (e) {
        typing.remove();
        // Сәтсіз хабарды тарихтан алып, мәтінді қайта жазу жолағына қайтарамыз.
        if (text) {
          o.set(hist.slice(0, -1));
          render();
          input.value = text;
        }
        showError(e.code);
      } finally {
        busy = false;
        sendBtn.disabled = false;
        input.focus();
      }
    }

    const form = h("form", {
      class: "composer",
      onsubmit: (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        input.value = "";
        input.style.height = "";
        ask(text);
      },
    }, input, sendBtn);

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        form.requestSubmit();
      }
    });
    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = Math.min(input.scrollHeight, 140) + "px";
    });

    const el = h("section", { class: "chat" }, head, list, doneSlot, suggestSlot, form);
    render();
    if (o.autoStart && o.get().length === 0) setTimeout(() => ask(null), 50);
    return { el };
  }

  /* ---------------- «Айтыс» — екі тұлғаның пікірталасы ---------------- */
  const DEBATE_TURNS = 6; // 3 раунд × 2 тұлға
  let debate = null; // { a, b, topic, turns: [{speaker, text, source, source_type}], running, error, vote, why }

  const isDebateRoute = () => location.hash.startsWith("#/debate");
  const rerenderDebate = () => {
    if (!isDebateRoute()) return;
    route();
    const last = app.querySelector(".vote") || app.querySelector(".debate-log > :last-child");
    if (last) last.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  async function runDebate() {
    if (!debate || debate.running) return;
    debate.running = true;
    debate.error = null;
    rerenderDebate();
    while (debate && debate.turns.length < DEBATE_TURNS) {
      const d = debate;
      const speaker = d.turns.length % 2 === 0 ? d.a : d.b;
      const opponent = speaker === d.a ? d.b : d.a;
      try {
        const r = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "debate",
            personaId: speaker,
            opponentId: opponent,
            topic: d.topic,
            lang: state.lang,
            totalTurns: DEBATE_TURNS,
            transcript: d.turns.map(({ speaker, text, sig }) => ({ speaker, text, sig })),
          }),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.reply) throw Object.assign(new Error("debate"), { code: data.error });
        if (debate !== d) return; // пайдаланушы жаңа айтыс бастады
        d.turns.push({ speaker, text: data.reply, sig: data.sig, source: data.source, source_type: data.source_type });
      } catch (e) {
        if (debate !== d) return;
        d.error = e.code || "generic";
        break;
      }
      rerenderDebate();
    }
    if (debate) debate.running = false;
    rerenderDebate();
  }

  /* Айтысты баптау: екі қатар дөңгелек аватар (бір тұлғаны екі жаққа таңдауға болмайды) + тақырып. */
  function debateSetup() {
    const ids = Object.keys(D.personas);
    const pick = { a: "abai", b: "farabi" };

    const row = (side) =>
      h("div", { class: "pick-row", role: "radiogroup", "aria-label": t(side === "a" ? "speakerA" : "speakerB") },
        ids.map((pid) => {
          const p = D.personas[pid];
          return h("button", {
            type: "button", class: "pick", role: "radio", "data-pid": pid, style: `--pc:${p.color}`,
            onclick: () => { pick[side] = pid; sync(); },
          }, monogram(p, "md"), h("span", { text: L(p.short) }));
        })
      );
    const rowA = row("a");
    const rowB = row("b");
    function sync() {
      [[rowA, "a", "b"], [rowB, "b", "a"]].forEach(([el, me, other]) =>
        el.querySelectorAll(".pick").forEach((btn) => {
          btn.setAttribute("aria-checked", String(btn.dataset.pid === pick[me]));
          btn.disabled = btn.dataset.pid === pick[other];
        })
      );
    }
    sync();

    const topic = h("input", { id: "debateTopic", class: "field", maxlength: "150", placeholder: t("topicPlaceholder"), "aria-label": t("topic") });
    return h("form", {
      class: "debate-setup",
      onsubmit: (e) => {
        e.preventDefault();
        const tp = topic.value.trim() || L(D.debateTopics[0]);
        debate = { a: pick.a, b: pick.b, topic: tp, turns: [], running: false, error: null, vote: null, why: "" };
        runDebate();
      },
    },
      h("p", { class: "setup-label", text: t("speakerA") }), rowA,
      h("div", { class: "vs", "aria-hidden": "true", text: "⇅" }),
      h("p", { class: "setup-label", text: t("speakerB") }), rowB,
      h("p", { class: "setup-label", text: t("topic") }), topic,
      h("div", { class: "chips" },
        D.debateTopics.map((tp) => h("button", { type: "button", class: "chip", text: L(tp), onclick: () => { topic.value = L(tp); topic.focus(); } }))
      ),
      h("button", { type: "submit", class: "start-btn", text: t("startDebate") })
    );
  }

  function debateStage() {
    const d = debate;
    const A = D.personas[d.a];
    const B = D.personas[d.b];
    const side = (id) => (id === d.a ? "left" : "right");

    const items = [];
    d.turns.forEach((m, i) => {
      if (i % 2 === 0) items.push(h("div", { class: "round-mark", text: `${i / 2 + 1}-${t("round")}` }));
      const p = D.personas[m.speaker];
      const body = h("div", { class: "msg-body" },
        h("div", { class: "speaker-name", text: L(p.short) }),
        h("div", { class: "bubble", text: m.text })
      );
      if (m.source && m.source_type && m.source_type !== "none") {
        body.append(h("div", { class: "source-box" },
          h("span", { class: `source-tag ${m.source_type}`, text: m.source_type === "fact" ? t("sourceFact") : t("sourceInterp") }),
          m.source
        ));
      }
      items.push(h("div", { class: `msg model debate-msg ${side(m.speaker)}`, style: `--persona:${p.color}` }, monogram(p, "sm"), body));
    });

    const done = d.turns.length >= DEBATE_TURNS;
    if (d.running && !done) {
      const p = D.personas[d.turns.length % 2 === 0 ? d.a : d.b];
      if (d.turns.length % 2 === 0) items.push(h("div", { class: "round-mark", text: `${d.turns.length / 2 + 1}-${t("round")}` }));
      items.push(h("div", { class: `typing ${side(p.id)}` }, monogram(p, "sm"), h("span", { text: L(p.thinking) }),
        h("span", { class: "dots", "aria-hidden": "true" }, h("i"), h("i"), h("i"))));
    }
    if (d.error) {
      items.push(h("div", { class: "msg model error" },
        h("div", { class: "msg-body" },
          h("div", { class: "bubble", text: (ERR[state.lang] || ERR.kk)[d.error] || t("errorGeneric") }),
          h("button", { type: "button", class: "reset-btn", text: `↻ ${t("retry")}`, onclick: runDebate })
        )));
    }

    let finale = null;
    if (done && !d.vote) {
      const why = h("textarea", { class: "field", rows: "2", maxlength: "300", placeholder: t("whyPlaceholder") });
      const voteBtn = (p) => h("button", {
        type: "button", class: "vote-pick", style: `--pc:${p.color}`,
        onclick: () => { d.vote = p.id; d.why = why.value.trim(); route(); },
      }, monogram(p, "md"), h("span", { text: L(p.short) }));
      // Алдымен «неге?» (міндетті емес), сосын таңдау — батырма басылғанда дауыс бірден есептеледі.
      finale = h("section", { class: "vote" }, h("h3", { text: t("whoWon") }), why, h("div", { class: "vote-btns" }, voteBtn(A), voteBtn(B)));
    } else if (d.vote) {
      const w = D.personas[d.vote];
      finale = h("section", { class: "vote result", style: `--persona:${w.color}` },
        monogram(w, "lg"),
        h("div", null,
          h("h3", { text: `${t("youChose")}: ${L(w.short)}` }),
          d.why ? h("p", { class: "why", text: `«${d.why}»` }) : null,
          h("div", { class: "result-btns" },
            h("button", { type: "button", class: "start-btn", text: t("newDebate"), onclick: () => { debate = null; route(); } }),
            h("a", { class: "reset-btn", href: `#/p/${d.vote}`, text: `${t("talkWith")}: ${L(w.short)} →` })
          )
        )
      );
    }

    return h("section", { class: "debate" },
      h("div", { class: "debate-head" },
        h("div", { class: "duelist", style: `--persona:${A.color}` }, monogram(A, "lg"), h("strong", { text: L(A.short) }), h("span", { text: A.years })),
        h("div", { class: "debate-topic" }, h("small", { text: t("topic") }), h("strong", { text: `«${d.topic}»` })),
        h("div", { class: "duelist", style: `--persona:${B.color}` }, monogram(B, "lg"), h("strong", { text: L(B.short) }), h("span", { text: B.years }))
      ),
      h("p", { class: "era-note", text: t("eraNote") }),
      h("div", { class: "debate-log", "aria-live": "polite" }, items),
      finale
    );
  }

  function renderDebate() {
    return h("div", { class: "debate-page" },
      h("h1", { class: "page-title", text: t("debateTitle") }),
      debate ? null : h("p", { class: "page-intro", text: t("debateIntro") }),
      debate ? debateStage() : debateSetup()
    );
  }

  /* ---------------- Негізгі мәзір (4 бөлім) ---------------- */
  const NAV = [
    { id: "home", href: "#/", key: "navHome", icon: "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10" },
    { id: "ubt", href: "#/ubt", key: "navUbt", icon: "M4 5h7a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H4zM20 5h-4a3 3 0 0 0-3 3v11a2 2 0 0 1 2-2h5z" },
    { id: "talk", href: "#/talk", key: "navTalk", icon: "M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 21a6.5 6.5 0 0 1 13 0M15 3h5.5A1.5 1.5 0 0 1 22 4.5v3A1.5 1.5 0 0 1 20.5 9H19l-2 2V9h-2a1.5 1.5 0 0 1-1.5-1.5v-3A1.5 1.5 0 0 1 15 3z" },
    { id: "profile", href: "#/profile", key: "navProfile", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" },
  ];
  function sectionOfRoute(parts) {
    if (parts[0] === "talk" || parts[0] === "p") return "talk";
    if (parts[0] === "profile") return "profile";
    if (!parts.length) return "home";
    return "ubt";
  }
  function paintNav(active) {
    const nav = document.getElementById("mainNav");
    if (!nav) return;
    const svgNS = "http://www.w3.org/2000/svg";
    nav.replaceChildren(...NAV.map((n) => {
      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(svgNS, "path");
      path.setAttribute("d", n.icon);
      svg.append(path);
      return h("a", { class: `nav-item ${n.id === active ? "on" : ""}`, href: n.href, "aria-current": n.id === active ? "page" : null },
        svg, h("span", { text: t(n.key) }));
    }));
  }

  /* «Сұхбат» беті: тұлғаны таңдау */
  function renderTalkHub() {
    const cards = Object.values(D.personas).map((p) => {
      const msgs = (state.chats[p.id] || []).length;
      return h("a", { class: "talk-card", href: `#/p/${p.id}`, style: `--pc:${p.color}` },
        h("div", { class: "talk-top" },
          monogram(p, "md"),
          h("div", { class: "talk-name" },
            h("strong", { text: L(p.short) }),
            h("span", { text: `${p.years} · ${p.century} ${state.lang === "ru" ? "в." : "ғ."}` })
          )
        ),
        h("p", { class: "talk-role", text: L(p.role) }),
        p.demo && p.demo[state.lang] ? h("span", { class: "talk-voice", text: `🔊 ${t("voicedBadge")}` }) : null,
        h("div", { class: "talk-q" }, (L(p.suggestions) || []).slice(0, 2).map((q) => h("span", { text: q }))),
        h("span", { class: "talk-go", text: `${msgs ? t("continueCourse") : t("openChat")} →` })
      );
    });
    const soon = D.timeline.flatMap((c) => c.items.filter((i) => i.soon).map((i) => i.soon));
    return h("div", { class: "page" },
      h("header", { class: "page-head" },
        h("h1", { class: "page-h1", text: t("talkTitle") }),
        h("p", { text: t("talkIntro") })
      ),
      apiAvailable ? null : h("p", { class: "ai-off", text: t("aiOff") }),
      h("div", { class: "talk-grid" }, cards),
      h("section", { class: "talk-soon" },
        h("h2", { text: t("talkSoon") }),
        h("div", { class: "soon-chips" }, soon.map((n) => h("span", { text: L(n) })))
      )
    );
  }

  /* «Профиль» беті */
  function renderProfile() {
    const done = LESSONS.filter((l) => lessonState(l.id).done).length;
    const tests = LESSONS.filter((l) => state.tests[l.id]);
    const avg = tests.length ? Math.round((tests.reduce((n, l) => n + state.tests[l.id].best / state.tests[l.id].total, 0) / tests.length) * 100) : 0;
    const chats = Object.values(state.chats).filter((c) => c && c.length).length;
    // Аватар: "" — аттың бас әрпі, "boy" / "girl" — сурет (жарық/қараңғы тақырыпқа өз нұсқасы).
    const initialOf = () => (state.name.trim()[0] || "?").toUpperCase();
    const avatarFace = (kind) => kind
      ? [h("img", { class: "av-dark", src: `img/avatars/${kind}-dark.webp`, alt: "" }), h("img", { class: "av-light", src: `img/avatars/${kind}-light.webp`, alt: "" })]
      : [initialOf()];
    const avatar = h("span", { class: `avatar ${state.avatar ? "has-img" : ""}`, "aria-hidden": "true" }, avatarFace(state.avatar));
    const nameInput = h("input", {
      class: "name-input", type: "text", maxlength: "40", placeholder: t("namePh"), value: state.name, "aria-label": t("namePh"),
      oninput: (e) => { state.name = e.target.value; save(); if (!state.avatar) avatar.textContent = initialOf(); },
    });
    const picker = h("div", { class: "av-picker", role: "radiogroup", "aria-label": t("avatarPick") },
      ["", "boy", "girl"].map((kind) => h("button", {
        type: "button", class: `av-opt ${kind ? "has-img" : ""} ${(state.avatar || "") === kind ? "on" : ""}`, role: "radio",
        "aria-checked": String((state.avatar || "") === kind), "aria-label": t(kind ? `avatar_${kind}` : "avatar_letter"),
        onclick: () => { state.avatar = kind; save(); route(); },
      }, avatarFace(kind))));
    const stat = (v, k) => h("div", { class: "p-stat" }, h("b", { text: v }), h("span", { text: t(k) }));
    return h("div", { class: "page" },
      h("section", { class: "profile-card" },
        avatar,
        h("div", { class: "profile-id" },
          nameInput,
          h("span", { class: "profile-level", text: `${level()} · ${LESSONS.length ? Math.round((done / LESSONS.length) * 100) : 0}%` })
        )
      ),
      h("div", { class: "av-row" }, h("span", { text: t("avatarPick") }), picker),
      h("div", { class: "p-stats" },
        stat(`${done}/${LESSONS.length}`, "pDone"),
        stat(String(tests.length), "pTests"),
        stat(`${avg}%`, "pAvg"),
        stat(String(chats), "pChats")
      ),
      h("section", { class: "module p-tests" },
        h("div", { class: "mod-head" }, h("strong", { text: t("testsHistory") })),
        h("ul", { class: "syl-list" }, LESSONS.filter((l) => Q[l.id]).map((l) => {
          const r = state.tests[l.id];
          const pct = r ? Math.round((r.best / r.total) * 100) : 0;
          return h("li", null,
            h("a", { class: "p-test-row", href: r ? `#/test/${l.id}` : `#/lesson/${l.id}` },
              h("span", { class: "p-test-name", text: l.short || l.title }),
              h("span", { class: "bar" }, h("i", { style: `width:${pct}%` })),
              h("span", { class: `p-test-score ${r ? "" : "muted"}`, text: r ? `${r.best}/${r.total}` : t("notTaken") })
            )
          );
        }))
      ),
      h("button", {
        type: "button", class: "reset-btn danger", text: t("resetAll"),
        onclick: () => {
          if (!confirm(t("resetConfirm"))) return;
          Object.assign(state, { chats: {}, lessons: {}, progress: {}, course: {}, tests: {} });
          save(); route();
        },
      })
    );
  }

  /* Басты бет: сайт не үшін, не істеуге болады, нені білу керек */
  function renderLanding() {
    const started = LESSONS.some((l) => state.course[l.id]);
    const totalQuestions = Object.values(Q).reduce((n, d) => n + d.questions.length + (d.context ? d.context.questions.length : 0), 0);
    const icon = (id) => {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", NAV.find((n) => n.id === id).icon);
      svg.append(p);
      return svg;
    };
    const feat = (id, href, n) => h("a", { class: "feat", href },
      h("span", { class: "feat-ico" }, icon(id)),
      h("strong", { text: t(`f${n}t`) }),
      h("span", { text: t(`f${n}d`) }),
      h("span", { class: "feat-go", "aria-hidden": "true", text: "→" })
    );
    const ctas = (cls) => h("div", { class: `l-ctas ${cls || ""}` },
      h("a", { class: "start-btn", href: "#/ubt", text: `${started ? t("continueCourse") : t("lStart")} →` }),
      h("a", { class: "ghost-btn", href: "#/talk", text: t("lTalk") })
    );
    return h("div", { class: "landing" },
      h("section", { class: "l-hero" },
        h("p", { class: "hero-kicker", text: t("lKicker") }),
        h("h1", { text: t("lTitle") }),
        h("p", { class: "l-lead", text: t("lText") }),
        ctas()
      ),
      h("section", { class: "l-sec" },
        h("h2", { text: t("lWhatTitle") }),
        h("div", { class: "feat-grid" }, feat("ubt", "#/ubt", 1), feat("talk", "#/talk", 2), feat("profile", "#/profile", 4))
      ),
      h("section", { class: "l-sec" },
        h("h2", { text: t("lHowTitle") }),
        h("ol", { class: "how" }, [1, 2, 3].map((n) => h("li", null,
          h("span", { class: "how-n", text: String(n) }),
          h("strong", { text: t(`s${n}t`) }),
          h("span", { text: t(`s${n}d`) })
        )))
      ),
      h("section", { class: "l-sec" },
        h("h2", { text: t("lKnowTitle") }),
        h("ul", { class: "know" }, [5, 1, 2, 4].map((n) => h("li", { class: n === 5 ? "hl" : "", text: t(`k${n}`) })))
      ),
      h("section", { class: "l-final" },
        h("p", { text: t("lFinal") }),
        ctas("center")
      )
    );
  }

  /* ---------------- Маршрутизация ---------------- */
  function route() {
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    if (parts[0] !== "lesson") { stopAudio(); openLesson = null; } // сабақтан шықса — дыбыс тоқтайды
    let view;
    if (parts[0] === "p" && D.personas[parts[1]]) {
      const p = D.personas[parts[1]];
      if (parts[2] === "mentor") view = renderCourse(p);
      else if (parts[2] === "lesson") view = renderLesson(p, Number(parts[3]));
      else view = renderTalk(p);
      document.title = `${L(p.short)} — ${t("appName")}`;
    } else if (parts[0] === "lesson" && LESSONS.some((l) => l.id === parts[1])) {
      const lesson = LESSONS.find((l) => l.id === parts[1]);
      if (openLesson !== lesson.id) {
        // Сабақ ашылды — аяқталмаған болса, дауыс өзі басталады (браузер бұғаттаса — «Тыңдау» батырмасы қалады).
        openLesson = lesson.id;
        const st = lessonState(lesson.id);
        // Бұрын аяқталған сабақ қайта ашылса — қорытындыдан емес, басынан басталады («өтілді» белгісі сақталады).
        if ((st.step || 0) >= stepsOf(lesson)) { state.course[lesson.id] = { step: 0, done: true }; save(); }
        // Кіріспесі жоқ сабақ бірден 1-көріністен (әңгімешінің өзінен) басталады.
        if (!lesson.intro && (lessonState(lesson.id).step || 0) === 0) {
          state.course[lesson.id] = { step: 1, done: !!lessonState(lesson.id).done }; save();
        }
        listening = true;
      }
      view = renderStory(lesson);
      document.title = `${lesson.title} — ${t("appName")}`;
    } else if (parts[0] === "test" && Q[parts[1]] && LESSONS.some((l) => l.id === parts[1])) {
      const lesson = LESSONS.find((l) => l.id === parts[1]);
      view = renderTest(lesson);
      document.title = `${t("testTitle")}: ${lesson.title} — ${t("appName")}`;
    } else if (parts[0] === "ubt" && MAP.some((m) => String(m.id) === parts[1])) {
      const m = MAP.find((x) => String(x.id) === parts[1]);
      view = renderSection(m);
      document.title = `${m.title} — ${t("appName")}`;
    } else if (parts[0] === "ubt") {
      view = renderHome();
      document.title = `${t("navUbt")} — ${t("appName")}`;
    } else if (parts[0] === "talk") {
      view = renderTalkHub();
      document.title = `${t("navTalk")} — ${t("appName")}`;
    } else if (parts[0] === "profile") {
      view = renderProfile();
      document.title = `${t("navProfile")} — ${t("appName")}`;
    } else if (parts[0] === "lesson" || parts[0] === "test") {
      // Әлі ашылмаған сабақ — курс бетіне (демо ескертпесімен)
      view = renderHome();
      document.title = `${t("navUbt")} — ${t("appName")}`;
    } else {
      view = renderLanding();
      document.title = `${t("appName")} — ${t("tagline")}`;
    }
    app.replaceChildren(view);
    paintNav(sectionOfRoute(parts));
  }

  function applyStatic() {
    document.documentElement.lang = state.lang;
    document.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
    document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === state.lang)));
    const demo = document.getElementById("demoToggle");
    demo.textContent = state.demo ? t("demoOn") : t("demoOff");
    demo.setAttribute("aria-pressed", String(!!state.demo));
  }

  /* ---------------- Іске қосу ---------------- */
  document.querySelectorAll("[data-lang]").forEach((b) =>
    b.addEventListener("click", () => {
      state.lang = b.dataset.lang;
      save();
      applyStatic();
      paintThemeButton(); // тақырып батырмасының жазуы да тілге сай
      route();
    })
  );
  /* ---------------- Тақырып: шам жарығы (қараңғы) ⇄ жарық ----------------
   * Әдепкі — қараңғы бөлме, шамдар жанып тұр. Жарыққа ауысқанда: шамдар сөнеді (жалын кішірейіп,
   * түтін көтеріледі), сосын бет біртіндеп жарық болады. Қараңғыға қайтқанда шамдар қайта жанады. */
  const themeBtn = document.getElementById("themeToggle");
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const root = document.documentElement;
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function paintThemeButton() {
    const dark = root.dataset.theme === "dark";
    themeBtn.textContent = dark ? "☀" : "🕯";
    const label = dark ? t("themeLight") : t("themeDark");
    themeBtn.setAttribute("aria-label", label);
    themeBtn.title = label;
    if (themeMeta) themeMeta.content = dark ? "#0b0806" : "#f7f2e8";
  }
  function setTheme(theme, animate) {
    const apply = () => {
      root.dataset.theme = theme;
      state.theme = theme;
      save();
      paintThemeButton();
    };
    if (!animate || reduced) return apply();
    root.classList.add("theme-anim");
    if (theme === "light") {
      // Алдымен шамдар сөнеді, түтін көтеріледі — сосын жарық
      root.classList.add("snuffing");
      setTimeout(apply, 650);
      setTimeout(() => root.classList.remove("snuffing"), 2600);
    } else {
      apply(); // қараңғыға ауысқанда жалын бірден біртіндеп жанады
    }
    setTimeout(() => root.classList.remove("theme-anim"), 1500);
  }
  themeBtn.addEventListener("click", () => setTheme(root.dataset.theme === "dark" ? "light" : "dark", true));
  setTheme(state.theme === "light" ? "light" : "dark", false);

  /* ---------------- Үңгірдегі шам: жарық тінтуірдің соңынан жүреді ----------------
   * Тінтуір тұрған жерде петроглифтер көрінеді, қалған жер — қараңғы. Телефонда — саусақтың соңынан. */
  const cave = document.querySelector(".cave");
  let lightX = window.innerWidth / 2;
  let lightY = window.innerHeight * 0.38;
  let lightQueued = false;
  function moveLight(x, y) {
    lightX = x;
    lightY = y;
    if (lightQueued || !cave) return;
    lightQueued = true;
    requestAnimationFrame(() => {
      cave.style.setProperty("--mx", `${lightX}px`);
      cave.style.setProperty("--my", `${lightY}px`);
      lightQueued = false;
    });
  }
  window.addEventListener("pointermove", (e) => moveLight(e.clientX, e.clientY), { passive: true });
  window.addEventListener("pointerdown", (e) => moveLight(e.clientX, e.clientY), { passive: true });
  moveLight(lightX, lightY);

  // Демо режимі (қорғауда сабақтарды бірден ашу) — төменгі бөлімдегі кішкентай батырма.
  document.getElementById("demoToggle").addEventListener("click", () => {
    state.demo = !state.demo;
    save();
    applyStatic();
    route();
  });

  window.addEventListener("hashchange", () => {
    route();
    applyStatic();
    window.scrollTo(0, 0);
  });

  applyStatic();
  route();

  // Сервер бар ма және ИИ қосылған ба? Жоқ болса (статикалық хостинг немесе кілт жоқ) — айтысты жасырамыз.
  // GET сұранысы ИИ-ге бармайды және лимит жұмсамайды.
  fetch("/api/chat", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { ai: false }))
    .then((d) => {
      if (!d || d.ai !== true) {
        apiAvailable = false;
        route();
      }
    })
    .catch(() => {
      apiAvailable = false;
      route();
    });
})();
