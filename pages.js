(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const mainColumn = $(".main-column");
  if (!mainColumn) return;

  /* ============ 1. Build the new sections ============ */
  const promo = document.createElement("section");
  promo.id = "examPromo";
  promo.className = "ex-promo";
  promo.innerHTML = `<span class="ex-promo-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 3h6v3H9z"/><path d="M7 5H5.8A1.8 1.8 0 0 0 4 7v12.2A1.8 1.8 0 0 0 5.8 21h12.4a1.8 1.8 0 0 0 1.8-1.8V7A1.8 1.8 0 0 0 18.2 5H17"/><path d="m8.5 14 2.2 2.2L15.5 12"/></svg></span>
    <div class="ex-promo-text"><span class="section-kicker">JAMB PRACTICE</span><h2>Practise like it's the real exam</h2><p>Choose your subjects, then sit a timed JAMB mock.</p></div>
    <button class="ex-promo-btn" type="button" data-nav="exams">Start practice <span aria-hidden="true">→</span></button>`;
  const hero = $(".hero-card");
  if (hero) hero.after(promo); else mainColumn.prepend(promo);

  const practice = document.createElement("section");
  practice.id = "practicePage";
  practice.className = "ex-page";
  practice.innerHTML = `<div class="section-heading"><div><span class="section-kicker">TEST YOURSELF</span><h2>Practice</h2></div></div>
    <div class="ex-card-row">
      <article class="ex-card"><h3>Mini quiz</h3><p>A few quick questions on your subjects. Uses one AI session.</p><button class="flashcard-primary-button" type="button" id="practiceStartMini">Start a mini quiz</button></article>
      <article class="ex-card"><h3>JAMB exam practice</h3><p>Choose your subject combination and sit a timed mock exam.</p><button class="flashcard-primary-button" type="button" data-nav="exams">Open JAMB exams</button></article>
    </div>`;
  practice.addEventListener("click", (ev) => {
    if (ev.target.closest("#practiceStartMini")) $("#practiceCardButton")?.click();
  });
  mainColumn.append(practice);

  const root = document.createElement("section");
  root.id = "examsPage";
  root.className = "ex-page";
  mainColumn.append(root);

  /* ============ 2. Page switching ============ */
  const PAGES = {
    home: { title: "Overview", show: [".welcome-row", ".hero-card", "#examPromo", ".stat-grid", ".week-card", ".plan-card", ".usage-card", ".tutor-card", ".mini-practice-card", ".sidebar-quote"] },
    subjects: { title: "My subjects", show: [".subjects-section"] },
    practice: { title: "Practice", show: ["#practicePage"] },
    planner: { title: "Study planner", show: [".plan-card", ".week-card"] },
    flashcards: { title: "Flashcards", show: [".flashcards-section"] },
    exams: { title: "JAMB exams", show: ["#examsPage"] }
  };

  Object.entries(PAGES).forEach(([page, cfg]) => cfg.show.forEach((sel) => $$(sel).forEach((el) => {
    const set = new Set((el.dataset.pages || "").split(" ").filter(Boolean));
    set.add(page);
    el.dataset.pages = [...set].join(" ");
  })));

  const practiceNav = $('.primary-nav [data-nav="practice"]');
  if (practiceNav) {
    const btn = document.createElement("button");
    btn.className = "nav-item";
    btn.dataset.nav = "exams";
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6v3H9z"/><path d="M7 5H5.8A1.8 1.8 0 0 0 4 7v12.2A1.8 1.8 0 0 0 5.8 21h12.4a1.8 1.8 0 0 0 1.8-1.8V7A1.8 1.8 0 0 0 18.2 5H17"/><path d="m8.5 14 2.2 2.2L15.5 12"/></svg><span>JAMB exams</span>';
    practiceNav.after(btn);
  }

  function go(page, push = true) {
    if (!PAGES[page]) page = "home";
    $$("[data-pages]").forEach((el) => el.classList.toggle("pg-hidden", !el.dataset.pages.split(" ").includes(page)));
    let visible = 0;
    $$(".main-column, .right-column").forEach((col) => {
      const hide = [...col.children].every((c) => c.classList.contains("pg-hidden"));
      col.classList.toggle("pg-hidden", hide);
      if (!hide) visible += 1;
    });
    const grid = $(".dashboard-grid");
    if (grid) grid.style.gridTemplateColumns = visible === 1 ? "minmax(0, 1fr)" : "";
    $$(".nav-item[data-nav], .mobile-nav-button[data-nav]").forEach((b) => {
      if (!PAGES[b.dataset.nav]) return;
      const on = b.dataset.nav === page;
      b.classList.toggle("active", on);
      if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    const crumb = $(".breadcrumb strong");
    if (crumb) crumb.textContent = PAGES[page].title;
    document.body.dataset.page = page;
    if (page === "subjects") closeTopics();
    if (push && location.hash !== "#" + page) history.pushState({ page }, "", "#" + page);
    window.scrollTo(0, 0);
    const area = $(".main-area");
    if (area) area.scrollTop = 0;
  }

  const pageFromHash = () => (PAGES[location.hash.slice(1)] ? location.hash.slice(1) : "home");

  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-nav]");
    if (!el || !PAGES[el.dataset.nav]) return;
    ev.preventDefault();
    ev.stopPropagation();
    go(el.dataset.nav);
  }, true);
  window.addEventListener("popstate", () => go(pageFromHash(), false));

  /* ============ 3. Settings tabs (Preferences / Appearance) ============ */
  const settingsForm = $("#settingsForm");
  if (settingsForm) {
    const themeBox = $(".theme-preferences", settingsForm);
    const saveBtn = $('button[type="submit"]', settingsForm);
    if (themeBox && saveBtn) {
      const title = $("#settingsTitle");
      if (title) title.textContent = "Settings";
      saveBtn.textContent = "Save changes";

      const tabs = document.createElement("div");
      tabs.className = "settings-tabs";
      tabs.setAttribute("role", "tablist");
      tabs.innerHTML = '<button type="button" class="settings-tab is-on" data-tab="preferences" role="tab" aria-selected="true">Preferences</button><button type="button" class="settings-tab" data-tab="appearance" role="tab" aria-selected="false">Appearance</button>';

      const prefsPane = document.createElement("div");
      prefsPane.className = "settings-pane";
      prefsPane.dataset.pane = "preferences";
      const lookPane = document.createElement("div");
      lookPane.className = "settings-pane";
      lookPane.dataset.pane = "appearance";
      lookPane.hidden = true;

      [...settingsForm.children].forEach((el) => {
        if (el === saveBtn) return;
        (el === themeBox ? lookPane : prefsPane).append(el);
      });
      settingsForm.insertBefore(tabs, saveBtn);
      settingsForm.insertBefore(prefsPane, saveBtn);
      settingsForm.insertBefore(lookPane, saveBtn);

      const showTab = (name) => {
        $$(".settings-tab", tabs).forEach((t) => {
          const on = t.dataset.tab === name;
          t.classList.toggle("is-on", on);
          t.setAttribute("aria-selected", String(on));
        });
        prefsPane.hidden = name !== "preferences";
        lookPane.hidden = name !== "appearance";
      };
      tabs.addEventListener("click", (ev) => {
        const t = ev.target.closest("[data-tab]");
        if (t) showTab(t.dataset.tab);
      });
      document.addEventListener("click", (ev) => {
        if (ev.target.closest("#settingsOpen, #profileSettings, #accountPreferences")) showTab("preferences");
      }, true);
    }
  }

  /* ============ 4. Subject topics ============ */
  const LANG = ["Alphabet & tones", "Grammar & sentence structure", "Vocabulary & everyday expressions", "Proverbs & sayings", "Comprehension", "Culture, customs & festivals"];
  const TOPICS = {
    "Mathematics": ["Number bases", "Fractions, decimals & percentages", "Indices & logarithms", "Surds", "Algebraic expressions", "Linear & quadratic equations", "Inequalities", "Sequences & series", "Variation", "Sets & Venn diagrams", "Angles & geometry", "Trigonometry", "Mensuration", "Statistics & probability", "Coordinate geometry", "Differentiation & integration"],
    "Further Mathematics": ["Matrices & determinants", "Vectors", "Binomial theorem", "Permutations & combinations", "Probability", "Differentiation", "Integration", "Statistics"],
    "Biology": ["Cell structure & function", "Classification of living things", "Nutrition", "Respiration", "Transport in plants & animals", "Excretion", "Reproduction", "Genetics & heredity", "Evolution", "Ecology", "Hormones & coordination"],
    "Chemistry": ["Atomic structure", "The periodic table", "Chemical bonding", "Acids, bases & salts", "The mole concept", "Gas laws", "Rates of reaction", "Chemical equilibrium", "Electrochemistry", "Hydrocarbons & organic chemistry", "Energy changes", "Metals & non-metals"],
    "Physics": ["Motion", "Forces & Newton's laws", "Work, energy & power", "Heat & temperature", "Waves & sound", "Light & optics", "Current electricity", "Magnetism & electromagnetism", "Atomic & nuclear physics", "Gravitation", "Pressure & fluids", "Simple machines"],
    "Computer Science": ["Computer hardware", "Software & operating systems", "Number systems", "Algorithms & flowcharts", "Programming basics", "Networks & the internet", "Databases", "Cybersecurity"],
    "Basic Science": ["Living & non-living things", "Matter & its states", "Energy & its forms", "Force & motion", "Earth & space", "The environment", "Health & hygiene"],
    "Agricultural Science": ["Soil science", "Crop production", "Animal husbandry", "Farm tools & machinery", "Agricultural economics", "Pests & diseases", "Forestry & fisheries"],
    "English": ["Comprehension", "Summary writing", "Lexis & structure", "Tenses & concord", "Oral English", "Essay writing", "Letter writing", "Figures of speech", "Punctuation"],
    "Literature": ["Poetry appreciation", "Prose analysis", "Drama", "Literary devices", "Themes & characterisation", "African literature", "Writing a literary essay"],
    "History": ["Pre-colonial Nigerian states", "The slave trade", "Colonial rule", "Nationalism & independence", "The Nigerian civil war", "The world wars", "Africa & the world"],
    "Geography": ["Map reading", "Weather & climate", "Landforms", "Vegetation zones", "Population", "Agriculture & industry", "Transport & trade", "Environmental issues"],
    "Government & Civics": ["Concepts of government", "Democracy", "The constitution", "Arms of government", "Federalism", "Political parties & elections", "Citizenship", "International organisations"],
    "French": ["Greetings & introductions", "Verbs & tenses", "Articles & nouns", "Everyday vocabulary", "Comprehension", "Pronouns"],
    "Yoruba": LANG,
    "Igbo": LANG,
    "Hausa": LANG,
    "Civic Education": ["Citizenship", "Human rights", "Rule of law", "Democracy & elections", "Corruption & ethics", "National symbols & values"],
    "Religious Studies": ["Creation & origins", "Prophets & leaders", "Teachings & moral values", "Worship & festivals", "Family & community life", "Religion & society"],
    "Art & Design": ["Elements & principles of design", "Drawing", "Colour theory", "Painting", "Printmaking", "Sculpture & craft", "History of art"],
    "Economics": ["Demand & supply", "Production", "Market structures", "National income", "Money & banking", "International trade", "Public finance", "Economic development"],
    "Accounting": ["Double-entry bookkeeping", "Ledgers & trial balance", "Final accounts", "Bank reconciliation", "Depreciation", "Partnership accounts", "Company accounts", "Control accounts"],
    "Commerce": ["Trade", "Retail & wholesale", "Business organisations", "Banking & insurance", "Transport & warehousing", "Advertising", "Consumer protection"],
    "Business Studies": ["The business environment", "Forms of business ownership", "Management", "Marketing", "Business communication", "Business finance"],
    "Financial Literacy": ["Budgeting", "Saving", "Borrowing & debt", "Investing basics", "Banking & mobile money", "Insurance", "Taxes", "Avoiding financial scams"],
    "Entrepreneurship": ["Finding a business idea", "Writing a business plan", "Funding a business", "Marketing", "Record keeping", "Customer service"],
    "Office Practice": ["Filing & records", "Office communication", "Office equipment", "Reception & meetings", "Handling mail", "Office ethics"]
  };

  const subjectGrid = $("#subjectGrid");
  let topicsEl = null;
  if (subjectGrid) {
    topicsEl = document.createElement("div");
    topicsEl.id = "topicsView";
    topicsEl.className = "tp-wrap pg-hidden";
    subjectGrid.after(topicsEl);

    subjectGrid.addEventListener("click", (ev) => {
      let card = ev.target;
      while (card && card.parentElement !== subjectGrid) card = card.parentElement;
      if (!card) return;
      const subject = subjectOfCard(card);
      if (!subject) return;
      ev.preventDefault();
      ev.stopPropagation();
      openTopics(subject);
    }, true);

    topicsEl.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-tp]");
      if (!b) return;
      if (b.dataset.tp === "back") closeTopics();
      else if (b.dataset.tp === "topic") startLearning(b.dataset.subject, b.dataset.topic);
    });
    topicsEl.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const topic = f.querySelector("input").value.trim();
      if (topic) startLearning(f.dataset.subject, topic);
    });
  }

  function subjectOfCard(card) {
    const tagged = card.dataset.subject || card.querySelector("[data-subject]")?.dataset.subject;
    if (tagged && TOPICS[tagged]) return tagged;
    const heads = $$("h1,h2,h3,h4,strong,b,[class*='name'],[class*='title']", card).map((e) => e.textContent.trim());
    for (const t of heads) if (TOPICS[t]) return t;
    const text = card.textContent;
    return Object.keys(TOPICS).filter((k) => text.includes(k)).sort((a, b) => b.length - a.length)[0] || null;
  }

  function openTopics(subject) {
    if (!topicsEl) return;
    const list = TOPICS[subject] || [];
    topicsEl.innerHTML = `
      <button type="button" class="tp-back" data-tp="back">← All subjects</button>
      <div class="tp-head"><span class="section-kicker">PICK A TOPIC</span><h3>${esc(subject)}</h3><p>Choose a topic and your AI tutor will teach it step by step. Each lesson uses one AI session.</p></div>
      <div class="tp-grid">${list.map((t, i) => `<button type="button" class="tp-card" data-tp="topic" data-subject="${esc(subject)}" data-topic="${esc(t)}"><span class="tp-num">${i + 1}</span><span class="tp-name">${esc(t)}</span><span class="tp-go" aria-hidden="true">→</span></button>`).join("")}</div>
      <form class="tp-custom" data-subject="${esc(subject)}"><input type="text" maxlength="100" placeholder="Or type any ${esc(subject)} topic…" aria-label="Type a topic" required><button type="submit" class="flashcard-primary-button">Start learning</button></form>`;
    topicsEl.classList.remove("pg-hidden");
    subjectGrid.classList.add("pg-hidden");
    window.scrollTo(0, 0);
  }

  function closeTopics() {
    if (!topicsEl) return;
    topicsEl.classList.add("pg-hidden");
    subjectGrid.classList.remove("pg-hidden");
  }

  function startLearning(subject, topic) {
    const prompt = 'Teach me "' + topic + '" in ' + subject + ". Start with the basics, use a simple example, and finish with one quick question to check my understanding.";
    const panel = $("#tutorPanel");
    if (panel && panel.getAttribute("aria-hidden") !== "false") $('.nav-item[data-nav="tutor"]')?.click();
    setTimeout(() => {
      const input = $("#tutorInput"), form = $("#tutorForm");
      if (!input || !form) return;
      input.value = prompt;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      if (form.requestSubmit) form.requestSubmit(); else $("#sendButton")?.click();
    }, 400);
  }

  /* ============ 5. JAMB exams (interface preview) ============ */
  const SUBJECTS = ["Mathematics", "Physics", "Chemistry", "Biology", "Literature in English", "Government", "Economics", "Commerce", "Accounting", "Geography", "Christian Religious Studies", "Islamic Religious Studies", "Agricultural Science", "History", "Computer Studies", "French"];
  const PRESETS = {
    Medicine: ["Biology", "Chemistry", "Physics"],
    Engineering: ["Mathematics", "Physics", "Chemistry"],
    Law: ["Literature in English", "Government", "Economics"],
    Accounting: ["Mathematics", "Economics", "Commerce"]
  };
  const MODES = {
    full: { label: "Full mock", detail: "180 questions · 2 hours", english: 60, other: 40, minutes: 120 },
    quick: { label: "Quick practice", detail: "40 questions · 30 minutes", english: 10, other: 10, minutes: 30 }
  };
  const LETTERS = ["A", "B", "C", "D"];
  const HKEY = "cognifyExamHistory";
  const S = { view: "setup", mode: "full", picked: [], exam: null, result: null, review: 0 };
  let timerId = null;

  // ---- Data layer: replace this function with the real question source later ----
  function getQuestions(subject, count) {
    return Array.from({ length: count }, (_, i) => ({
      q: "Sample " + subject + " question " + (i + 1) + ". Real JAMB questions will appear here once the question bank is connected.",
      options: ["First option", "Second option", "Third option", "Fourth option"],
      answer: (i * 7 + subject.length) % 4,
      explanation: "The explanation for this question will appear here."
    }));
  }

  const pad = (n) => String(n).padStart(2, "0");
  function fmt(ms) {
    const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return h ? h + ":" + pad(m) + ":" + pad(s) : pad(m) + ":" + pad(s);
  }
  const remaining = () => Math.max(0, S.exam.endsAt - Date.now());

  function loadHistory() {
    try { const v = JSON.parse(localStorage.getItem(HKEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
  }
  function saveHistory(r) {
    try {
      const list = loadHistory();
      list.unshift({ at: r.at, mode: r.mode, score: r.score, subjects: r.per.map((p) => p.name) });
      localStorage.setItem(HKEY, JSON.stringify(list.slice(0, 10)));
    } catch { /* storage unavailable */ }
  }

  function startTimer() { stopTimer(); timerId = setInterval(tick, 1000); }
  function stopTimer() { if (timerId) clearInterval(timerId); timerId = null; }
  function tick() {
    if (S.view !== "exam" || !S.exam) { stopTimer(); return; }
    const left = remaining();
    const el = $("#exTimer", root);
    if (el) { el.textContent = fmt(left); el.classList.toggle("ex-timer-low", left < 5 * 60000); }
    if (left <= 0) submit();
  }

  function startExam() {
    const m = MODES[S.mode];
    const names = ["Use of English", ...S.picked];
    const subjects = names.map((name, i) => ({ name, questions: getQuestions(name, i === 0 ? m.english : m.other) }));
    S.exam = { mode: S.mode, subjects, answers: {}, flags: {}, s: 0, q: 0, endsAt: Date.now() + m.minutes * 60000, confirming: false };
    S.view = "exam";
    startTimer();
    render();
  }

  function submit() {
    stopTimer();
    const e = S.exam;
    const per = e.subjects.map((sub, si) => {
      let correct = 0, answered = 0;
      sub.questions.forEach((q, qi) => {
        const a = e.answers[si + "-" + qi];
        if (a !== undefined) { answered += 1; if (a === q.answer) correct += 1; }
      });
      return { name: sub.name, total: sub.questions.length, correct, answered, score: Math.round((correct / sub.questions.length) * 100) };
    });
    S.result = { per, score: per.reduce((n, p) => n + p.score, 0), mode: e.mode, at: Date.now() };
    saveHistory(S.result);
    S.view = "result";
    render();
  }

  function setupView() {
    const picked = S.picked, left = 3 - picked.length, m = MODES[S.mode];
    const total = m.english + 3 * m.other;
    const hist = loadHistory().slice(0, 5);
    return `
      <div class="section-heading"><div><span class="section-kicker">UTME PRACTICE</span><h2>JAMB exams</h2></div></div>
      <p class="ex-banner">Preview mode: the questions are samples for now. Real past questions will be connected soon.</p>
      <div class="ex-panel"><h3>1. Choose your exam</h3>
        <div class="ex-modes">${Object.entries(MODES).map(([k, v]) => `<button type="button" class="ex-mode${S.mode === k ? " is-on" : ""}" data-act="mode" data-v="${k}"><strong>${v.label}</strong><span>${v.detail}</span></button>`).join("")}</div>
      </div>
      <div class="ex-panel"><h3>2. Choose your subject combination</h3>
        <p class="ex-hint" style="margin-top:0">Use of English is compulsory. Pick 3 more subjects${left > 0 ? " (" + left + " to go)" : ""}.</p>
        <div class="ex-presets"><span>Quick picks:</span>${Object.keys(PRESETS).map((k) => `<button type="button" class="ex-chip ex-chip-ghost" data-act="preset" data-v="${esc(k)}">${esc(k)}</button>`).join("")}</div>
        <div class="ex-chips"><span class="ex-chip is-locked">Use of English · required</span>${SUBJECTS.map((s) => {
          const on = picked.includes(s), full = !on && picked.length >= 3;
          return `<button type="button" class="ex-chip${on ? " is-on" : ""}" data-act="toggle" data-v="${esc(s)}"${full ? " disabled" : ""}>${esc(s)}</button>`;
        }).join("")}</div>
        <p class="ex-hint">Quick picks are only suggestions. Always confirm the subjects your course needs in the official JAMB brochure.</p>
      </div>
      <div class="ex-start"><p><strong>${m.label}</strong> · ${total} questions · ${m.minutes} minutes<br><span class="ex-hint">${picked.length === 3 ? "Use of English, " + esc(picked.join(", ")) : "Pick 3 subjects to continue"}</span></p>
        <button class="flashcard-primary-button" type="button" data-act="start"${picked.length === 3 ? "" : " disabled"}>Start exam</button></div>
      ${hist.length ? `<div class="ex-panel"><h3>Recent attempts</h3><ul class="ex-hist">${hist.map((h) => `<li><span>${new Date(h.at).toLocaleDateString()} · ${esc(MODES[h.mode] ? MODES[h.mode].label : "Exam")}</span><strong>${h.score} / 400</strong></li>`).join("")}</ul></div>` : ""}`;
  }

  function examView() {
    const e = S.exam, sub = e.subjects[e.s], q = sub.questions[e.q];
    const key = e.s + "-" + e.q, chosen = e.answers[key], flagged = e.flags[key];
    const answeredIn = (si) => e.subjects[si].questions.filter((_, qi) => e.answers[si + "-" + qi] !== undefined).length;
    const total = e.subjects.reduce((n, s) => n + s.questions.length, 0);
    const done = e.subjects.reduce((n, _, si) => n + answeredIn(si), 0);
    return `
      <div class="ex-bar">
        <div class="ex-tabs">${e.subjects.map((s, si) => `<button type="button" class="ex-tab${si === e.s ? " is-on" : ""}" data-act="subject" data-v="${si}">${esc(s.name)} <small>${answeredIn(si)}/${s.questions.length}</small></button>`).join("")}</div>
        <div class="ex-clock"><span id="exTimer" class="ex-timer${remaining() < 5 * 60000 ? " ex-timer-low" : ""}">${fmt(remaining())}</span><button type="button" class="flashcard-primary-button" data-act="ask-submit">Submit</button></div>
      </div>
      <div class="ex-layout">
        <section class="ex-question">
          <div class="ex-qhead"><span>Question ${e.q + 1} of ${sub.questions.length}</span><button type="button" class="ex-flag${flagged ? " is-on" : ""}" data-act="flag">${flagged ? "Flagged" : "Flag for review"}</button></div>
          <p class="ex-qtext">${esc(q.q)}</p>
          <div class="ex-options">${q.options.map((o, oi) => `<button type="button" class="ex-option${chosen === oi ? " is-on" : ""}" data-act="answer" data-v="${oi}"><b>${LETTERS[oi]}</b><span>${esc(o)}</span></button>`).join("")}</div>
          <div class="ex-nav">
            <button type="button" class="flashcard-secondary-button" data-act="prev"${e.q === 0 ? " disabled" : ""}>Previous</button>
            <button type="button" class="flashcard-secondary-button" data-act="clear"${chosen === undefined ? " disabled" : ""}>Clear answer</button>
            <button type="button" class="flashcard-primary-button" data-act="next"${e.q === sub.questions.length - 1 ? " disabled" : ""}>Next</button>
          </div>
        </section>
        <aside class="ex-palette"><h3>${esc(sub.name)}</h3>
          <div class="ex-grid">${sub.questions.map((_, qi) => {
            const k = e.s + "-" + qi, c = ["ex-num"];
            if (qi === e.q) c.push("is-current");
            if (e.answers[k] !== undefined) c.push("is-done");
            if (e.flags[k]) c.push("is-flag");
            return `<button type="button" class="${c.join(" ")}" data-act="goto" data-v="${qi}">${qi + 1}</button>`;
          }).join("")}</div>
          <p class="ex-key">Green: answered · Orange edge: flagged · Ring: current question</p>
        </aside>
      </div>
      ${e.confirming ? `<div class="ex-confirm"><div><h3>Submit your exam?</h3><p>You have answered ${done} of ${total} questions${total - done ? " (" + (total - done) + " unanswered)" : ""}. You can't change your answers after submitting.</p><div class="ex-nav"><button type="button" class="flashcard-secondary-button" data-act="cancel-submit">Keep going</button><button type="button" class="flashcard-primary-button" data-act="submit">Submit now</button></div></div></div>` : ""}`;
  }

  function resultView() {
    const r = S.result, pct = r.score / 400;
    const note = pct >= 0.75 ? "Strong result" : pct >= 0.5 ? "Good progress" : "Keep practising";
    return `
      <div class="section-heading"><div><span class="section-kicker">EXAM COMPLETE</span><h2>Your result</h2></div></div>
      <div class="ex-score"><span>Total score</span><strong>${r.score}<small> / 400</small></strong><em>${note}</em></div>
      <div class="ex-subjects">${r.per.map((p) => `<article class="ex-card"><h3>${esc(p.name)}</h3><strong>${p.score}<small> / 100</small></strong><div class="ex-meter"><span style="width:${p.score}%"></span></div><p>${p.correct} correct · ${p.answered - p.correct} wrong · ${p.total - p.answered} skipped</p></article>`).join("")}</div>
      <p class="ex-hint">Scores are estimated from the number of correct answers. JAMB's real scoring may differ.</p>
      <div class="ex-nav"><button type="button" class="flashcard-primary-button" data-act="review">Review answers</button><button type="button" class="flashcard-secondary-button" data-act="again">New exam</button></div>`;
  }

  function reviewView() {
    const e = S.exam, si = S.review, sub = e.subjects[si];
    return `
      <div class="section-heading"><div><span class="section-kicker">REVIEW</span><h2>Check your answers</h2></div><button type="button" class="flashcard-secondary-button" data-act="back-results">Back to result</button></div>
      <div class="ex-tabs">${e.subjects.map((s, i) => `<button type="button" class="ex-tab${i === si ? " is-on" : ""}" data-act="review-subject" data-v="${i}">${esc(s.name)}</button>`).join("")}</div>
      ${sub.questions.map((q, qi) => {
        const a = e.answers[si + "-" + qi];
        const status = a === undefined ? "skipped" : a === q.answer ? "correct" : "wrong";
        return `<article class="ex-rev"><div class="ex-revhead"><span>Question ${qi + 1}</span><em>${status}</em></div><p class="ex-qtext">${esc(q.q)}</p>
          <ul>${q.options.map((o, oi) => `<li class="${oi === q.answer ? "is-right" : ""}${oi === a && a !== q.answer ? " is-wrong" : ""}"><b>${LETTERS[oi]}</b>${esc(o)}${oi === q.answer ? " ✓" : ""}${oi === a && a !== q.answer ? " (your answer)" : ""}</li>`).join("")}</ul>
          <p class="ex-explain">${esc(q.explanation)}</p></article>`;
      }).join("")}`;
  }

  function render() {
    const views = { setup: setupView, exam: examView, result: resultView, review: reviewView };
    root.innerHTML = '<div class="ex-wrap">' + views[S.view]() + "</div>";
  }

  root.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const act = b.dataset.act, v = b.dataset.v, e = S.exam;
    switch (act) {
      case "mode": S.mode = v; break;
      case "toggle":
        if (S.picked.includes(v)) S.picked = S.picked.filter((x) => x !== v);
        else if (S.picked.length < 3) S.picked = [...S.picked, v];
        break;
      case "preset": S.picked = [...PRESETS[v]]; break;
      case "start": if (S.picked.length === 3) startExam(); return;
      case "subject": e.s = Number(v); e.q = 0; break;
      case "goto": e.q = Number(v); break;
      case "prev": e.q = Math.max(0, e.q - 1); break;
      case "next": e.q = Math.min(e.subjects[e.s].questions.length - 1, e.q + 1); break;
      case "answer": e.answers[e.s + "-" + e.q] = Number(v); break;
      case "clear": delete e.answers[e.s + "-" + e.q]; break;
      case "flag": {
        const k = e.s + "-" + e.q;
        if (e.flags[k]) delete e.flags[k]; else e.flags[k] = true;
        break;
      }
      case "ask-submit": e.confirming = true; break;
      case "cancel-submit": e.confirming = false; break;
      case "submit": submit(); return;
      case "review": S.view = "review"; S.review = 0; break;
      case "review-subject": S.review = Number(v); break;
      case "back-results": S.view = "result"; break;
      case "again": S.view = "setup"; S.exam = null; S.result = null; break;
    }
    render();
  });

  window.addEventListener("beforeunload", (ev) => {
    if (S.view === "exam") { ev.preventDefault(); ev.returnValue = ""; }
  });

   /* ============ 6. Remember light / dark mode ============ */
  (() => {
    const KEY = "cognifyThemeMode";
    const html = document.documentElement;
    const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
    const write = (v) => { try { localStorage.setItem(KEY, v); } catch { /* storage unavailable */ } };
    const remember = () => write(html.getAttribute("data-theme") || "light");
    let userChanged = false;

    const saved = read();
    if (saved) {
      if (html.getAttribute("data-theme") !== saved) html.setAttribute("data-theme", saved);
      if (["light", "dark", "custom"].includes(saved)) {
        $$(".theme-mode-option").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeMode === saved)));
      }
      // if the app puts its own default back a moment later, restore the saved mode
      const guard = new MutationObserver(() => {
        if (!userChanged && html.getAttribute("data-theme") !== saved) html.setAttribute("data-theme", saved);
      });
      guard.observe(html, { attributes: true, attributeFilter: ["data-theme"] });
      setTimeout(() => guard.disconnect(), 6000);
    }

    document.addEventListener("click", (ev) => {
      if (!ev.target.closest(".theme-mode-option, #themePaletteOptions, #customThemeControl")) return;
      userChanged = true;
      setTimeout(remember, 60);
    }, true);
    const picker = $("#customThemeColor");
    if (picker) picker.addEventListener("input", () => setTimeout(remember, 60));
  })();
    /* ============ 7. More sign-in methods (Apple, phone) ============ */
  (() => {
    const box = $(".google-sign-in");
    if (!box) return;
    const wrap = document.createElement("div");
    wrap.className = "alt-auth";
    wrap.hidden = true;
    wrap.innerHTML = `
      <button type="button" class="google-sign-in-button" id="appleSignInButton" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>
        <span>Continue with Apple</span>
      </button>
      <button type="button" class="google-sign-in-button" id="phoneSignInButton" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>
        <span>Continue with phone number</span>
      </button>
      <form class="settings-form alt-phone-form" id="phoneForm" hidden novalidate>
        <div id="phoneStepNumber">
          <label for="phoneInput">Phone number</label>
          <input id="phoneInput" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="0801 234 5678 or +234 801 234 5678">
          <label for="phoneName">Your name (new accounts only)</label>
          <input id="phoneName" maxlength="40" autocomplete="name" placeholder="What should we call you?">
          <button class="modal-primary" type="submit" id="phoneSendBtn">Send code</button>
        </div>
        <div id="phoneStepCode" hidden>
          <p class="alt-note" id="phoneSentNote"></p>
          <label for="phoneCode">6-digit code</label>
          <input id="phoneCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456">
          <button class="modal-primary" type="submit" id="phoneVerifyBtn">Verify and continue</button>
          <button class="account-signout" type="button" id="phoneBack">Use a different number</button>
        </div>
      </form>
      <p class="account-error" id="altAuthError" role="alert" hidden></p>`;
    box.append(wrap);

    const appleBtn = $("#appleSignInButton", wrap), phoneBtn = $("#phoneSignInButton", wrap);
    const form = $("#phoneForm", wrap), err = $("#altAuthError", wrap);
    const stepNumber = $("#phoneStepNumber", wrap), stepCode = $("#phoneStepCode", wrap);
    const showError = (m) => { err.textContent = m; err.hidden = !m; };
    let phone = "";

    async function post(url, body) {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      return data;
    }

    fetch("/api/auth/providers", { headers: { Accept: "application/json" } })
      .then((r) => r.json())
      .then((p) => { appleBtn.hidden = !p.apple; phoneBtn.hidden = !p.phone; wrap.hidden = !(p.apple || p.phone); })
      .catch(() => {});

    const q = new URLSearchParams(location.search);
    if (q.has("apple_error")) {
      showError("Apple sign-in didn't complete. Please try again or use another method.");
      history.replaceState(null, "", location.pathname + location.hash);
    }

    appleBtn.addEventListener("click", () => { location.href = "/auth/apple/start"; });
    phoneBtn.addEventListener("click", () => { form.hidden = !form.hidden; showError(""); });
    $("#phoneBack", wrap).addEventListener("click", () => { stepCode.hidden = true; stepNumber.hidden = false; showError(""); });

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      showError("");
      const sending = stepCode.hidden;
      const btn = sending ? $("#phoneSendBtn", wrap) : $("#phoneVerifyBtn", wrap);
      btn.disabled = true;
      try {
        if (sending) {
          const data = await post("/api/auth/phone/send", { phone: $("#phoneInput", wrap).value });
          phone = data.phone;
          $("#phoneSentNote", wrap).textContent = "We sent a code to " + phone + ". It expires in 10 minutes.";
          stepNumber.hidden = true;
          stepCode.hidden = false;
          $("#phoneCode", wrap).focus();
        } else {
          await post("/api/auth/phone/verify", { phone, code: $("#phoneCode", wrap).value, name: $("#phoneName", wrap).value });
          location.reload();
        }
      } catch (error) {
        showError(error.message);
      } finally {
        btn.disabled = false;
      }
    });
  })();
  render();
  go(pageFromHash(), false);
})();