(function (root) {
  function wordKey(topicId, en) {
    return `${topicId}::${en}`;
  }

  function clampScore(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(2, n));
  }

  function normalizeAnswer(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[?.!,…:;'"«»„“”]/g, "")
      .replace(/\s+/g, " ");
  }

  function answersMatch(guess, expected) {
    const a = normalizeAnswer(guess);
    const b = normalizeAnswer(expected);
    if (!a || !b) return false;
    if (a === b) return true;
    const strip = (s) => s.replace(/^(a|an|the)\s+/i, "");
    return strip(a) === strip(b);
  }

  function pickWrongOptions(answer, field, pools, limit) {
    const wrong = [];
    const seen = new Set([answer]);
    pools.forEach((pool) => {
      if (wrong.length >= limit) return;
      pool.forEach((entry) => {
        if (wrong.length >= limit) return;
        const value = entry.word[field];
        if (seen.has(value)) return;
        seen.add(value);
        wrong.push(value);
      });
    });
    return wrong;
  }

  function shuffleInPlace(list, random) {
    const rnd = random || Math.random;
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rnd() * (i + 1));
      const tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  function blankProgress() {
    return {
      scores: {},
      days: [],
      weak: {},
      autoSpeak: true,
      manualSpeak: true,
      cardDir: "en-ru",
      hintHidden: false,
      last: null
    };
  }

  function migrateProgress(data) {
    const base = blankProgress();
    if (!data || typeof data !== "object") return base;
    base.scores = data.scores && typeof data.scores === "object" ? data.scores : {};
    base.days = Array.isArray(data.days) ? data.days.filter((d) => typeof d === "string") : [];
    base.weak = data.weak && typeof data.weak === "object" ? data.weak : {};
    base.hintHidden = Boolean(data.hintHidden);
    base.last = typeof data.last === "string" ? data.last : null;
    base.cardDir = data.cardDir === "ru-en" ? "ru-en" : "en-ru";
    if (typeof data.autoSpeak === "boolean" || typeof data.manualSpeak === "boolean") {
      base.autoSpeak = data.autoSpeak !== false;
      base.manualSpeak = data.manualSpeak !== false;
    } else if (typeof data.speak === "boolean") {
      base.autoSpeak = data.speak;
      base.manualSpeak = data.speak;
    }
    return base;
  }

  function exportPayload(progress) {
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      progress: {
        scores: progress.scores || {},
        days: progress.days || [],
        weak: progress.weak || {},
        autoSpeak: progress.autoSpeak !== false,
        manualSpeak: progress.manualSpeak !== false,
        cardDir: progress.cardDir === "ru-en" ? "ru-en" : "en-ru",
        hintHidden: Boolean(progress.hintHidden),
        last: typeof progress.last === "string" ? progress.last : null
      }
    };
  }

  function importPayload(raw) {
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    const source = data && data.progress ? data.progress : data;
    return migrateProgress(source);
  }

  root.HELLO_LOGIC = {
    wordKey,
    clampScore,
    normalizeAnswer,
    answersMatch,
    pickWrongOptions,
    shuffleInPlace,
    blankProgress,
    migrateProgress,
    exportPayload,
    importPayload
  };
})(typeof window !== "undefined" ? window : globalThis);
