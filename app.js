const DATA = window.HELLO_DATA;
const TOPICS = DATA.topics;
const ALPHABET = DATA.alphabet;
const STORAGE_KEY = "hello-english-v1";

const SPEAKER = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M4 9.5h3.2L12 5.2v13.6l-4.8-4.3H4z"/><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" d="M15.2 9.2a3.6 3.6 0 0 1 0 5.6M17.6 7a6.2 6.2 0 0 1 0 10"/></svg>';

const state = {
  route: "home",
  topicId: null,
  mode: "learn",
  cards: null,
  quiz: null,
  letter: "A"
};

let progress = load();
let scrollKey = "";

const app = document.getElementById("app");
app.addEventListener("click", onClick);
document.addEventListener("keydown", onKey);
if (window.speechSynthesis) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.addEventListener("voiceschanged", () => window.speechSynthesis.getVoices());
}
render();

function blankProgress() {
  return { scores: {}, days: [], speak: true, hintHidden: false, last: null };
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return blankProgress();
    const data = JSON.parse(raw);
    const base = blankProgress();
    if (!data || typeof data !== "object") return base;
    base.scores = data.scores && typeof data.scores === "object" ? data.scores : {};
    base.days = Array.isArray(data.days) ? data.days.filter((d) => typeof d === "string") : [];
    base.speak = data.speak !== false;
    base.hintHidden = Boolean(data.hintHidden);
    base.last = typeof data.last === "string" ? data.last : null;
    return base;
  } catch (err) {
    return blankProgress();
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
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function wordKey(topicId, en) {
  return `${topicId}::${en}`;
}

function scoreOf(topicId, en) {
  const n = Number(progress.scores[wordKey(topicId, en)] || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(2, n));
}

function setScore(topicId, en, value) {
  progress.scores[wordKey(topicId, en)] = Math.max(0, Math.min(2, value));
}

function statusOf(topicId, en) {
  const score = scoreOf(topicId, en);
  if (score >= 2) return { id: "known", label: "знаю" };
  if (score === 1) return { id: "learning", label: "учу" };
  return { id: "new", label: "новое" };
}

function topicStats(topic) {
  let known = 0;
  let learning = 0;
  topic.words.forEach((word) => {
    const score = scoreOf(topic.id, word.en);
    if (score >= 2) known += 1;
    else if (score === 1) learning += 1;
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

function speak(text, force) {
  if (!text || (!force && !progress.speak)) return;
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

function render() {
  const key = `${state.route}|${state.topicId}|${state.mode}|${state.quiz && state.quiz.done}|${state.cards && state.cards.done}`;
  const topic = currentTopic();
  const titles = {
    home: "Hello — английский с нуля",
    alphabet: "Алфавит — Hello",
    progress: "Прогресс — Hello",
    quiz: "Практика — Hello"
  };
  document.title = state.route === "topic" && topic ? `${topic.title} — Hello` : (titles[state.route] || titles.home);
  app.innerHTML = `${shell()}`;
  if (key !== scrollKey) {
    window.scrollTo(0, 0);
    scrollKey = key;
  }
}

function shell() {
  const current = state.route === "topic" || state.route === "quiz" ? "home" : state.route;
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
          <button class="sound" type="button" data-action="toggle-speak" aria-pressed="${progress.speak ? "true" : "false"}">
            Автозвук: ${progress.speak ? "вкл" : "выкл"}
          </button>
        </nav>
      </header>
      <main id="main">${view()}</main>
      <footer class="foot">Карманный разговорник для старта. Прогресс хранится только в этом браузере.</footer>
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
  const streakText = run
    ? `Серия: ${run} ${plural(run, "день", "дня", "дней")}`
    : "Серия начнётся с первого теста или карточек";
  const hint = progress.hintHidden ? "" : `
    <div class="banner">
      <p>Слушайте слово, переверните карточку и пройдите короткий тест. В карточках кнопка «Знаю» запоминает слово. В тесте слово становится выученным после двух верных ответов.</p>
      <button class="btn ghost" type="button" data-action="dismiss-hint">Скрыть</button>
    </div>`;
  return `
    ${hint}
    <section class="hero paper">
      <div class="hero-main">
        <p class="kicker">Сейчас</p>
        <h1 class="display" lang="en">${esc(greet.word.en)}</h1>
        <p class="lead">${esc(greet.word.ru)}</p>
        <p class="say">${esc(greet.word.say)}</p>
        <div class="actions">
          <button class="btn" type="button" data-action="speak" data-say="${esc(greet.word.en)}">Слушать</button>
          <button class="btn secondary" type="button" data-action="open" data-id="${next.id}">
            ${topicStats(next).known ? "Продолжить" : "Начать"}: ${esc(next.title)}
          </button>
          <button class="btn secondary" type="button" data-action="quick">5 вопросов</button>
        </div>
      </div>
      <div class="hero-side">
        <span class="stamp">A1 · start</span>
        <div class="ring" style="--p:${pct}" role="img" aria-label="Выучено ${pct} процентов">
          <div class="ring-hole">${pct}%</div>
        </div>
        <p>${totals.known} из ${totals.total} ${plural(totals.total, "слово", "слова", "слов")}</p>
        <p class="streak">${streakText}</p>
      </div>
    </section>
    <div class="section-head">
      <h2>Главы</h2>
      <p class="meta">${totals.known} уже в «знаю»</p>
    </div>
    <div class="chapters">
      ${TOPICS.map((topic, index) => chapterCard(topic, index)).join("")}
    </div>
    <section class="dayword paper">
      <div>
        <p class="kicker">Слово дня · ${esc(day.topic.title)}</p>
        <h2 class="en" lang="en">${esc(day.word.en)}</h2>
        <p class="say">${esc(day.word.say)}</p>
        <p class="ru">${esc(day.word.ru)}</p>
        <p class="ex" lang="en">${esc(day.word.ex)}</p>
        <p class="ex-ru">${esc(day.word.exRu)}</p>
      </div>
      <div class="day-actions">
        <button class="icon-btn" type="button" data-action="speak" data-say="${esc(day.word.en)}" aria-label="Произнести ${esc(day.word.en)}">${SPEAKER}</button>
        <button class="btn secondary" type="button" data-action="open" data-id="${day.topic.id}">К главе</button>
      </div>
    </section>
  `;
}

function chapterCard(topic, index) {
  const stats = topicStats(topic);
  const current = topic.id === progress.last ? '<span class="now">сейчас</span>' : "";
  return `
    <button class="chapter" type="button" data-action="open" data-id="${topic.id}">
      <span class="chapter-top">
        <span class="chapter-no">Глава ${pad(index + 1)}</span>
        <span class="emoji" aria-hidden="true">${topic.emoji}</span>
      </span>
      <span class="chapter-title">${esc(topic.title)}</span>
      <span class="blurb">${esc(topic.blurb)}</span>
      <span class="meta">${stats.known} из ${stats.total} знаю ${current}</span>
      <span class="bar" aria-hidden="true"><span style="width:${stats.total ? Math.round((stats.known / stats.total) * 100) : 0}%"></span></span>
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
    </div>
    ${state.mode === "cards" ? cardsView(topic) : state.mode === "quiz" ? quizBlock() : learnView(topic)}
  `;
}

function tab(mode, label) {
  return `<button type="button" role="tab" data-action="mode" data-mode="${mode}" aria-pressed="${state.mode === mode ? "true" : "false"}">${label}</button>`;
}

function learnView(topic) {
  const words = topic.words.map((word) => {
    const status = statusOf(topic.id, word.en);
    return `
      <article class="word paper">
        <div class="word-head">
          <div>
            <span class="pill ${status.id}">${status.label}</span>
            <h3 class="en" lang="en">${esc(word.en)}</h3>
            <p class="say">${esc(word.say)}</p>
          </div>
          <button class="icon-btn" type="button" data-action="speak" data-say="${esc(word.en)}" aria-label="Произнести ${esc(word.en)}">${SPEAKER}</button>
        </div>
        <p class="ru">${esc(word.ru)}</p>
        <p class="ex" lang="en">${esc(word.ex)}</p>
        <p class="ex-ru">${esc(word.exRu)}</p>
      </article>
    `;
  }).join("");
  return `<div class="stack"><aside class="note"><p>${esc(topic.note)}</p></aside>${words}</div>`;
}

function cardsView(topic) {
  if (!state.cards) return "";
  if (state.cards.done) {
    return `
      <section class="results paper">
        <p class="kicker">Колода пройдена</p>
        <h2 class="display">${state.cards.yes} ${plural(state.cards.yes, "раз", "раза", "раз")} «знаю»</h2>
        <p class="lead">«Не помню» нажали ${state.cards.no} ${plural(state.cards.no, "раз", "раза", "раз")}. Такие слова колода показывает ещё раз.</p>
        <div class="actions">
          <button class="btn" type="button" data-action="cards-restart">Ещё раз</button>
          <button class="btn secondary" type="button" data-action="mode" data-mode="quiz">К тесту</button>
        </div>
      </section>
    `;
  }
  const word = topic.words[state.cards.order[state.cards.pos]];
  if (!word) return "";
  const long = word.en.length > 16 ? " is-long" : "";
  const flipped = state.cards.flipped ? " is-flipped" : "";
  return `
    <div class="stage">
      <p class="counter">${state.cards.pos + 1} / ${state.cards.order.length}</p>
      <button class="flip${flipped}" type="button" data-action="flip">
        <span class="flip-inner">
          <span class="face" aria-hidden="${state.cards.flipped ? "true" : "false"}">
            <span class="kicker">английский</span>
            <span class="en${long}" lang="en">${esc(word.en)}</span>
            <span class="say">${esc(word.say)}</span>
            <span class="tap-hint">нажмите, чтобы перевести</span>
          </span>
          <span class="face back" aria-hidden="${state.cards.flipped ? "false" : "true"}">
            <span class="kicker light">перевод</span>
            <span class="ru-big">${esc(word.ru)}</span>
            <span class="back-ex" lang="en">${esc(word.ex)}</span>
            <span class="back-ex-ru">${esc(word.exRu)}</span>
          </span>
        </span>
      </button>
      <div class="card-actions">
        <button class="icon-btn" type="button" data-action="speak" data-say="${esc(word.en)}" aria-label="Произнести ${esc(word.en)}">${SPEAKER}</button>
        <button class="btn secondary" type="button" data-action="again">Не помню</button>
        <button class="btn good" type="button" data-action="know">Знаю</button>
      </div>
      <p class="hintkeys">Пробел — перевод, стрелка влево — не помню, вправо — знаю</p>
    </div>
  `;
}

function quizBlock() {
  if (!state.quiz) return "";
  return `<div class="quiz">${state.quiz.done ? resultsView(state.quiz) : questionView(state.quiz)}</div>`;
}

function mixView() {
  if (!state.quiz) return homeView();
  return `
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
  let prompt = "";
  if (item.type === "audio") {
    prompt = `
      <p class="kicker">Что вы услышали?</p>
      <button class="icon-btn lg" type="button" data-action="speak" data-say="${esc(item.en)}" aria-label="Послушать ещё раз">${SPEAKER}</button>
      ${locked ? `<h2 class="en" lang="en">${esc(item.en)}</h2>` : `<p class="lead">Нажмите кнопку и выберите слово.</p>`}
    `;
  } else if (item.type === "ru-en") {
    prompt = `<p class="kicker">Выберите по-английски</p><h2 class="display" style="font-size:clamp(32px,5vw,48px)">${esc(item.ru)}</h2>`;
  } else {
    prompt = `<p class="kicker">Выберите перевод</p><h2 class="en" lang="en">${esc(item.en)}</h2>`;
  }
  const options = item.options.map((opt, index) => {
    let cls = "option";
    if (locked && opt === item.answer) cls += " is-right";
    else if (locked && opt === quiz.picked) cls += " is-wrong";
    const lang = item.type === "en-ru" ? "ru" : "en";
    return `
      <button class="${cls}" type="button" data-action="quiz-pick" data-i="${index}" ${locked ? "disabled" : ""}>
        <span class="opt-key">${index + 1}</span>
        <span lang="${lang}">${esc(opt)}</span>
      </button>
    `;
  }).join("");
  const feedback = locked ? `
    <p class="feedback ${ok ? "ok" : "bad"}" role="status">${ok ? "Верно." : `Почти. Правильно: ${esc(item.answer)}`}</p>
    <p class="say">${esc(item.say)}</p>
    <p class="ex" lang="en">${esc(item.ex)}</p>
    <p class="ex-ru">${esc(item.exRu)}</p>
    <div class="actions">
      <button class="btn" type="button" data-action="quiz-next">${quiz.index + 1 === quiz.items.length ? "Результат" : "Дальше"}</button>
    </div>
  ` : "";
  return `
    <div class="quiz-top"><span>Вопрос ${quiz.index + 1} из ${quiz.items.length}</span><span>${quiz.score} верно</span></div>
    <div class="prompt paper">${prompt}</div>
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
  return `
    <section class="results paper">
      <p class="kicker">${esc(quiz.title)}</p>
      <h2 class="display">${quiz.score} из ${total}</h2>
      <p class="lead">${text}</p>
      <div class="actions">
        <button class="btn" type="button" data-action="quiz-restart">Ещё раз</button>
        ${cardsButton}
        ${nextButton}
        <button class="btn ghost" type="button" data-action="quiz-leave">${quiz.kind === "topic" ? "К словам" : "На главную"}</button>
      </div>
    </section>
  `;
}

function alphabetView() {
  const item = ALPHABET.find((letter) => letter.letter === state.letter) || ALPHABET[0];
  const note = item.note ? `<p class="ex-ru">${esc(item.note)}</p>` : "";
  return `
    <header class="topic-head">
      <p class="kicker">26 букв</p>
      <h1 class="display">Алфавит</h1>
      <p class="lead">Нажмите букву — услышите её имя и слово-пример. Чтение американское.</p>
    </header>
    <section class="letter-detail paper" style="margin-top:18px">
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
  const reviewBlock = review ? `
    <div class="actions">
      <button class="btn" type="button" data-action="open" data-id="${review.id}">Повторить: ${esc(review.title)}</button>
    </div>
  ` : "";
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
    <header class="topic-head">
      <p class="kicker">Память браузера</p>
      <h1 class="display">${pct}%</h1>
      <p class="lead">${totals.known} из ${totals.total} слов в «знаю». Серия: ${run} ${plural(run, "день", "дня", "дней")}.</p>
      ${empty}
      ${reviewBlock}
    </header>
    <div class="stat-list" style="margin-top:18px">${rows}</div>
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
  const wrong = [];
  const seen = new Set([answer]);
  const sources = [pool, allEntries()];
  sources.forEach((source) => {
    if (wrong.length >= 3) return;
    shuffle(source).forEach((other) => {
      if (wrong.length >= 3) return;
      const value = other.word[field];
      if (seen.has(value)) return;
      seen.add(value);
      wrong.push(value);
    });
  });
  return {
    topicId: entry.topic.id,
    en: entry.word.en,
    ru: entry.word.ru,
    say: entry.word.say,
    ex: entry.word.ex,
    exRu: entry.word.exRu,
    type,
    answer,
    options: shuffle([answer, ...wrong])
  };
}

function initCards() {
  const topic = currentTopic();
  state.cards = {
    order: shuffle(topic.words.map((_, index) => index)),
    pos: 0,
    flipped: false,
    repeated: {},
    yes: 0,
    no: 0,
    done: false
  };
}

function initTopicQuiz() {
  const topic = currentTopic();
  const entries = topic.words.map((word) => ({ topic, word }));
  state.quiz = buildQuiz(entries, Math.min(8, entries.length), { title: topic.title, kind: "topic" });
}

function cardWord() {
  const topic = currentTopic();
  if (!topic || !state.cards || state.cards.done) return null;
  return topic.words[state.cards.order[state.cards.pos]];
}

function openTopic(id, mode) {
  const topic = TOPICS.find((item) => item.id === id);
  if (!topic) return;
  state.route = "topic";
  state.topicId = id;
  state.mode = mode || "learn";
  state.cards = null;
  state.quiz = null;
  progress.last = id;
  if (state.mode === "cards") initCards();
  if (state.mode === "quiz") initTopicQuiz();
  save();
  render();
  if (state.mode === "cards") speak(cardWord().en, false);
  voiceQuiz();
}

function setMode(mode) {
  if (!currentTopic() || mode === state.mode) return;
  if (mode === "cards" && !state.cards) initCards();
  if (mode === "quiz" && !state.quiz) initTopicQuiz();
  state.mode = mode;
  state.route = "topic";
  render();
  if (mode === "cards" && state.cards && !state.cards.done) speak(cardWord().en, false);
  if (mode === "quiz") voiceQuiz();
}

function flipCard() {
  if (!state.cards || state.cards.done) return;
  state.cards.flipped = !state.cards.flipped;
  render();
}

function gradeCard(know) {
  const word = cardWord();
  const topic = currentTopic();
  if (!word || !topic) return;
  const id = wordKey(topic.id, word.en);
  if (know) {
    setScore(topic.id, word.en, 2);
    state.cards.yes += 1;
  } else {
    setScore(topic.id, word.en, 0);
    state.cards.no += 1;
    if (!state.cards.repeated[id]) {
      state.cards.repeated[id] = true;
      state.cards.order.push(state.cards.order[state.cards.pos]);
    }
  }
  touchDay();
  state.cards.pos += 1;
  state.cards.flipped = false;
  if (state.cards.pos >= state.cards.order.length) state.cards.done = true;
  save();
  render();
  if (!state.cards.done) speak(cardWord().en, false);
}

function startQuick() {
  state.quiz = buildQuiz(allEntries(), 5, { title: "Пять слов", kind: "mix" });
  state.route = "quiz";
  state.mode = "quiz";
  render();
  voiceQuiz();
}

function pickAnswer(index) {
  const quiz = state.quiz;
  const item = quiz && quiz.items[quiz.index];
  if (!item || quiz.done || quiz.picked != null) return;
  if (!Number.isInteger(index) || index < 0 || index >= item.options.length) return;
  const choice = item.options[index];
  quiz.picked = choice;
  const correct = choice === item.answer;
  if (correct) quiz.score += 1;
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
  if (item && item.type === "audio") speak(item.en, true);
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
  if (!currentTopic()) return;
  initCards();
  state.mode = "cards";
  state.route = "topic";
  render();
  const word = cardWord();
  if (word) speak(word.en, false);
}

function resetProgress() {
  const sure = window.confirm("Сбросить весь прогресс в этом браузере?");
  if (!sure) return;
  progress = blankProgress();
  state.cards = null;
  state.quiz = null;
  state.route = "progress";
  save();
  render();
}

function onClick(event) {
  const el = event.target.closest("[data-action]");
  if (!el || !app.contains(el)) return;
  const action = el.dataset.action;
  if (action === "nav") {
    state.route = el.dataset.route;
    render();
    return;
  }
  if (action === "open") return openTopic(el.dataset.id, el.dataset.mode || "learn");
  if (action === "toggle-speak") {
    progress.speak = !progress.speak;
    if (!progress.speak) stopSpeak();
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
  if (action === "speak") return speak(el.dataset.say, true);
  if (action === "mode") return setMode(el.dataset.mode);
  if (action === "flip") return flipCard();
  if (action === "know") return gradeCard(true);
  if (action === "again") return gradeCard(false);
  if (action === "cards-restart") return restartCards();
  if (action === "quiz-pick") return pickAnswer(Number(el.dataset.i));
  if (action === "quiz-next") return nextQuestion();
  if (action === "quiz-restart") return restartQuiz();
  if (action === "quiz-leave") return leaveQuiz();
  if (action === "letter") {
    state.letter = el.dataset.letter;
    render();
    const item = ALPHABET.find((letter) => letter.letter === state.letter);
    if (item) speak(`${item.letter}. ${item.word}`, true);
    return;
  }
  if (action === "reset") return resetProgress();
  if (action === "quick") return startQuick();
}

function onKey(event) {
  if (event.repeat) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;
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
  if (state.route !== "topic" || state.mode !== "cards" || !state.cards || state.cards.done) return;
  if (event.key === "ArrowRight") {
    event.preventDefault();
    gradeCard(true);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    gradeCard(false);
  } else if (event.key === " " || event.key === "Enter") {
    if (event.target.closest && event.target.closest("button")) return;
    event.preventDefault();
    flipCard();
  }
}
