const DATA = window.HELLO_DATA;
const TOPICS = DATA.topics;
const ALPHABET = DATA.alphabet;
const LOGIC = window.HELLO_LOGIC;
const STORAGE_KEY = "hello-english-v2";
const LEGACY_KEY = "hello-english-v1";

const SPEAKER = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M4 9.5h3.2L12 5.2v13.6l-4.8-4.3H4z"/><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" d="M15.2 9.2a3.6 3.6 0 0 1 0 5.6M17.6 7a6.2 6.2 0 0 1 0 10"/></svg>';

const state = {
  route: "home",
  topicId: null,
  mode: "learn",
  cards: null,
  quiz: null,
  letter: "A",
  review: false
};

let progress = load();
let scrollKey = "";
let syncingHash = false;
let ignoreHash = false;

const app = document.getElementById("app");
app.addEventListener("click", onClick);
app.addEventListener("change", onChange);
app.addEventListener("submit", onSubmit);
document.addEventListener("keydown", onKey);
window.addEventListener("hashchange", onHashChange);
if (window.BorderGlow) window.BorderGlow.bind(app);
if (window.speechSynthesis) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.addEventListener("voiceschanged", () => window.speechSynthesis.getVoices());
}
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

bootFromHash();
render({ skipHash: true });
syncHash();
if ((state.route === "topic" && state.mode === "cards") || state.route === "review") autoSpeakCard();
if ((state.route === "topic" && state.mode === "quiz") || state.route === "quiz") voiceQuiz();

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (!raw) return LOGIC.blankProgress();
    return LOGIC.migrateProgress(JSON.parse(raw));
  } catch (err) {
    return LOGIC.blankProgress();
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch (err) {
    /* private mode or a full disk — the lesson still works */
  }
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function iso(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function plural(n, one, few, many) {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return few;
  return many;
}

function shuffle(list) {
  return LOGIC.shuffleInPlace(list.slice());
}

function wordKey(topicId, en) {
  return LOGIC.wordKey(topicId, en);
}

function scoreOf(topicId, en) {
  return LOGIC.clampScore(progress.scores[wordKey(topicId, en)] || 0);
}

function setScore(topicId, en, value) {
  progress.scores[wordKey(topicId, en)] = LOGIC.clampScore(value);
}

function markWeak(topicId, en) {
  progress.weak[wordKey(topicId, en)] = true;
}

function clearWeak(topicId, en) {
  delete progress.weak[wordKey(topicId, en)];
}

function statusOf(topicId, en) {
  const score = scoreOf(topicId, en);
  if (score >= 2) return { id: "known", label: "знаю" };
  if (score === 1 || progress.weak[wordKey(topicId, en)]) return { id: "learning", label: "учу" };
  return { id: "new", label: "новое" };
}

function topicStats(topic) {
  let known = 0;
  let learning = 0;
  topic.words.forEach((word) => {
    const score = scoreOf(topic.id, word.en);
    if (score >= 2) known += 1;
    else if (score === 1 || progress.weak[wordKey(topic.id, word.en)]) learning += 1;
  });
  return { known, learning, total: topic.words.length };
}

function overall() {
  return TOPICS.reduce((sum, topic) => {
    const stats = topicStats(topic);
    sum.known += stats.known;
    sum.total += stats.total;
    return sum;
  }, { known: 0, total: 0 });
}

function currentTopic() {
  return TOPICS.find((topic) => topic.id === state.topicId) || null;
}

function allEntries() {
  const list = [];
  TOPICS.forEach((topic) => {
    topic.words.forEach((word) => list.push({ topic, word }));
  });
  return list;
}

function weakEntries() {
  return allEntries().filter((entry) => {
    const key = wordKey(entry.topic.id, entry.word.en);
    const score = scoreOf(entry.topic.id, entry.word.en);
    return Boolean(progress.weak[key]) || (score > 0 && score < 2);
  });
}

function weakCount() {
  return Object.keys(progress.weak || {}).length;
}

function continueTarget() {
  const last = TOPICS.find((topic) => topic.id === progress.last);
  if (last && topicStats(last).known < last.words.length) return last;
  if (last) {
    const start = TOPICS.indexOf(last) + 1;
    const upcoming = TOPICS.slice(start).find((topic) => topicStats(topic).known < topic.words.length);
    if (upcoming) return upcoming;
  }
  return TOPICS.find((topic) => topicStats(topic).known < topic.words.length) || TOPICS[0];
}

function streak() {
  const days = new Set(progress.days);
  const cursor = new Date();
  if (!days.has(iso(cursor))) cursor.setDate(cursor.getDate() - 1);
  let count = 0;
  while (days.has(iso(cursor))) {
    count += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return count;
}

function touchDay() {
  const today = iso(new Date());
  if (!progress.days.includes(today)) progress.days.push(today);
}

function nowGreeting() {
  const hour = new Date().getHours();
  const en = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return allEntries().find((entry) => entry.word.en === en);
}

function wordOfDay() {
  const entries = allEntries();
  const key = iso(new Date());
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash + key.charCodeAt(i)) * 17;
  return entries[Math.abs(hash) % entries.length];
}

function speak(text, kind) {
  const mode = kind || "manual";
  if (!text) return;
  if (mode === "auto" && !progress.autoSpeak) return;
  if (mode === "manual" && !progress.manualSpeak) return;
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  clearTimeout(speak.timer);
  speak.timer = setTimeout(() => {
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.rate = 0.88;
    const voices = synth.getVoices();
    const voice = voices.find((item) => /en-US/i.test(item.lang)) || voices.find((item) => /^en/i.test(item.lang));
    if (voice) utter.voice = voice;
    if (synth.paused) synth.resume();
    synth.speak(utter);
  }, 90);
}

function stopSpeak() {
  if (window.speechSynthesis) window.speechSynthesis.cancel();
}

function glowEdge() {
  return '<span class="edge-light" aria-hidden="true"></span>';
}

function glowInner(html) {
  return `${glowEdge()}<div class="border-glow-inner">${html}</div>`;
}

function picHtml(pic, label) {
  if (!pic) return "";
  if (String(pic).charAt(0) === "#") {
    return `<span class="pic swatch" style="--swatch:${esc(pic)}" title="${esc(label || "")}" aria-hidden="true"></span>`;
  }
  return `<span class="pic emoji-pic" aria-hidden="true">${esc(pic)}</span>`;
}

function ipaHtml(word) {
  if (!word.ipa) return "";
  return `<span class="ipa">${esc(word.ipa)}</span>`;
}

function backBar(extra) {
  const topic = currentTopic();
  if (!topic && state.route !== "quiz" && state.route !== "review") return "";
  const toTopic = topic
    ? `<button class="btn secondary" type="button" data-action="open" data-id="${topic.id}" data-mode="learn">К главе: ${esc(topic.title)}</button>`
    : "";
  return `
    <div class="back-bar">
      <button class="btn ghost" type="button" data-action="nav" data-route="home">← Уроки</button>
      ${toTopic}
      ${extra || ""}
    </div>
  `;
}

function hashForState() {
  if (state.route === "alphabet") return `#/alphabet/${encodeURIComponent(state.letter)}`;
  if (state.route === "progress") return "#/progress";
  if (state.route === "quiz") return "#/quiz";
  if (state.route === "review") return "#/review";
  if (state.route === "topic" && state.topicId) return `#/topic/${encodeURIComponent(state.topicId)}/${encodeURIComponent(state.mode)}`;
  return "#/";
}

function syncHash() {
  const next = hashForState();
  if (location.hash === next || location.hash === next.slice(1)) return;
  ignoreHash = true;
  location.hash = next;
  setTimeout(() => { ignoreHash = false; }, 0);
}

function bootFromHash() {
  applyHash(true);
}

function onHashChange() {
  if (ignoreHash) return;
  applyHash(false);
  render({ skipHash: true });
}

function applyHash(quiet) {
  const raw = (location.hash || "#/").replace(/^#\/?/, "");
  const parts = raw.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  if (!parts.length) {
    state.route = "home";
    state.review = false;
    return;
  }
  if (parts[0] === "alphabet") {
    state.route = "alphabet";
    state.letter = (parts[1] || "A").toUpperCase();
    state.review = false;
    return;
  }
  if (parts[0] === "progress") {
    state.route = "progress";
    state.review = false;
    return;
  }
  if (parts[0] === "quiz") {
    state.route = "quiz";
    state.review = false;
    if (!state.quiz) state.quiz = buildQuiz(allEntries(), 5, { title: "Пять слов", kind: "mix" });
    return;
  }
  if (parts[0] === "review") {
    state.route = "review";
    state.review = true;
    state.topicId = null;
    if (!state.cards || !state.cards.review) initReviewCards();
    return;
  }
  if (parts[0] === "topic") {
    const topic = TOPICS.find((item) => item.id === parts[1]);
    if (!topic) {
      state.route = "home";
      return;
    }
    state.route = "topic";
    state.topicId = topic.id;
    state.review = false;
    const mode = parts[2];
    state.mode = mode === "cards" || mode === "quiz" || mode === "dialog" ? mode : "learn";
    if (state.mode === "cards" && !state.cards) initCards();
    if (state.mode === "quiz" && !state.quiz) initTopicQuiz();
    if (!quiet) progress.last = topic.id;
    return;
  }
  state.route = "home";
}

function render(opts) {
  const options = opts || {};
  const key = `${state.route}|${state.topicId}|${state.mode}|${state.review}|${state.quiz && state.quiz.done}|${state.cards && state.cards.done}|${state.cards && state.cards.flipped}|${state.letter}`;
  const topic = currentTopic();
  const titles = {
    home: "Hello — английский с нуля",
    alphabet: "Алфавит — Hello",
    progress: "Прогресс — Hello",
    quiz: "Практика — Hello",
    review: "Слабые слова — Hello"
  };
  document.title = state.route === "topic" && topic ? `${topic.title} — Hello` : (titles[state.route] || titles.home);
  app.innerHTML = `${shell()}`;
  if (!options.skipHash) syncHash();
  if (key !== scrollKey) {
    window.scrollTo(0, 0);
    scrollKey = key;
  }
  const focusInput = app.querySelector("[data-card-input]");
  if (focusInput && state.cards && !state.cards.flipped) focusInput.focus();
  if (state.route === "home" && window.BorderGlow) {
    const showcase = app.querySelector(".dayword.border-glow-card");
    if (showcase) window.BorderGlow.sweep(showcase);
  }
}

function shell() {
  const current = state.route === "topic" || state.route === "quiz" || state.route === "review" ? "home" : state.route;
  return `
    <div class="layout">
      <header class="top">
        <button class="brand" type="button" data-action="nav" data-route="home">
          <span class="brand-mark">Aa</span>
          <span class="brand-name"><strong>Hello</strong><small>английский с нуля</small></span>
        </button>
        <nav class="nav" aria-label="Разделы">
          ${navButton("home", "Уроки", current)}
          ${navButton("alphabet", "Алфавит", current)}
          ${navButton("progress", "Прогресс", current)}
          <button class="sound" type="button" data-action="toggle-auto" aria-pressed="${progress.autoSpeak ? "true" : "false"}" aria-label="Автозвук ${progress.autoSpeak ? "включён" : "выключен"}">
            Авто: ${progress.autoSpeak ? "вкл" : "выкл"}
          </button>
          <button class="sound" type="button" data-action="toggle-manual" aria-pressed="${progress.manualSpeak ? "true" : "false"}" aria-label="Звук по кнопке ${progress.manualSpeak ? "включён" : "выключен"}">
            Кнопка: ${progress.manualSpeak ? "вкл" : "выкл"}
          </button>
        </nav>
      </header>
      <main id="main">${view()}</main>
      <footer class="foot">Карманный разговорник для старта. Прогресс хранится в этом браузере. Можно установить как приложение.</footer>
    </div>
  `;
}

function navButton(route, label, current) {
  const pressed = route === current ? ' aria-current="page"' : "";
  return `<button type="button" data-action="nav" data-route="${route}"${pressed}>${label}</button>`;
}

function view() {
  if (state.route === "alphabet") return alphabetView();
  if (state.route === "progress") return progressView();
  if (state.route === "quiz") return mixView();
  if (state.route === "review") return reviewView();
  if (state.route === "topic") return topicView();
  return homeView();
}

function homeView() {
  const greet = nowGreeting();
  const totals = overall();
  const pct = totals.total ? Math.round((totals.known / totals.total) * 100) : 0;
  const next = continueTarget();
  const day = wordOfDay();
  const run = streak();
  const weak = weakCount();
  const streakText = run
    ? `Серия: ${run} ${plural(run, "день", "дня", "дней")}`
    : "Серия начнётся с первого теста или карточек";
  const hint = progress.hintHidden ? "" : `
    <div class="banner">
      <p>В карточках можно ввести свой ответ и проверить его. Слабые слова собираются в отдельную колоду. Прогресс можно сохранить в файл на странице «Прогресс».</p>
      <button class="btn ghost" type="button" data-action="dismiss-hint">Скрыть</button>
    </div>`;
  const weakBtn = weak
    ? `<button class="btn secondary" type="button" data-action="review">Слабые слова (${weak})</button>`
    : "";
  return `
    <section class="hero" aria-label="Hello">
      <p class="hero-brand" lang="en">Hello</p>
      <div class="hero-line">
        <p class="kicker">Сейчас</p>
        <h1 class="hero-greeting" lang="en">${esc(greet.word.en)}</h1>
      </div>
      <p class="hero-support">${esc(greet.word.ru)}<span class="say">${esc(greet.word.say)}</span> ${ipaHtml(greet.word)}</p>
      <div class="actions">
        <button class="btn" type="button" data-action="open" data-id="${next.id}">
          ${topicStats(next).known ? "Продолжить" : "Начать"}: ${esc(next.title)}
        </button>
        <button class="btn secondary" type="button" data-action="speak" data-say="${esc(greet.word.en)}">Слушать</button>
        <button class="btn secondary" type="button" data-action="quick">5 вопросов</button>
        ${weakBtn}
      </div>
    </section>
    ${hint}
    <section class="progress-strip border-glow-card" aria-label="Прогресс">
      ${glowInner(`
        <div class="ring" style="--p:${pct}" role="img" aria-label="Выучено ${pct} процентов">
          <div class="ring-hole">${pct}%</div>
        </div>
        <div>
          <span class="stamp">A1 · start</span>
          <p>${totals.known} из ${totals.total} ${plural(totals.total, "слово", "слова", "слов")}</p>
          <p class="streak">${streakText}</p>
        </div>
      `)}
    </section>
    <div class="section-head">
      <h2>Главы</h2>
      <p class="meta">${totals.known} уже в «знаю»</p>
    </div>
    <div class="chapters">
      ${TOPICS.map((topic, index) => chapterCard(topic, index)).join("")}
    </div>
    <section class="dayword paper border-glow-card">
      ${glowInner(`
        <div>
          <p class="kicker">Слово дня · ${esc(day.topic.title)}</p>
          <div class="word-visual">${picHtml(day.word.pic, day.word.en)}<h2 class="en" lang="en">${esc(day.word.en)}</h2></div>
          <p class="say">${esc(day.word.say)} ${ipaHtml(day.word)}</p>
          <p class="ru">${esc(day.word.ru)}</p>
          <p class="ex" lang="en">${esc(day.word.ex)}</p>
          <p class="ex-ru">${esc(day.word.exRu)}</p>
        </div>
        <div class="day-actions">
          <button class="icon-btn" type="button" data-action="speak" data-say="${esc(day.word.en)}" aria-label="Произнести ${esc(day.word.en)}">${SPEAKER}</button>
          <button class="btn secondary" type="button" data-action="open" data-id="${day.topic.id}">К главе</button>
        </div>
      `)}
    </section>
  `;
}

function chapterCard(topic, index) {
  const stats = topicStats(topic);
  const current = topic.id === progress.last ? '<span class="now">сейчас</span>' : "";
  return `
    <button class="chapter border-glow-card" type="button" data-action="open" data-id="${topic.id}">
      ${glowInner(`
        <span class="chapter-top">
          <span class="chapter-no">Глава ${pad(index + 1)}</span>
          <span class="emoji" aria-hidden="true">${topic.emoji}</span>
        </span>
        <span class="chapter-title">${esc(topic.title)}</span>
        <span class="blurb">${esc(topic.blurb)}</span>
        <span class="meta">${stats.known} из ${stats.total} знаю ${current}</span>
        <span class="bar" aria-hidden="true"><span style="width:${stats.total ? Math.round((stats.known / stats.total) * 100) : 0}%"></span></span>
      `)}
    </button>
  `;
}

function topicView() {
  const topic = currentTopic();
  if (!topic) return `<p>Глава не найдена.</p>`;
  const stats = topicStats(topic);
  const fresh = stats.total - stats.known - stats.learning;
  const index = TOPICS.indexOf(topic);
  return `
    ${backBar()}
    <header class="topic-head">
      <p class="kicker">Глава ${pad(index + 1)} · ${stats.total} ${plural(stats.total, "слово", "слова", "слов")}</p>
      <h1 class="display">${esc(topic.title)}</h1>
      <p class="lead">${esc(topic.blurb)}</p>
      <p class="meta">${stats.known} знаю · ${stats.learning} учу · осталось ${fresh}</p>
    </header>
    <div class="tabs" role="tablist">
      ${tab("learn", "Слова")}
      ${tab("cards", "Карточки")}
      ${tab("quiz", "Тест")}
      ${tab("dialog", "Диалог")}
    </div>
    ${state.mode === "cards" ? cardsView(topic)
      : state.mode === "quiz" ? quizBlock()
      : state.mode === "dialog" ? dialogView(topic)
      : learnView(topic)}
  `;
}

function tab(mode, label) {
  return `<button type="button" role="tab" data-action="mode" data-mode="${mode}" aria-pressed="${state.mode === mode ? "true" : "false"}">${label}</button>`;
}

function learnView(topic) {
  const words = topic.words.map((word) => {
    const status = statusOf(topic.id, word.en);
    return `
      <article class="word paper border-glow-card">
        ${glowInner(`
          <div class="word-head">
            <div>
              <span class="pill ${status.id}">${status.label}</span>
              <div class="word-visual">${picHtml(word.pic, word.en)}<h3 class="en" lang="en">${esc(word.en)}</h3></div>
              <p class="say">${esc(word.say)} ${ipaHtml(word)}</p>
            </div>
            <button class="icon-btn" type="button" data-action="speak" data-say="${esc(word.en)}" aria-label="Произнести ${esc(word.en)}">${SPEAKER}</button>
          </div>
          <p class="ru">${esc(word.ru)}</p>
          <p class="ex" lang="en">${esc(word.ex)}</p>
          <p class="ex-ru">${esc(word.exRu)}</p>
        `)}
      </article>
    `;
  }).join("");
  return `<div class="stack"><aside class="note"><p>${esc(topic.note)}</p></aside>${words}</div>`;
}

function dialogView(topic) {
  const lines = (topic.dialog || []).map((line, index) => `
    <article class="dialog-line paper border-glow-card">
      ${glowInner(`
        <p class="kicker">Реплика ${index + 1}</p>
        <p class="en" lang="en">${esc(line.en)}</p>
        <p class="ru">${esc(line.ru)}</p>
        <button class="icon-btn" type="button" data-action="speak" data-say="${esc(line.en)}" aria-label="Произнести реплику">${SPEAKER}</button>
      `)}
    </article>
  `).join("");
  return `
    <div class="stack">
      <aside class="note"><p>Прочитайте мини-диалог вслух. Так слова главы складываются в короткий разговор.</p></aside>
      ${lines || "<p>Диалог для этой главы ещё не добавлен.</p>"}
    </div>
  `;
}

function cardDirToggle() {
  const enRu = progress.cardDir !== "ru-en";
  return `
    <div class="dir-toggle" role="group" aria-label="Направление карточек">
      <button type="button" data-action="card-dir" data-dir="en-ru" aria-pressed="${enRu ? "true" : "false"}">EN → RU</button>
      <button type="button" data-action="card-dir" data-dir="ru-en" aria-pressed="${enRu ? "false" : "true"}">RU → EN</button>
    </div>
  `;
}

function cardsView(topic) {
  if (!state.cards) return "";
  if (state.cards.done) {
    const chapterBtn = state.cards.review
      ? `<button class="btn secondary" type="button" data-action="nav" data-route="home">К урокам</button>`
      : `<button class="btn secondary" type="button" data-action="mode" data-mode="quiz">К тесту</button>
         <button class="btn secondary" type="button" data-action="open" data-id="${topic.id}" data-mode="learn">К главе</button>`;
    return `
      <section class="results paper border-glow-card">
        ${glowInner(`
          <p class="kicker">Колода пройдена</p>
          <h2 class="display">${state.cards.yes} ${plural(state.cards.yes, "раз", "раза", "раз")} «знаю»</h2>
          <p class="lead">«Не помню» нажали ${state.cards.no} ${plural(state.cards.no, "раз", "раза", "раз")}. Такие слова попадут в слабые.</p>
          <div class="actions">
            <button class="btn" type="button" data-action="cards-restart">Ещё раз</button>
            ${chapterBtn}
          </div>
        `)}
      </section>
    `;
  }
  const entry = cardEntry();
  if (!entry) return "";
  const word = entry.word;
  const dir = progress.cardDir === "ru-en" ? "ru-en" : "en-ru";
  const prompt = dir === "ru-en" ? word.ru : word.en;
  const answer = dir === "ru-en" ? word.en : word.ru;
  const long = String(prompt).length > 16 ? " is-long" : "";
  const flipped = state.cards.flipped ? " is-flipped" : "";
  const revealed = state.cards.flipped;
  const verdict = state.cards.verdict;
  const verdictHtml = verdict === "ok"
    ? `<p class="feedback ok" role="status">Верно.</p>`
    : verdict === "bad"
      ? `<p class="feedback bad" role="status">Почти. Правильно: ${esc(answer)}</p>`
      : "";
  const gradeButtons = revealed
    ? `
        <button class="btn secondary" type="button" data-action="again">Не помню</button>
        <button class="btn good" type="button" data-action="know">Знаю</button>
      `
    : `
        <button class="btn" type="button" data-action="check-card">Проверить</button>
        <button class="btn secondary" type="button" data-action="reveal">Ответ</button>
      `;
  return `
    <div class="stage">
      ${cardDirToggle()}
      <p class="counter">${state.cards.pos + 1} / ${state.cards.order.length}</p>
      <div class="flip${flipped}" ${revealed ? "" : ""}>
        <div class="flip-inner">
          <div class="face" aria-hidden="${revealed ? "true" : "false"}">
            <span class="kicker">${dir === "ru-en" ? "перевод" : "английский"}</span>
            ${picHtml(word.pic, word.en)}
            <span class="en${long}" lang="${dir === "ru-en" ? "ru" : "en"}">${esc(prompt)}</span>
            ${dir === "en-ru" ? `<span class="say">${esc(word.say)} ${ipaHtml(word)}</span>` : ""}
            <span class="tap-hint">введите ответ ниже или откройте готовый</span>
          </div>
          <div class="face back" aria-hidden="${revealed ? "false" : "true"}">
            <span class="kicker light">${dir === "ru-en" ? "английский" : "перевод"}</span>
            <span class="ru-big" lang="${dir === "ru-en" ? "en" : "ru"}">${esc(answer)}</span>
            ${dir === "ru-en" ? `<span class="say" style="color:#9ec0ff">${esc(word.say)} ${ipaHtml(word)}</span>` : ""}
            <span class="back-ex" lang="en">${esc(word.ex)}</span>
            <span class="back-ex-ru">${esc(word.exRu)}</span>
          </div>
        </div>
      </div>
      ${revealed ? verdictHtml : `
        <form class="card-answer" data-action-form="check-card">
          <label class="sr-only" for="card-guess">Ваш ответ</label>
          <input id="card-guess" data-card-input type="text" autocomplete="off" spellcheck="false" placeholder="${dir === "ru-en" ? "Напишите по-английски" : "Напишите перевод"}" value="${esc(state.cards.draft || "")}" />
        </form>
      `}
      <div class="card-actions">
        <button class="icon-btn" type="button" data-action="speak" data-say="${esc(word.en)}" aria-label="Произнести ${esc(word.en)}">${SPEAKER}</button>
        ${gradeButtons}
      </div>
      <p class="hintkeys">${revealed
        ? "Сверьте себя: стрелка влево — не помню, вправо — знаю"
        : "Enter — проверить, пробел — показать ответ"}</p>
    </div>
  `;
}

function reviewView() {
  if (!state.cards) initReviewCards();
  if (!state.cards.order.length) {
    return `
      ${backBar()}
      <section class="results paper border-glow-card">
        ${glowInner(`
          <p class="kicker">Слабые слова</p>
          <h2 class="display">Пока пусто</h2>
          <p class="lead">Отмечайте «Не помню» в карточках или ошибайтесь в тесте — слова появятся здесь.</p>
          <div class="actions">
            <button class="btn" type="button" data-action="nav" data-route="home">К урокам</button>
          </div>
        `)}
      </section>
    `;
  }
  return `
    ${backBar(`<button class="btn secondary" type="button" data-action="review">Обновить колоду</button>`)}
    <header class="topic-head">
      <p class="kicker">Повтор</p>
      <h1 class="display">Слабые слова</h1>
      <p class="lead">Колода из ошибок и «не помню».</p>
    </header>
    ${cardsView({ id: "review", words: [] })}
  `;
}

function quizBlock() {
  if (!state.quiz) return "";
  return `<div class="quiz">${state.quiz.done ? resultsView(state.quiz) : questionView(state.quiz)}</div>`;
}

function mixView() {
  if (!state.quiz) return homeView();
  return `
    ${backBar()}
    <header class="topic-head">
      <p class="kicker">Смесь из всех глав</p>
      <h1 class="display">${esc(state.quiz.title)}</h1>
    </header>
    <div class="quiz" style="margin-top:18px">${state.quiz.done ? resultsView(state.quiz) : questionView(state.quiz)}</div>
  `;
}

function questionView(quiz) {
  const item = quiz.items[quiz.index];
  const locked = quiz.picked != null;
  const ok = locked && quiz.picked === item.answer;
  const canHear = progress.autoSpeak || progress.manualSpeak;
  let prompt = "";
  if (item.type === "audio") {
    if (canHear && progress.manualSpeak) {
      prompt = `
        <p class="kicker">Что вы услышали?</p>
        <button class="icon-btn lg" type="button" data-action="speak" data-say="${esc(item.en)}" aria-label="Послушать ещё раз">${SPEAKER}</button>
        ${locked ? `<h2 class="en" lang="en">${esc(item.en)}</h2>` : `<p class="lead">Нажмите кнопку и выберите слово.</p>`}
      `;
    } else if (canHear && progress.autoSpeak) {
      prompt = `
        <p class="kicker">Что вы услышали?</p>
        ${locked ? `<h2 class="en" lang="en">${esc(item.en)}</h2>` : `<p class="lead">Слушайте и выберите слово.</p>`}
      `;
    } else {
      prompt = `
        <p class="kicker">Выберите перевод</p>
        <h2 class="en" lang="en">${esc(item.en)}</h2>
        <p class="lead">Звук выключен — слово показано текстом.</p>
      `;
    }
  } else if (item.type === "ru-en") {
    prompt = `<p class="kicker">Выберите по-английски</p><h2 class="display" style="font-size:clamp(32px,5vw,48px)">${esc(item.ru)}</h2>`;
  } else {
    prompt = `<p class="kicker">Выберите перевод</p><div class="word-visual">${picHtml(item.pic, item.en)}<h2 class="en" lang="en">${esc(item.en)}</h2></div>`;
  }
  const options = item.options.map((opt, index) => {
    let cls = "option";
    if (locked && opt === item.answer) cls += " is-right";
    else if (locked && opt === quiz.picked) cls += " is-wrong";
    const lang = item.type === "en-ru" ? "ru" : "en";
    return `
      <button class="${cls} border-glow-card" type="button" data-action="quiz-pick" data-i="${index}" ${locked ? "disabled" : ""}>
        ${glowInner(`
          <span class="opt-key">${index + 1}</span>
          <span lang="${lang}">${esc(opt)}</span>
        `)}
      </button>
    `;
  }).join("");
  const feedback = locked ? `
    <p class="feedback ${ok ? "ok" : "bad"}" role="status">${ok ? "Верно." : `Почти. Правильно: ${esc(item.answer)}`}</p>
    <p class="say">${esc(item.say)} ${item.ipa ? `<span class="ipa">${esc(item.ipa)}</span>` : ""}</p>
    <p class="ex" lang="en">${esc(item.ex)}</p>
    <p class="ex-ru">${esc(item.exRu)}</p>
    <div class="actions">
      <button class="btn" type="button" data-action="quiz-next">${quiz.index + 1 === quiz.items.length ? "Результат" : "Дальше"}</button>
      ${quiz.kind === "topic" && state.topicId ? `<button class="btn secondary" type="button" data-action="open" data-id="${state.topicId}" data-mode="learn">К главе</button>` : ""}
    </div>
  ` : "";
  return `
    <div class="quiz-top"><span>Вопрос ${quiz.index + 1} из ${quiz.items.length}</span><span>${quiz.score} верно</span></div>
    <div class="prompt paper border-glow-card">${glowInner(prompt)}</div>
    <div class="options">${options}</div>
    ${feedback}
  `;
}

function resultsView(quiz) {
  const total = quiz.items.length;
  const ratio = total ? quiz.score / total : 0;
  let text = "Это нормальный старт. Вернитесь к словам и послушайте их ещё раз.";
  if (ratio === 1) text = "Всё верно. Можно открыть следующую главу.";
  else if (ratio >= 0.7) text = "Хороший результат. Слова с ошибкой стоит ещё раз перевернуть в карточках.";
  const topicIndex = TOPICS.findIndex((topic) => topic.id === state.topicId);
  const next = quiz.kind === "topic" ? TOPICS[topicIndex + 1] : null;
  const nextButton = next ? `<button class="btn secondary" type="button" data-action="open" data-id="${next.id}">Дальше: ${esc(next.title)}</button>` : "";
  const cardsButton = quiz.kind === "topic" ? `<button class="btn secondary" type="button" data-action="cards-restart">Повторить карточки</button>` : "";
  const chapterButton = quiz.kind === "topic" && state.topicId
    ? `<button class="btn secondary" type="button" data-action="open" data-id="${state.topicId}" data-mode="learn">К главе</button>`
    : `<button class="btn secondary" type="button" data-action="nav" data-route="home">К урокам</button>`;
  const weakButton = weakCount()
    ? `<button class="btn secondary" type="button" data-action="review">Слабые слова</button>`
    : "";
  return `
    <section class="results paper border-glow-card">
      ${glowInner(`
        <p class="kicker">${esc(quiz.title)}</p>
        <h2 class="display">${quiz.score} из ${total}</h2>
        <p class="lead">${text}</p>
        <div class="actions">
          <button class="btn" type="button" data-action="quiz-restart">Ещё раз</button>
          ${cardsButton}
          ${weakButton}
          ${nextButton}
          ${chapterButton}
          <button class="btn ghost" type="button" data-action="quiz-leave">${quiz.kind === "topic" ? "К словам" : "На главную"}</button>
        </div>
      `)}
    </section>
  `;
}

function alphabetView() {
  const item = ALPHABET.find((letter) => letter.letter === state.letter) || ALPHABET[0];
  const note = item.note ? `<p class="ex-ru">${esc(item.note)}</p>` : "";
  return `
    ${backBar()}
    <header class="topic-head">
      <p class="kicker">26 букв</p>
      <h1 class="display">Алфавит</h1>
      <p class="lead">Нажмите букву — услышите её имя и слово-пример. Чтение американское.</p>
    </header>
    <section class="letter-detail paper border-glow-card" style="margin-top:18px">
      ${glowInner(`
        <div>
          <p class="giant" lang="en">${esc(item.letter)}</p>
          <p class="say">${esc(item.say)}</p>
        </div>
        <div>
          <h2 class="en" lang="en">${esc(item.word)}</h2>
          <p class="ru">${esc(item.ru)}</p>
          ${note}
        </div>
        <button class="icon-btn lg" type="button" data-action="speak" data-say="${esc(item.letter)}. ${esc(item.word)}" aria-label="Произнести букву ${esc(item.letter)}">${SPEAKER}</button>
      `)}
    </section>
    <div class="alpha-grid">
      ${ALPHABET.map((letter) => `
        <button class="letter-btn${letter.letter === item.letter ? " is-on" : ""}" type="button" data-action="letter" data-letter="${letter.letter}" aria-pressed="${letter.letter === item.letter ? "true" : "false"}">${letter.letter}</button>
      `).join("")}
    </div>
  `;
}

function progressView() {
  const totals = overall();
  const pct = totals.total ? Math.round((totals.known / totals.total) * 100) : 0;
  const run = streak();
  const review = suggestReview();
  const weak = weakCount();
  const reviewBlock = `
    <div class="actions">
      ${weak ? `<button class="btn" type="button" data-action="review">Слабые слова (${weak})</button>` : ""}
      ${review ? `<button class="btn secondary" type="button" data-action="open" data-id="${review.id}">Повторить: ${esc(review.title)}</button>` : ""}
    </div>
  `;
  const rows = TOPICS.map((topic) => {
    const stats = topicStats(topic);
    return `
      <button class="stat-row" type="button" data-action="open" data-id="${topic.id}">
        <strong>${esc(topic.title)}</strong>
        <span>${stats.known} / ${stats.total}</span>
        <span class="bar" aria-hidden="true"><span style="width:${stats.total ? Math.round((stats.known / stats.total) * 100) : 0}%"></span></span>
      </button>
    `;
  }).join("");
  const empty = totals.known === 0 ? `<p class="lead">Пока пусто. Откройте любую главу, переверните карточки или ответьте на тест.</p>` : "";
  return `
    ${backBar()}
    <header class="topic-head">
      <p class="kicker">Память браузера</p>
      <h1 class="display">${pct}%</h1>
      <p class="lead">${totals.known} из ${totals.total} слов в «знаю». Серия: ${run} ${plural(run, "день", "дня", "дней")}.</p>
      ${empty}
      ${reviewBlock}
    </header>
    <div class="stat-list" style="margin-top:18px">${rows}</div>
    <div class="transfer paper border-glow-card">
      ${glowInner(`
        <p class="kicker">Сохранить прогресс</p>
        <p class="lead">Экспорт в JSON — чтобы перенести «знаю» на другой компьютер или браузер.</p>
        <div class="actions">
          <button class="btn" type="button" data-action="export">Экспорт</button>
          <label class="btn secondary file-btn">Импорт<input type="file" accept="application/json,.json" data-action="import" hidden /></label>
        </div>
      `)}
    </div>
    <div class="reset-row">
      <button class="btn danger" type="button" data-action="reset">Сбросить прогресс</button>
    </div>
  `;
}

function suggestReview() {
  const started = TOPICS.filter((topic) => {
    const stats = topicStats(topic);
    return stats.known > 0 && stats.known < stats.total;
  });
  started.sort((a, b) => topicStats(a).known / a.words.length - topicStats(b).known / b.words.length);
  return started[0] || null;
}

function buildQuiz(entries, limit, meta) {
  const chosen = shuffle(entries).slice(0, limit);
  const types = ["en-ru", "ru-en", "audio"];
  const shift = Math.floor(Math.random() * types.length);
  return {
    items: chosen.map((entry, index) => makeItem(entry, entries, types[(index + shift) % types.length])),
    index: 0,
    picked: null,
    score: 0,
    done: false,
    title: meta.title,
    kind: meta.kind
  };
}

function makeItem(entry, pool, type) {
  const answer = type === "en-ru" ? entry.word.ru : entry.word.en;
  const field = type === "en-ru" ? "ru" : "en";
  const shuffledPool = shuffle(pool);
  const shuffledAll = shuffle(allEntries());
  const wrong = LOGIC.pickWrongOptions(answer, field, [shuffledPool, shuffledAll], 3);
  return {
    topicId: entry.topic.id,
    en: entry.word.en,
    ru: entry.word.ru,
    say: entry.word.say,
    ipa: entry.word.ipa || "",
    pic: entry.word.pic || "",
    ex: entry.word.ex,
    exRu: entry.word.exRu,
    type,
    answer,
    options: shuffle([answer, ...wrong])
  };
}

function initCards() {
  const topic = currentTopic();
  state.review = false;
  state.cards = {
    review: false,
    entries: topic.words.map((word) => ({ topic, word })),
    order: shuffle(topic.words.map((_, index) => index)),
    pos: 0,
    flipped: false,
    draft: "",
    verdict: null,
    repeated: {},
    yes: 0,
    no: 0,
    done: false
  };
}

function initReviewCards() {
  const entries = weakEntries();
  state.review = true;
  state.cards = {
    review: true,
    entries,
    order: shuffle(entries.map((_, index) => index)),
    pos: 0,
    flipped: false,
    draft: "",
    verdict: null,
    repeated: {},
    yes: 0,
    no: 0,
    done: !entries.length
  };
}

function initTopicQuiz() {
  const topic = currentTopic();
  const entries = topic.words.map((word) => ({ topic, word }));
  state.quiz = buildQuiz(entries, Math.min(8, entries.length), { title: topic.title, kind: "topic" });
}

function cardEntry() {
  if (!state.cards || state.cards.done) return null;
  return state.cards.entries[state.cards.order[state.cards.pos]] || null;
}

function cardWord() {
  const entry = cardEntry();
  return entry ? entry.word : null;
}

function openTopic(id, mode) {
  const topic = TOPICS.find((item) => item.id === id);
  if (!topic) return;
  state.route = "topic";
  state.topicId = id;
  state.mode = mode || "learn";
  state.review = false;
  state.cards = null;
  state.quiz = null;
  progress.last = id;
  if (state.mode === "cards") initCards();
  if (state.mode === "quiz") initTopicQuiz();
  save();
  render();
  if (state.mode === "cards") autoSpeakCard();
  voiceQuiz();
}

function setMode(mode) {
  if (!currentTopic() || mode === state.mode) return;
  if (mode === "cards") initCards();
  if (mode === "quiz" && !state.quiz) initTopicQuiz();
  state.mode = mode;
  state.route = "topic";
  state.review = false;
  render();
  if (mode === "cards" && state.cards && !state.cards.done) autoSpeakCard();
  if (mode === "quiz") voiceQuiz();
}

function autoSpeakCard() {
  const word = cardWord();
  if (word) speak(word.en, "auto");
}

function revealCard() {
  if (!state.cards || state.cards.done || state.cards.flipped) return;
  const input = app.querySelector("[data-card-input]");
  if (input) state.cards.draft = input.value;
  state.cards.flipped = true;
  state.cards.verdict = null;
  render();
}

function checkCardAnswer() {
  if (!state.cards || state.cards.done || state.cards.flipped) return;
  const entry = cardEntry();
  if (!entry) return;
  const input = app.querySelector("[data-card-input]");
  const draft = input ? input.value : state.cards.draft || "";
  state.cards.draft = draft;
  const dir = progress.cardDir === "ru-en" ? "ru-en" : "en-ru";
  const expected = dir === "ru-en" ? entry.word.en : entry.word.ru;
  const ok = LOGIC.answersMatch(draft, expected);
  state.cards.verdict = draft.trim() ? (ok ? "ok" : "bad") : null;
  state.cards.flipped = true;
  render();
}

function gradeCard(know) {
  const entry = cardEntry();
  if (!entry || !state.cards || !state.cards.flipped) return;
  const topic = entry.topic;
  const word = entry.word;
  const id = wordKey(topic.id, word.en);
  if (know) {
    setScore(topic.id, word.en, 2);
    clearWeak(topic.id, word.en);
    state.cards.yes += 1;
  } else {
    setScore(topic.id, word.en, 0);
    markWeak(topic.id, word.en);
    state.cards.no += 1;
    if (!state.cards.repeated[id]) {
      state.cards.repeated[id] = true;
      state.cards.order.push(state.cards.order[state.cards.pos]);
    }
  }
  touchDay();
  state.cards.pos += 1;
  state.cards.flipped = false;
  state.cards.draft = "";
  state.cards.verdict = null;
  if (state.cards.pos >= state.cards.order.length) state.cards.done = true;
  save();
  render();
  if (!state.cards.done) autoSpeakCard();
}

function startQuick() {
  state.quiz = buildQuiz(allEntries(), 5, { title: "Пять слов", kind: "mix" });
  state.route = "quiz";
  state.mode = "quiz";
  state.review = false;
  render();
  voiceQuiz();
}

function startReview() {
  state.route = "review";
  state.topicId = null;
  state.mode = "cards";
  initReviewCards();
  render();
  autoSpeakCard();
}

function pickAnswer(index) {
  const quiz = state.quiz;
  const item = quiz && quiz.items[quiz.index];
  if (!item || quiz.done || quiz.picked != null) return;
  if (!Number.isInteger(index) || index < 0 || index >= item.options.length) return;
  const choice = item.options[index];
  quiz.picked = choice;
  const correct = choice === item.answer;
  if (correct) {
    quiz.score += 1;
    if (scoreOf(item.topicId, item.en) + 1 >= 2) clearWeak(item.topicId, item.en);
  } else {
    markWeak(item.topicId, item.en);
  }
  setScore(item.topicId, item.en, scoreOf(item.topicId, item.en) + (correct ? 1 : -1));
  touchDay();
  save();
  render();
}

function nextQuestion() {
  const quiz = state.quiz;
  if (!quiz || quiz.picked == null) return;
  quiz.index += 1;
  quiz.picked = null;
  if (quiz.index >= quiz.items.length) quiz.done = true;
  render();
  voiceQuiz();
}

function voiceQuiz() {
  const quiz = state.quiz;
  if (!quiz || quiz.done || quiz.picked != null) return;
  const item = quiz.items[quiz.index];
  if (item && item.type === "audio") speak(item.en, "auto");
}

function restartQuiz() {
  if (!state.quiz) return;
  if (state.quiz.kind === "mix") {
    startQuick();
    return;
  }
  initTopicQuiz();
  state.mode = "quiz";
  state.route = "topic";
  render();
  voiceQuiz();
}

function leaveQuiz() {
  if (state.quiz && state.quiz.kind === "topic" && state.topicId) {
    state.mode = "learn";
    state.route = "topic";
  } else {
    state.route = "home";
  }
  render();
}

function restartCards() {
  if (state.route === "review" || state.review) {
    initReviewCards();
    state.route = "review";
    render();
    autoSpeakCard();
    return;
  }
  if (!currentTopic()) return;
  initCards();
  state.mode = "cards";
  state.route = "topic";
  render();
  autoSpeakCard();
}

function setCardDir(dir) {
  progress.cardDir = dir === "ru-en" ? "ru-en" : "en-ru";
  save();
  if (state.cards && !state.cards.done) {
    state.cards.flipped = false;
    state.cards.draft = "";
    state.cards.verdict = null;
  }
  render();
}

function exportProgress() {
  const payload = LOGIC.exportPayload(progress);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `hello-progress-${iso(new Date())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function importProgressFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      progress = LOGIC.importPayload(String(reader.result || ""));
      state.cards = null;
      state.quiz = null;
      save();
      render();
      window.alert("Прогресс импортирован.");
    } catch (err) {
      window.alert("Не удалось прочитать файл прогресса.");
    }
  };
  reader.readAsText(file);
}

function resetProgress() {
  const sure = window.confirm("Сбросить весь прогресс в этом браузере?");
  if (!sure) return;
  progress = LOGIC.blankProgress();
  state.cards = null;
  state.quiz = null;
  state.route = "progress";
  save();
  render();
}

function onChange(event) {
  const el = event.target;
  if (el && el.matches("input[type=file][data-action=import]")) {
    importProgressFile(el.files && el.files[0]);
    el.value = "";
  }
}

function onSubmit(event) {
  const form = event.target.closest("[data-action-form]");
  if (!form || !app.contains(form)) return;
  event.preventDefault();
  if (form.dataset.actionForm === "check-card") checkCardAnswer();
}

function onClick(event) {
  const el = event.target.closest("[data-action]");
  if (!el || !app.contains(el)) return;
  if (el.matches("input[type=file]")) return;
  const action = el.dataset.action;
  if (action === "nav") {
    state.route = el.dataset.route;
    state.review = false;
    if (state.route === "home") {
      state.cards = null;
      state.quiz = null;
    }
    render();
    return;
  }
  if (action === "open") return openTopic(el.dataset.id, el.dataset.mode || "learn");
  if (action === "toggle-auto") {
    progress.autoSpeak = !progress.autoSpeak;
    if (!progress.autoSpeak) stopSpeak();
    save();
    render();
    return;
  }
  if (action === "toggle-manual") {
    progress.manualSpeak = !progress.manualSpeak;
    if (!progress.manualSpeak) stopSpeak();
    save();
    render();
    return;
  }
  if (action === "dismiss-hint") {
    progress.hintHidden = true;
    save();
    render();
    return;
  }
  if (action === "speak") return speak(el.dataset.say, "manual");
  if (action === "mode") return setMode(el.dataset.mode);
  if (action === "reveal") return revealCard();
  if (action === "check-card") return checkCardAnswer();
  if (action === "know") return gradeCard(true);
  if (action === "again") return gradeCard(false);
  if (action === "cards-restart") return restartCards();
  if (action === "card-dir") return setCardDir(el.dataset.dir);
  if (action === "review") return startReview();
  if (action === "quiz-pick") return pickAnswer(Number(el.dataset.i));
  if (action === "quiz-next") return nextQuestion();
  if (action === "quiz-restart") return restartQuiz();
  if (action === "quiz-leave") return leaveQuiz();
  if (action === "export") return exportProgress();
  if (action === "letter") {
    state.letter = el.dataset.letter;
    render();
    const item = ALPHABET.find((letter) => letter.letter === state.letter);
    if (item) speak(`${item.letter}. ${item.word}`, "manual");
    return;
  }
  if (action === "reset") return resetProgress();
  if (action === "quick") return startQuick();
}

function onKey(event) {
  if (event.repeat) return;
  const tag = document.activeElement && document.activeElement.tagName;
  const inCardInput = document.activeElement && document.activeElement.matches("[data-card-input]");
  if (tag === "TEXTAREA") return;
  if (inCardInput) {
    if (event.key === "Enter") {
      event.preventDefault();
      checkCardAnswer();
    }
    return;
  }
  if (tag === "INPUT") return;
  const inQuiz = state.quiz && !state.quiz.done && (state.route === "quiz" || (state.route === "topic" && state.mode === "quiz"));
  if (inQuiz && state.quiz.picked == null && /^[1-4]$/.test(event.key)) {
    const item = state.quiz.items[state.quiz.index];
    const n = Number(event.key);
    if (item && n <= item.options.length) {
      event.preventDefault();
      pickAnswer(n - 1);
    }
    return;
  }
  if (inQuiz && state.quiz.picked != null && (event.key === "Enter" || event.key === "ArrowRight")) {
    event.preventDefault();
    nextQuestion();
    return;
  }
  const inCards = (state.route === "topic" && state.mode === "cards") || state.route === "review";
  if (!inCards || !state.cards || state.cards.done) return;
  if (state.cards.flipped && event.key === "ArrowRight") {
    event.preventDefault();
    gradeCard(true);
  } else if (state.cards.flipped && event.key === "ArrowLeft") {
    event.preventDefault();
    gradeCard(false);
  } else if (!state.cards.flipped && event.key === " ") {
    if (event.target.closest && event.target.closest("button, input")) return;
    event.preventDefault();
    revealCard();
  }
}
