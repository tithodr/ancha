/* Ancha — portal siswa: belajar (ringkasan, flashcard, peraga) + latihan soal */
(function () {
  'use strict';
  const A = window.Ancha;
  const { $, $$, esc, nl2br, LS, icon, mascot, toast, LETTERS, TYPES, TOOLS } = A;
  const app = document.getElementById('app');

  const S = {
    quizzes: [], loaded: false, loadError: false,
    name: LS.get('ancha.name', ''),
    view: 'home', quiz: null, run: null, result: null, hsel: null, hfilter: 'all',
    filter: 'Semua', search: '',
    deck: null, tool: 'sudut', T: { angle: 50, p: 6, l: 4, shape: 'rect', p2: 3, l2: 2, start: '07:20', end: '08:45', pick: 12, showPrime: false }
  };
  let timerId = null;

  /* ================= data ================= */
  async function loadQuizzes() {
    try {
      const r = await fetch('data/quizzes.json?v=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const db = await r.json();
      S.quizzes = (db.quizzes || []).map(A.normalizeQuiz).filter(Boolean);
      S.loadError = false;
    } catch (e) { S.quizzes = []; S.loadError = true; }
    S.loaded = true;
  }
  const lang = q => (q && q.spec && q.spec.language === 'en') ? 'en' : 'id';
  const PALETTE = ['lemon', 'sky', 'rose', 'peach', 'mint', 'lavender'];
  function hashStr(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  // tema bawaan (lavender) diganti warna per mata pelajaran supaya beranda berwarna-warni
  const themeOf = q => (q.theme && q.theme !== 'lavender') ? q.theme : PALETTE[parseInt(hashStr((q.subject || q.title || '').toLowerCase()), 36) % PALETTE.length];

  /* ---------- riwayat ---------- */
  const history = () => LS.get('ancha.history', []);
  const HIST_MAX = 60, HIST_DETAIL_MAX = 30;
  function saveHistory(h) {
    h = h.slice(0, HIST_MAX);
    h.forEach((x, i) => { if (i >= HIST_DETAIL_MAX && x.detail) delete x.detail; });
    for (let keep = HIST_DETAIL_MAX; keep >= 0; keep = keep > 5 ? keep - 5 : keep - 1) {
      h.forEach((x, i) => { if (i >= keep && x.detail) delete x.detail; });
      try { localStorage.setItem('ancha.history', JSON.stringify(h)); return true; } catch (e) { }
      if (keep === 0) break;
    }
    return false;
  }
  function bestScores() {
    const m = {};
    history().forEach(h => { if (m[h.quizId] == null || h.percent > m[h.quizId]) m[h.quizId] = h.percent; });
    return m;
  }

  /* ---------- progres belajar (materi dibaca, kartu dihafal) ---------- */
  const readMap = () => LS.get('ancha.read', {});
  const markRead = q => { const m = readMap(); m[q.id] = Date.now(); LS.set('ancha.read', m); };
  const boxes = q => (LS.get('ancha.cards', {})[q.id]) || {};
  function setBox(q, cardId, box) { const all = LS.get('ancha.cards', {}); all[q.id] = all[q.id] || {}; all[q.id][cardId] = box; LS.set('ancha.cards', all); }
  const mastered = q => { const b = boxes(q); return (q.cards || []).filter(c => (b[c.id] || 0) >= 1).length; };

  /* ---------- progres latihan tersimpan (lanjutkan) ---------- */
  const PROG_KEY = 'ancha.progress', PROG_TTL = 14 * 86400000, PROG_MAX = 6;
  const progKey = q => q._direct ? 'd' + hashStr(q.title + '|' + q.questions.map(x => x.question).join('|')) : q.id;
  function progAll() {
    const m = LS.get(PROG_KEY, {}), now = Date.now();
    Object.keys(m).forEach(k => { if (!m[k] || !m[k].run || now - (m[k].savedAt || 0) > PROG_TTL) delete m[k]; });
    return m;
  }
  function progGet(q) { return q ? progAll()[progKey(q)] || null : null; }
  function progDel(q, key) { const m = progAll(); delete m[key || progKey(q)]; LS.set(PROG_KEY, m); }
  function saveProgress() {
    const R = S.run, q = S.quiz;
    if (!R || !q || S.view !== 'play' || R.idx >= R.qs.length) return;
    const now = Date.now(), m = progAll();
    if (!R.pkey) R.pkey = progKey(q);
    m[R.pkey] = {
      savedAt: now, name: S.name,
      quiz: { ...q, questions: [], lesson: [], cards: [] },
      run: { ...R, elapsed: now - R.startedAt, qElapsed: now - R.qStart, remaining: R.deadline ? Math.max(0, R.deadline - now) : null }
    };
    Object.keys(m).sort((a, b) => m[b].savedAt - m[a].savedAt).slice(PROG_MAX).forEach(k => delete m[k]);
    try { localStorage.setItem(PROG_KEY, JSON.stringify(m)); } catch (e) { }
  }
  function resumeQuiz(p) {
    const now = Date.now(), r = p.run;
    if (!r.pkey && S.quiz) r.pkey = progKey(S.quiz);
    if (!S.quiz) { S.quiz = A.normalizeQuiz({ ...p.quiz, questions: r.qs }); if (p.quiz._direct) S.quiz._direct = true; }
    if (p.name) { S.name = p.name; LS.set('ancha.name', p.name); }
    S.run = {
      ...r,
      startedAt: now - (r.elapsed || 0),
      qStart: now - Math.min(r.qElapsed || 0, S.quiz.scoring.timerMode === 'perQuestion' ? S.quiz.scoring.timerPerQuestion * 1000 - 3000 : Infinity),
      deadline: r.remaining != null ? now + Math.max(r.remaining, 5000) : null
    };
    ['elapsed', 'qElapsed', 'remaining'].forEach(k => delete S.run[k]);
    if (S.run.revealed || S.run.answers[S.run.idx]) {
      S.run.idx++; S.run.sel = null; S.run.revealed = false; S.run.qStart = now;
      if (S.run.idx >= S.run.qs.length) { S.view = 'play'; return finish(); }
    }
    go('play', { push: false });
    startTimer();
    toast(`Lanjut dari soal ${S.run.idx + 1} 👍`);
  }
  function pendingList() {
    const m = progAll();
    return Object.entries(m).map(([k, p]) => {
      const live = !p.quiz._direct && S.quizzes.find(x => x.id === k);
      if (!p.quiz._direct && S.loaded && (!live || !A.isActive(live))) return null;
      return { key: k, p };
    }).filter(Boolean).sort((a, b) => b.p.savedAt - a.p.savedAt);
  }
  window.addEventListener('pagehide', saveProgress);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveProgress(); });
  const progDone = p => p.run.answers.filter(Boolean).length;
  const progNext = p => Math.min(p.run.qs.length, (p.run.revealed ? p.run.idx + 2 : p.run.idx + 1));
  function ago(t) {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'baru saja'; if (m < 60) return m + ' menit lalu';
    const h = Math.round(m / 60); if (h < 24) return h + ' jam lalu';
    return Math.round(h / 24) + ' hari lalu';
  }

  /* ================= router (alamat bisa di-refresh & dibagikan) ================= */
  const URL_VIEWS = { hub: '', lesson: 'materi', cards: 'kartu', tools: 'peraga', tool: 'peraga', history: 'riwayat', hdetail: 'riwayat' };
  function buildUrl(view) {
    const url = new URL(location.href);
    url.search = ''; url.hash = '';
    const q = S.quiz;
    if (['hub', 'lesson', 'cards', 'play', 'result'].includes(view) && q) {
      if (q._direct) url.hash = S.directHash || '';
      else url.searchParams.set('k', q.id);
    }
    const v = URL_VIEWS[view];
    if (v) url.searchParams.set('v', v);
    if (view === 'tool') url.searchParams.set('t', S.tool);
    if (view === 'hdetail') url.searchParams.set('i', S.hsel);
    return url;
  }
  function go(view, opts = {}) {
    stopTimer(); A.stopSpeak();
    S.view = view;
    if (opts.push !== false && view !== 'play' && view !== 'result') {
      try { window.history[opts.replace ? 'replaceState' : 'pushState']({ view }, '', buildUrl(view)); } catch (e) { }
    }
    render();
    if (!opts.keepScroll) window.scrollTo(0, 0);
  }
  function fromUrl() {
    const p = new URLSearchParams(location.search);
    const k = p.get('k'), v = p.get('v');
    if (k) {
      const q = S.quizzes.find(x => x.id === k);
      if (q) S.quiz = q; else if (S.loaded) { toast('Topik tidak ditemukan', 'error'); S.quiz = null; }
    } else if (!(S.quiz && S.quiz._direct && location.hash.startsWith('#d='))) S.quiz = null;
    if (S.quiz) S.view = v === 'materi' && S.quiz.lesson.length ? 'lesson' : v === 'kartu' && S.quiz.cards.length ? 'cards' : 'hub';
    else if (v === 'peraga') { const t = p.get('t'); if (t && TOOLS[t]) { S.tool = t; S.view = 'tool'; } else S.view = 'tools'; }
    else if (v === 'riwayat') { const i = p.get('i'); if (i != null && history()[+i]) { S.hsel = +i; S.view = 'hdetail'; } else S.view = 'history'; }
    else S.view = 'home';
    if (S.view === 'cards') startDeck(false);
  }
  window.addEventListener('popstate', async () => {
    if (S.view === 'play') {
      // tetap di halaman soal sampai siswa memilih keluar
      try { window.history.pushState({ view: 'play' }, '', buildUrl('hub')); } catch (e) { }
      if (await A.confirmSheet({ title: 'Keluar dari latihan?', text: 'Tenang, jawabanmu sudah tersimpan. Kamu bisa lanjutkan nanti dari soal ini.', ok: 'Keluar', mood: 'sad' })) { saveProgress(); stopTimer(); go('hub', { replace: true }); }
      return;
    }
    A.stopSpeak(); stopTimer();
    fromUrl(); render();
  });

  /* ================= render ================= */
  const VIEWS = {};
  function render() {
    const v = VIEWS[S.view] || VIEWS.home;
    app.innerHTML = v();
    afterRender();
  }

  /* ---------- potongan UI bersama ---------- */
  const speakBtn = (text, lg, cls = '') => A.canSpeak() ? `<button class="speak ${cls}" data-act="speak" data-lang="${lg}" data-text="${esc(text)}" aria-label="Dengarkan">${icon('volume', 'sm')}</button>` : '';
  function homeHeader() {
    return `<header class="hello">
      <button class="avatar" data-act="edit-name" aria-label="Ganti nama">${mascot('happy', 46)}</button>
      <button class="hello-txt" data-act="edit-name"><span>Halo 👋</span><b>${S.name ? esc(S.name) : 'Isi namamu'}</b></button>
      <div class="spacer"></div>
      <button class="round" data-act="menu" aria-label="Menu">${icon('menu')}</button>
    </header>`;
  }
  function subHeader(title, back, right = '') {
    return `<header class="subhead">
      <button class="round" data-act="nav" data-to="${back}" aria-label="Kembali">${icon('back')}</button>
      <h1>${esc(title)}</h1>
      ${right || '<span class="round ghost"></span>'}
    </header>`;
  }
  function bottomNav(active) {
    const items = [['home', 'home', 'Beranda'], ['tools', 'shapes', 'Peraga'], ['history', 'history', 'Riwayat'], ['me', 'user', 'Nama']];
    return `<nav class="bnav" aria-label="Navigasi"><div class="bnav-in">${items.map(([k, ic, lb]) => `<button class="${k === active ? 'on' : ''}" data-act="${k === 'me' ? 'edit-name' : 'nav'}" data-to="${k}" aria-label="${lb}" ${k === active ? 'aria-current="page"' : ''}>${icon(ic)}<span>${lb}</span></button>`).join('')}</div></nav>`;
  }
  const scoreBg = p => p >= 75 ? 'var(--mint-soft)' : p >= 50 ? 'var(--sun-soft)' : 'var(--rose-soft)';
  const fmtAt = t => new Date(t).toLocaleString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  /* ================= BERANDA ================= */
  VIEWS.home = function () {
    const active = S.quizzes.filter(A.isActive);
    const subjects = ['Semua', ...new Set(active.map(q => q.subject).filter(Boolean))];
    if (!subjects.includes(S.filter)) S.filter = 'Semua';
    return `<main class="wrap has-nav">
      ${homeHeader()}
      <h1 class="big-title">Siap belajar<br>hari ini?</h1>
      ${subjects.length > 2 ? `<div class="scroll-x chips" role="tablist">${subjects.map(s => `<button class="chip ${s === S.filter ? 'on' : ''}" data-act="filter" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
      <div id="feat">${featureHTML(active)}</div>
      ${active.length > 6 ? `<label class="search"><span class="sr">Cari topik</span>${icon('search')}<input class="input" id="search" type="search" placeholder="Cari topik…" value="${esc(S.search)}" autocomplete="off"></label>` : ''}
      <div id="grid">${gridHTML()}</div>
      <button class="tease" data-act="nav" data-to="tools">
        <span class="tease-ic">${icon('shapes')}</span>
        <span class="grow"><b>Peraga interaktif</b><span>Putar sudut, ubah luas bangun, hitung durasi jam, dan cari bilangan prima.</span></span>
        <span class="tease-go">${icon('play', 'sm')}</span>
      </button>
      <footer class="foot"><a href="admin.html">Masuk CMS</a></footer>
    </main>${bottomNav('home')}`;
  };
  function featureHTML(active) {
    if (!S.loaded) return '<div class="skel" style="height:230px;border-radius:32px"></div>';
    const pend = pendingList()[0];
    if (pend) {
      const p = pend.p, done = progDone(p), n = p.run.qs.length;
      return `<section class="feature t-${themeOf(p.quiz)}">
        <div class="feature-txt">
          <h2>Lanjutkan ${esc(p.quiz.title)}</h2>
          <ul class="ticks"><li>Sudah ${done} dari ${n} soal</li><li>Terakhir ${esc(ago(p.savedAt))}</li><li>Jawabanmu aman tersimpan</li></ul>
        </div>
        <div class="feature-art">${mascot('cheer', 130)}</div>
        <div class="progress dark"><i style="width:${done / n * 100}%"></i></div>
        <button class="cta" data-act="resume-key" data-k="${esc(pend.key)}"><span class="cta-dot">${icon('play', 'sm')}</span><span>Lanjutkan soal ${progNext(p)}</span><span class="cta-arrows">›››</span></button>
      </section>`;
    }
    const pool = active.filter(q => S.filter === 'Semua' || q.subject === S.filter);
    const q = pool.slice().sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''))[0];
    if (!q) return '';
    return `<section class="feature t-${themeOf(q)}">
      <div class="feature-txt">
        <h2>Persiapan ${esc(q.title)}</h2>
        <ul class="ticks">
          ${q.lesson.length ? `<li>${q.lesson.length} ringkasan materi</li>` : ''}
          ${q.cards.length ? `<li>${q.cards.length} flashcard</li>` : ''}
          ${q.questions.length ? `<li>${q.questions.length} soal latihan</li>` : ''}
        </ul>
      </div>
      <div class="feature-art"><span class="feature-emoji">${esc(q.emoji)}</span>${mascot('happy', 104)}</div>
      <button class="cta" data-act="open" data-id="${esc(q.id)}"><span class="cta-dot">${icon('play', 'sm')}</span><span>Mulai belajar</span><span class="cta-arrows">›››</span></button>
    </section>`;
  }
  function gridHTML() {
    if (!S.loaded) return `<div class="topic-list">${'<div class="skel" style="height:150px;border-radius:28px"></div>'.repeat(3)}</div>`;
    const active = S.quizzes.filter(A.isActive);
    const best = bestScores();
    const term = S.search.trim().toLowerCase();
    const list = active.filter(q => (S.filter === 'Semua' || q.subject === S.filter) && (!term || `${q.title} ${q.subject} ${q.level}`.toLowerCase().includes(term)));
    if (!active.length) return `<div class="empty card">${mascot('think', 90)}<h3>${S.loadError ? 'Topik belum bisa dimuat' : 'Belum ada topik aktif'}</h3>
      <p class="muted small">${S.loadError ? 'Periksa koneksi internet, lalu coba lagi.' : 'Topik baru muncul di sini setelah gurumu menerbitkannya.'}</p>
      ${S.loadError ? `<button class="btn btn-primary" data-act="reload">${icon('refresh', 'sm')} Coba lagi</button>` : ''}</div>`;
    if (!list.length) return `<div class="empty">${mascot('think', 72)}<p class="muted">Tidak ada topik yang cocok.</p></div>`;
    return `<h2 class="list-title">${S.filter === 'Semua' ? 'Semua topik' : esc(S.filter)}</h2>
    <div class="topic-list">${list.map(q => `
      <button class="topic t-${themeOf(q)}" data-act="open" data-id="${esc(q.id)}">
        <span class="topic-ic">${esc(q.emoji)}</span>
        <span class="topic-body">
          <b>${esc(q.title)}</b>
          <span class="topic-sub">${esc([q.subject, q.level].filter(Boolean).join(', ') || 'Latihan')}</span>
          <span class="tags">
            ${q.lesson.length ? '<span>Materi</span>' : ''}${q.cards.length ? '<span>Flashcard</span>' : ''}${q.questions.length ? `<span>${q.questions.length} soal</span>` : ''}
          </span>
        </span>
        ${best[q.id] != null ? `<span class="topic-best">★ ${best[q.id]}</span>` : ''}
        <span class="topic-big" aria-hidden="true">${esc(q.emoji)}</span>
      </button>`).join('')}</div>`;
  }

  /* ================= HUB TOPIK: 1 materi → 2 flashcard → 3 latihan ================= */
  VIEWS.hub = function () {
    const q = S.quiz, sc = q.scoring;
    const expired = A.isExpired(q), inactive = q.active === false;
    const prog = progGet(q), best = bestScores()[q.id];
    const read = !!readMap()[q.id], mast = mastered(q);
    const steps = [];
    if (q.lesson.length) steps.push(`<article class="step t-sky">
        <div class="step-head"><span class="step-ic">${icon('book')}</span><div class="grow"><h3>Ringkasan materi</h3><p>Baca konsep inti, contoh soal, dan jebakan yang sering muncul.</p></div>${read ? '<span class="done">✓</span>' : ''}</div>
        <div class="tags">${q.lesson.slice(0, 4).map(s => `<span>${esc(s.title)}</span>`).join('')}${q.lesson.length > 4 ? `<span>+${q.lesson.length - 4}</span>` : ''}</div>
        <button class="pillbtn" data-act="nav" data-to="lesson">${read ? 'Baca lagi' : 'Mulai membaca'} ${icon('arrow', 'sm')}</button>
      </article>`);
    if (q.cards.length) steps.push(`<article class="step t-rose">
        <div class="step-head"><span class="step-ic">${icon('cards')}</span><div class="grow"><h3>Flashcard</h3><p>Ketuk kartu untuk membalik. Kartu yang belum hafal akan muncul lagi.</p></div>${mast === q.cards.length ? '<span class="done">✓</span>' : ''}</div>
        <div class="meter"><div class="progress"><i style="width:${mast / q.cards.length * 100}%"></i></div><span>${mast}/${q.cards.length} hafal</span></div>
        <button class="pillbtn" data-act="nav" data-to="cards">${mast ? 'Lanjut menghafal' : 'Mulai menghafal'} ${icon('arrow', 'sm')}</button>
      </article>`);
    if (q.questions.length) steps.push(`<article class="step t-lemon">
        <div class="step-head"><span class="step-ic">${icon('pencil')}</span><div class="grow"><h3>Latihan soal</h3><p>${q.questions.length} soal. ${sc.feedback === 'instant' ? 'Jawaban langsung dicek.' : 'Hasil muncul di akhir.'}</p></div>${best != null ? `<span class="best">★ ${best}</span>` : ''}</div>
        <div class="tags"><span>${esc(A.timerLabel(sc))}</span><span>KKM ${sc.passingScore}</span>${q.reward.enabled ? '<span>🎁 Ada hadiah</span>' : ''}</div>
        ${expired || inactive ? `<div class="notice warn">⏰ Latihan ini sudah ${expired ? 'berakhir' : 'ditutup'}.</div>`
        : prog ? `<div class="resume-line"><div class="progress"><i style="width:${progDone(prog) / prog.run.qs.length * 100}%"></i></div><span>${progDone(prog)}/${prog.run.qs.length} · ${esc(ago(prog.savedAt))}</span></div>
          <div class="row gap"><button class="pillbtn dark grow" data-act="resume">${icon('play', 'sm')} Lanjutkan soal ${progNext(prog)}</button><button class="pillbtn" data-act="restart">Ulang</button></div>`
        : `<button class="pillbtn dark" data-act="start">${icon('play', 'sm')} Mulai latihan</button>`}
      </article>`);
    return `<main class="wrap">
      ${subHeader(q.subject || 'Topik', 'home')}
      <section class="hub-hero t-${themeOf(q)}">
        <div class="grow">
          ${q.level ? `<span class="hub-level">${esc(q.level)}</span>` : ''}
          <h2>${esc(q.title)}</h2>
          ${q.description ? `<p>${nl2br(q.description)}</p>` : `<p>${steps.length > 1 ? 'Ikuti langkahnya dari atas ke bawah, ya.' : 'Yuk mulai!'}</p>`}
        </div>
        <span class="hub-emoji">${esc(q.emoji)}</span>
      </section>
      <div class="steps ${steps.length > 1 ? 'numbered' : ''}">${steps.join('')}</div>
      ${q.reward.enabled && q.questions.length ? `<details class="card rewards"><summary><b>🎁 Hadiah latihan</b><span class="chev">${icon('down', 'sm')}</span></summary>
        <div class="tiers">${q.reward.tiers.map(t => `<div class="tier"><span class="e">${esc(t.emoji)}</span><b>${esc(t.title)}</b>${t.code ? '<span class="pill sun">+ kode hadiah</span>' : ''}<span class="min">nilai ≥ ${t.min}</span></div>`).join('')}</div></details>` : ''}
    </main>`;
  };

  /* ================= RINGKASAN MATERI ================= */
  VIEWS.lesson = function () {
    const q = S.quiz, lg = lang(q);
    return `<main class="wrap">
      ${subHeader('Ringkasan materi', 'hub')}
      <p class="lead">${esc(q.title)}</p>
      ${q.lesson.length > 1 ? `<div class="scroll-x chips toc">${q.lesson.map((s, i) => `<button class="chip" data-act="jump" data-i="${i}">${i + 1}. ${esc(s.title)}</button>`).join('')}</div>` : ''}
      <div class="lesson">${q.lesson.map((s, i) => `
        <article class="sec-card" id="sec${i}">
          <div class="sec-top"><span class="sec-no">${i + 1}</span><h2>${esc(s.title)}</h2>${speakBtn([s.title, s.summary, ...s.points].filter(Boolean).join('. '), lg)}</div>
          ${s.summary ? `<p class="sec-sum">${nl2br(s.summary)}</p>` : ''}
          ${s.points.length ? `<ul class="points">${s.points.map(p => `<li>${nl2br(p)}</li>`).join('')}</ul>` : ''}
          ${s.example ? `<div class="example">
            <div class="ex-lab">${icon('pencil', 'sm')} Contoh</div>
            <p class="ex-q">${nl2br(s.example.question)}</p>
            ${s.example.steps.length ? `<ol>${s.example.steps.map(x => `<li>${nl2br(x)}</li>`).join('')}</ol>` : ''}
            ${s.example.answer ? `<p class="ex-a">Jawaban: <b>${nl2br(s.example.answer)}</b></p>` : ''}
          </div>` : ''}
          ${s.tip ? `<div class="trap">${icon('bulb', 'sm')}<p><b>Awas jebakan:</b> ${nl2br(s.tip)}</p></div>` : ''}
          ${s.tool && TOOLS[s.tool] ? `<button class="pillbtn" data-act="tool" data-t="${s.tool}">${TOOLS[s.tool].emoji} Coba peraga ${esc(TOOLS[s.tool].name.toLowerCase())}</button>` : ''}
        </article>`).join('')}</div>
      <div class="lesson-end">
        ${mascot('cheer', 80)}
        <h3>Materi selesai dibaca!</h3>
        <div class="row gap" style="width:100%">
          ${q.cards.length ? `<button class="btn btn-primary btn-lg grow" data-act="read-done" data-next="cards">Lanjut ke flashcard</button>` : q.questions.length ? `<button class="btn btn-primary btn-lg grow" data-act="read-done" data-next="start">Mulai latihan</button>` : `<button class="btn btn-primary btn-lg grow" data-act="read-done" data-next="hub">Selesai</button>`}
        </div>
      </div>
    </main>`;
  };

  /* ================= FLASHCARD ================= */
  function startDeck(onlyUnknown) {
    const q = S.quiz, b = boxes(q);
    let cards = q.cards.slice();
    if (onlyUnknown) cards = cards.filter(c => (b[c.id] || 0) < 1);
    if (!cards.length) cards = q.cards.slice();
    // yang paling belum hafal muncul duluan
    cards = A.shuffle(cards).sort((x, y) => (b[x.id] || 0) - (b[y.id] || 0));
    S.deck = { ids: cards.map(c => c.id), idx: 0, flipped: false, known: 0, again: 0, done: false };
  }
  VIEWS.cards = function () {
    const q = S.quiz, D = S.deck || (startDeck(false), S.deck), lg = lang(q);
    if (D.done) {
      const mast = mastered(q);
      return `<main class="wrap">
        ${subHeader('Flashcard', 'hub')}
        <section class="card deck-end">
          ${mascot(D.again ? 'happy' : 'cheer', 96)}
          <h2>${D.again ? 'Bagus, terus ulangi!' : 'Semua kartu hafal!'}</h2>
          <p class="muted">Sesi ini: ${D.known} hafal, ${D.again} belum.<br>Total hafal ${mast} dari ${q.cards.length} kartu.</p>
          <div class="stack" style="width:100%">
            ${mast < q.cards.length ? `<button class="btn btn-primary btn-lg btn-block" data-act="deck-again">Ulangi yang belum hafal</button>` : `<button class="btn btn-soft btn-lg btn-block" data-act="deck-all">Ulangi semua kartu</button>`}
            ${q.questions.length ? `<button class="btn btn-soft btn-lg btn-block" data-act="start">${icon('pencil', 'sm')} Mulai latihan soal</button>` : ''}
          </div>
        </section>
      </main>`;
    }
    const c = q.cards.find(x => x.id === D.ids[D.idx]) || q.cards[0];
    const fl = c.frontLang || lg, bl = c.backLang || lg;
    const box = boxes(q)[c.id] || 0;
    return `<main class="wrap deck-wrap">
      ${subHeader('Flashcard', 'hub', `<span class="count-pill">${D.idx + 1}/${D.ids.length}</span>`)}
      <div class="progress thin"><i style="width:${D.idx / D.ids.length * 100}%"></i></div>
      <div class="flip ${D.flipped ? 'flipped' : ''} t-${themeOf(q)}" data-act="flip" role="button" tabindex="0" aria-label="Balik kartu">
        <div class="face front">
          <span class="face-lab">${box >= 1 ? '✓ sudah hafal' : 'Ingat-ingat…'}</span>
          <div class="face-txt">${nl2br(c.front)}</div>
          <span class="face-hint">Ketuk untuk membalik</span>
          ${speakBtn(c.front, fl, 'on-card')}
        </div>
        <div class="face back">
          <span class="face-lab">Jawaban</span>
          <div class="face-txt">${nl2br(c.back)}</div>
          ${c.example ? `<p class="face-ex">${nl2br(c.example)}</p>` : ''}
          ${speakBtn(c.back + (c.example ? '. ' + c.example : ''), bl, 'on-card')}
        </div>
      </div>
      <div class="deck-actions ${D.flipped ? '' : 'wait'}">
        <button class="btn btn-lg deck-no" data-act="deck-no" ${D.flipped ? '' : 'disabled'}>${icon('refresh', 'sm')} Belum hafal</button>
        <button class="btn btn-lg deck-yes" data-act="deck-yes" ${D.flipped ? '' : 'disabled'}>${icon('check', 'sm')} Sudah hafal</button>
      </div>
      <p class="tiny muted center">${D.flipped ? 'Jujur, ya: kartu yang belum hafal akan muncul lagi.' : 'Pikirkan jawabannya dulu, lalu ketuk kartu.'}</p>
    </main>`;
  };
  function deckMark(ok) {
    const q = S.quiz, D = S.deck, id = D.ids[D.idx], b = boxes(q)[id] || 0;
    setBox(q, id, ok ? Math.min(5, b + 1) : 0);
    ok ? D.known++ : D.again++;
    D.idx++; D.flipped = false;
    if (D.idx >= D.ids.length) D.done = true;
    A.stopSpeak(); render();
  }

  /* ================= PERAGA ================= */
  VIEWS.tools = function () {
    return `<main class="wrap has-nav">
      ${subHeader('Peraga interaktif', 'home')}
      <p class="lead">Geser, ketuk, dan lihat langsung hasilnya.</p>
      <div class="tool-grid">${Object.entries(TOOLS).map(([k, t], i) => `
        <button class="tool-card t-${['lemon', 'sky', 'rose', 'peach'][i % 4]}" data-act="tool" data-t="${k}">
          <span class="tool-emoji">${t.emoji}</span><b>${esc(t.name)}</b><span>${esc(t.desc)}</span>
        </button>`).join('')}</div>
    </main>${bottomNav('tools')}`;
  };
  VIEWS.tool = function () {
    const t = TOOLS[S.tool] || TOOLS.sudut;
    const body = { sudut: toolAngle, luas: toolArea, jam: toolClock, prima: toolPrime }[S.tool] || toolAngle;
    return `<main class="wrap">
      ${subHeader(t.name, S.toolFrom === 'lesson' && S.quiz ? 'lesson' : 'tools')}
      <section class="card tool-box" id="toolBox">${body()}</section>
    </main>`;
  };
  function angleType(a) {
    if (a === 0) return ['Nol', 'Zero angle', 'Belum ada bukaan.'];
    if (a < 90) return ['Sudut lancip', 'Acute angle', 'Kurang dari 90°.'];
    if (a === 90) return ['Sudut siku-siku', 'Right angle', 'Tepat 90°, seperti sudut buku.'];
    if (a < 180) return ['Sudut tumpul', 'Obtuse angle', 'Lebih dari 90° dan kurang dari 180°.'];
    if (a === 180) return ['Sudut lurus', 'Straight angle', 'Tepat 180°, membentuk garis lurus.'];
    if (a < 360) return ['Sudut refleks', 'Reflex angle', 'Lebih dari 180° dan kurang dari 360°.'];
    return ['Satu putaran penuh', 'Full turn', 'Tepat 360°.'];
  }
  function toolAngle() {
    const a = S.T.angle, [nm, en, ds] = angleType(a);
    const cx = 160, cy = 160, R = 120, r = 42, rad = a * Math.PI / 180;
    const x = cx + R * Math.cos(rad), y = cy - R * Math.sin(rad);
    const ax = cx + r * Math.cos(rad), ay = cy - r * Math.sin(rad);
    const arc = a >= 360 ? `<circle cx="${cx}" cy="${cy}" r="${r}" class="ang-fill"/>` : a > 0 ? `<path class="ang-fill" d="M${cx} ${cy} L${cx + r} ${cy} A${r} ${r} 0 ${a > 180 ? 1 : 0} 0 ${ax.toFixed(1)} ${ay.toFixed(1)} Z"/>` : '';
    const right = a === 90 ? `<path d="M${cx + 18} ${cy} V${cy - 18} H${cx}" class="ang-sq"/>` : '';
    return `<svg class="angle-svg" id="angSvg" viewBox="0 0 320 320" role="img" aria-label="Sudut ${a} derajat">
        <circle cx="${cx}" cy="${cy}" r="${R + 14}" class="ang-guide"/>
        ${[0, 90, 180, 270].map(d => { const rr = d * Math.PI / 180; return `<text x="${cx + (R + 30) * Math.cos(rr)}" y="${cy - (R + 30) * Math.sin(rr) + 4}" class="ang-tick">${d}°</text>`; }).join('')}
        ${a === 90 ? right : arc}
        <line x1="${cx}" y1="${cy}" x2="${cx + R}" y2="${cy}" class="ang-ray base"/>
        <line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="ang-ray"/>
        <circle cx="${cx}" cy="${cy}" r="6" class="ang-v"/>
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="15" class="ang-handle"/>
      </svg>
      <div class="tool-read"><b>${a}°</b><div><span class="tr-name">${nm}</span><span class="tr-en">${en}</span><span class="tr-ds">${ds}</span></div></div>
      <input type="range" min="0" max="360" step="1" value="${a}" class="range" data-tool="angle" aria-label="Besar sudut">
      <div class="presets">${[30, 45, 90, 120, 180, 270].map(v => `<button class="chip ${v === a ? 'on' : ''}" data-act="t-set" data-k="angle" data-v="${v}">${v}°</button>`).join('')}</div>
      ${a > 0 && a < 180 ? `<div class="tool-note">Pada garis lurus, sudut pelurusnya: <b>180° − ${a}° = ${180 - a}°</b></div>` : ''}
      ${a > 180 && a < 360 ? `<div class="tool-note">Sudut di sisi dalamnya: <b>360° − ${a}° = ${360 - a}°</b></div>` : ''}
      <p class="tiny muted center">Geser titik bulat atau slider untuk mengubah sudut.</p>`;
  }
  function toolArea() {
    const T = S.T, L = T.shape === 'L';
    const W = L ? T.p + T.p2 : T.p, H = L ? Math.max(T.l, T.l2) : T.l;
    const cell = Math.floor(Math.min(280 / Math.max(W, 1), 220 / Math.max(H, 1), 34));
    const sw = W * cell, sh = H * cell, ox = (320 - sw) / 2, oy = 14;
    const rect = (x0, w, h, cls) => { let s = `<rect x="${ox + x0 * cell}" y="${oy + (H - h) * cell}" width="${w * cell}" height="${h * cell}" class="${cls}"/>`; for (let i = 1; i < w; i++) s += `<line x1="${ox + (x0 + i) * cell}" y1="${oy + (H - h) * cell}" x2="${ox + (x0 + i) * cell}" y2="${oy + H * cell}" class="grid-l"/>`; for (let j = 1; j < h; j++) s += `<line x1="${ox + x0 * cell}" y1="${oy + (H - h + j) * cell}" x2="${ox + (x0 + w) * cell}" y2="${oy + (H - h + j) * cell}" class="grid-l"/>`; return s; };
    const area1 = T.p * T.l, area2 = T.p2 * T.l2;
    const area = L ? area1 + area2 : area1, per = 2 * (W + H);
    const svgH = sh + 46;
    return `<div class="seg-mini"><button class="${!L ? 'on' : ''}" data-act="t-set" data-k="shape" data-v="rect">Persegi panjang</button><button class="${L ? 'on' : ''}" data-act="t-set" data-k="shape" data-v="L">Bangun L</button></div>
      <svg viewBox="0 0 320 ${svgH}" class="area-svg" role="img" aria-label="Bangun dengan luas ${area}">
        ${rect(0, T.p, T.l, 'shape-a')}${L ? rect(T.p, T.p2, T.l2, 'shape-b') : ''}
        <text x="${ox + T.p * cell / 2}" y="${oy + sh + 20}" class="dim">${T.p} cm</text>
        ${L ? `<text x="${ox + (T.p + T.p2 / 2) * cell}" y="${oy + sh + 20}" class="dim">${T.p2} cm</text>` : ''}
        <text x="${ox - 8}" y="${oy + (H - T.l / 2) * cell + 4}" class="dim end">${T.l}</text>
        ${L ? `<text x="${ox + sw + 8}" y="${oy + (H - T.l2 / 2) * cell + 4}" class="dim start">${T.l2}</text>` : ''}
      </svg>
      <div class="sliders">
        <label><span>Panjang ${L ? 'A' : ''}: <b>${T.p} cm</b></span><input type="range" class="range" min="1" max="12" value="${T.p}" data-tool="p"></label>
        <label><span>Lebar ${L ? 'A' : ''}: <b>${T.l} cm</b></span><input type="range" class="range" min="1" max="10" value="${T.l}" data-tool="l"></label>
        ${L ? `<label><span>Panjang B: <b>${T.p2} cm</b></span><input type="range" class="range" min="1" max="10" value="${T.p2}" data-tool="p2"></label>
        <label><span>Lebar B: <b>${T.l2} cm</b></span><input type="range" class="range" min="1" max="10" value="${T.l2}" data-tool="l2"></label>` : ''}
      </div>
      <div class="calc">
        <div class="calc-box t-lemon"><span>Luas</span><b>${area} cm²</b><small>${L ? `${T.p} × ${T.l} + ${T.p2} × ${T.l2} = ${area1} + ${area2}` : `panjang × lebar = ${T.p} × ${T.l}`}</small></div>
        <div class="calc-box t-sky"><span>Keliling</span><b>${per} cm</b><small>${L ? `2 × (${W} + ${H}) — jumlah semua sisi luar` : `2 × (${T.p} + ${T.l})`}</small></div>
      </div>
      ${!L && T.p === T.l ? '<div class="tool-note">Panjang = lebar, jadi bangun ini <b>persegi</b>. Luasnya sisi × sisi.</div>' : ''}
      <p class="tiny muted center">Setiap kotak kecil luasnya 1 cm².</p>`;
  }
  const toMin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  function clockSVG(t, label) {
    const m = toMin(t), h = (m / 60) % 12, mm = m % 60;
    const hand = (deg, len, cls) => { const r = (deg - 90) * Math.PI / 180; return `<line x1="50" y1="50" x2="${(50 + len * Math.cos(r)).toFixed(1)}" y2="${(50 + len * Math.sin(r)).toFixed(1)}" class="${cls}"/>`; };
    let ticks = ''; for (let i = 0; i < 12; i++) { const r = (i * 30 - 90) * Math.PI / 180; ticks += `<text x="${(50 + 34 * Math.cos(r)).toFixed(1)}" y="${(50 + 34 * Math.sin(r) + 3.5).toFixed(1)}" class="ck-n">${i || 12}</text>`; }
    return `<figure class="clock"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" class="ck-face"/>${ticks}${hand(h * 30, 22, 'ck-h')}${hand(mm * 6, 32, 'ck-m')}<circle cx="50" cy="50" r="3" class="ck-c"/></svg><figcaption>${label}<b>${esc(t)}</b></figcaption></figure>`;
  }
  function toolClock() {
    const T = S.T, s = toMin(T.start); let e = toMin(T.end);
    const nextDay = e < s; if (nextDay) e += 1440;
    const d = e - s, hrs = Math.floor(d / 60), mins = d % 60;
    const parts = [];
    const firstHour = Math.ceil(s / 60) * 60;
    if (d > 0) {
      if (firstHour > s && firstHour <= e) parts.push([s, firstHour]);
      let cur = firstHour > s ? firstHour : s;
      const fullEnd = Math.floor(e / 60) * 60;
      if (fullEnd > cur) { parts.push([cur, fullEnd]); cur = fullEnd; }
      if (e > cur) parts.push([cur, e]);
      if (!parts.length) parts.push([s, e]);
    }
    const lab = ([a, b]) => { const x = b - a; return x % 60 === 0 ? `${x / 60} jam` : x > 60 ? `${Math.floor(x / 60)} jam ${x % 60} mnt` : `${x} mnt`; };
    return `<div class="clocks">${clockSVG(T.start, 'Mulai ')}${clockSVG(T.end, 'Selesai ')}</div>
      <div class="time-inputs">
        <label><span>Mulai</span><input type="time" class="input" value="${esc(T.start)}" data-tool="start"></label>
        <label><span>Selesai</span><input type="time" class="input" value="${esc(T.end)}" data-tool="end"></label>
      </div>
      ${d > 0 ? `<div class="timeline">${parts.map((p, i) => `<div class="tl-seg c${i % 3}" style="flex:${p[1] - p[0]}"><b>${lab(p)}</b><span>${hhmm(p[0])}–${hhmm(p[1])}</span></div>`).join('')}</div>` : ''}
      <div class="calc">
        <div class="calc-box t-lemon"><span>Lama waktu</span><b>${hrs ? hrs + ' jam ' : ''}${mins || !hrs ? mins + ' menit' : ''}</b><small>${parts.length > 1 ? parts.map(lab).join(' + ') : 'langsung dari jam mulai ke jam selesai'}</small></div>
        <div class="calc-box t-sky"><span>Dalam menit</span><b>${d} menit</b><small>${hrs ? `${hrs} × 60 + ${mins} = ${d}` : '1 jam = 60 menit'}</small></div>
      </div>
      ${nextDay ? '<div class="tool-note">Jam selesai lebih kecil dari jam mulai, jadi dihitung sampai <b>hari berikutnya</b>.</div>' : ''}
      <div class="presets"><span class="tiny muted">Coba:</span>${[['06:30', '07:25'], ['09:20', '11:10'], ['04:20', '10:50'], ['07:45', '10:05']].map(([a, b]) => `<button class="chip" data-act="t-time" data-a="${a}" data-b="${b}">${a}–${b}</button>`).join('')}</div>`;
  }
  const factors = n => { const f = []; for (let i = 1; i <= n; i++) if (n % i === 0) f.push(i); return f; };
  function toolPrime() {
    const T = S.T, n = T.pick, f = factors(n);
    const kind = n === 1 ? ['Bukan prima & bukan komposit', 'Angka 1 hanya punya 1 faktor.'] : f.length === 2 ? ['Bilangan prima', 'Faktornya hanya 1 dan dirinya sendiri.'] : ['Bilangan komposit', `Punya ${f.length} faktor (lebih dari 2).`];
    const isP = k => k > 1 && factors(k).length === 2;
    let cells = ''; for (let i = 1; i <= 100; i++) cells += `<button class="pn ${i === n ? 'sel' : ''} ${T.showPrime && isP(i) ? 'prime' : ''} ${T.showPrime && i > 1 && !isP(i) ? 'comp' : ''}" data-act="t-set" data-k="pick" data-v="${i}">${i}</button>`;
    return `<div class="prime-read t-${f.length === 2 ? 'mint' : n === 1 ? 'lavender' : 'peach'}">
        <b class="pn-big">${n}</b>
        <div><span class="tr-name">${kind[0]}</span><span class="tr-ds">${kind[1]}</span>
        <span class="factors">${f.map(x => `<i>${x}</i>`).join('')}</span></div>
      </div>
      <label class="switch compact"><span class="txt"><b>Tandai semua bilangan prima</b></span><input type="checkbox" data-tool="showPrime" ${T.showPrime ? 'checked' : ''}><span class="tg"></span></label>
      <div class="pgrid">${cells}</div>
      <p class="tiny muted center">Ketuk angka untuk melihat faktornya. ${T.showPrime ? 'Hijau = prima, oranye = komposit.' : ''}</p>`;
  }
  function mountTool() {
    const svg = $('#angSvg');
    if (svg) {
      const setFrom = ev => {
        const r = svg.getBoundingClientRect();
        const x = (ev.clientX - r.left) / r.width * 320 - 160, y = 160 - (ev.clientY - r.top) / r.height * 320;
        let d = Math.round(Math.atan2(y, x) * 180 / Math.PI); if (d < 0) d += 360;
        // tempel ke angka bulat yang penting
        [0, 45, 90, 180, 270, 360].forEach(v => { if (Math.abs(d - v) <= 3) d = v; });
        if (S.T.angle >= 300 && d < 60) d = d <= 3 ? 360 : d;
        if (d !== S.T.angle) { S.T.angle = d; refreshTool(); }
      };
      svg.addEventListener('pointerdown', ev => { svg.setPointerCapture(ev.pointerId); svg.dataset.drag = 1; setFrom(ev); });
      svg.addEventListener('pointermove', ev => { if (svg.dataset.drag) setFrom(ev); });
      svg.addEventListener('pointerup', () => { delete svg.dataset.drag; });
    }
  }
  function refreshTool() {
    const box = $('#toolBox'); if (!box) return;
    const body = { sudut: toolAngle, luas: toolArea, jam: toolClock, prima: toolPrime }[S.tool];
    const focusKey = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.tool : null;
    const drag = $('#angSvg') && $('#angSvg').dataset.drag;
    if (drag) {
      // saat menyeret, ganti isi SVG & teks saja supaya pointer capture tidak hilang
      const tmp = document.createElement('div'); tmp.innerHTML = body();
      $('#angSvg').innerHTML = tmp.querySelector('#angSvg').innerHTML;
      ['.tool-read', '.presets', '.tool-note'].forEach(sel => { const a = $(sel, box), b = $(sel, tmp); if (a && b) a.replaceWith(b); else if (a && !b) a.remove(); else if (!a && b) $('.range', box).insertAdjacentElement('afterend', b); });
      const rg = $('.range', box); if (rg) rg.value = S.T.angle;
      return;
    }
    box.innerHTML = body();
    mountTool();
    if (focusKey) { const el = $(`[data-tool="${focusKey}"]`, box); if (el && el.type === 'range') el.focus({ preventScroll: true }); }
  }

  /* ================= LATIHAN ================= */
  function startQuiz() {
    if (!S.name.trim()) { editName(() => startQuiz()); return; }
    const q = S.quiz, sc = q.scoring;
    if (!q.questions.length) return;
    let qs = q.questions.map(x => A.clone(x));
    if (sc.shuffleQuestions) qs = A.shuffle(qs);
    qs = qs.map(x => {
      if ((x.type === 'pg' || x.type === 'pgk') && sc.shuffleOptions) {
        const order = A.shuffle(x.options.map((_, i) => i));
        return { ...x, options: order.map(i => x.options[i]), answer: x.type === 'pg' ? order.indexOf(x.answer) : x.answer.map(a => order.indexOf(a)).sort((a, b) => a - b) };
      }
      return x;
    });
    S.run = {
      qs, idx: 0, answers: [], points: 0, correct: 0, wrong: 0, skipped: 0, streak: 0, bestStreak: 0,
      startedAt: Date.now(), qStart: Date.now(), sel: null, revealed: false,
      deadline: sc.timerMode === 'total' ? Date.now() + sc.timerTotal * 60000 : null
    };
    progDel(q);
    go('play', { push: false });
    saveProgress();
    startTimer();
  }

  VIEWS.play = function () {
    const R = S.run, q = S.quiz, sc = q.scoring, cur = R.qs[R.idx], n = R.qs.length;
    const pct = ((R.idx + (R.revealed ? 1 : 0)) / n) * 100;
    const a = R.answers[R.idx];
    return `<div class="play">
      <div class="play-top"><div class="play-top-inner">
        <div class="row gap">
          <button class="round sm" data-act="quit" aria-label="Keluar">${icon('close', 'sm')}</button>
          <div class="progress grow" aria-hidden="true"><i style="width:${pct}%"></i></div>
          ${sc.timerMode !== 'none' ? `<span class="pill timer-pill" id="timer">${icon('clock', 'sm')}<span>–:–</span></span>` : ''}
          ${R.streak >= 2 ? `<span class="pill rose">${icon('flame', 'sm')}${R.streak}</span>` : ''}
          <span class="pill dark score-pill">★ ${R.points}</span>
        </div>
      </div></div>
      <main class="wrap" style="padding-bottom:12px">
        <section class="q-card t-${themeOf(q)}" key="${R.idx}">
          <div class="row gap"><span class="q-num">Soal ${R.idx + 1}<span>/${n}</span></span><span class="spacer"></span>${speakBtn(cur.question + ((cur.type === 'pg' || cur.type === 'pgk') ? '. ' + cur.options.map((o, i) => LETTERS[i] + '. ' + o).join('. ') : ''), lang(q))}</div>
          <div class="q-text">${nl2br(cur.question)}</div>
          <span class="q-hint">${TYPES[cur.type].hint}</span>
        </section>
        ${answersHTML(cur, R, a)}
      </main>
      <div class="play-foot"><div class="play-foot-inner">
        ${R.revealed ? feedbackHTML(cur, a, sc) : ''}
        ${R.revealed
        ? `<button class="btn btn-primary btn-lg btn-block" data-act="next" id="nextBtn">${R.idx + 1 < n ? 'Lanjut' : 'Lihat hasil 🎉'}</button>`
        : `<button class="btn btn-primary btn-lg btn-block" data-act="submit" id="submitBtn" ${hasSel(cur, R.sel) ? '' : 'disabled'}>${sc.feedback === 'instant' ? 'Cek jawaban' : (R.idx + 1 < n ? 'Lanjut' : 'Selesai')}</button>`}
      </div></div>
    </div>`;
  };

  const hasSel = (q, sel) => sel != null && !(Array.isArray(sel) && !sel.length) && !(typeof sel === 'string' && !sel.trim());
  function optState(q, i, R, a) {
    if (!R.revealed) {
      const on = q.type === 'pgk' ? (R.sel || []).includes(i) : R.sel === i;
      return on ? 'sel' : '';
    }
    const isRight = q.type === 'pgk' ? q.answer.includes(i) : q.answer === i;
    const picked = a && a.resp != null && (q.type === 'pgk' ? a.resp.includes(i) : a.resp === i);
    if (isRight) return 'right';
    if (picked) return 'wrong';
    return 'dim';
  }
  function answersHTML(q, R, a) {
    const dis = R.revealed ? 'disabled' : '';
    if (q.type === 'pg' || q.type === 'pgk') {
      const two = q.options.every(o => o.length < 34) && q.options.length % 2 === 0;
      return `<div class="answers ${two ? 'two' : ''}" role="${q.type === 'pg' ? 'radiogroup' : 'group'}">${q.options.map((o, i) => `
        <button class="opt ${q.type === 'pgk' ? 'check' : ''} ${optState(q, i, R, a)}" data-act="pick" data-i="${i}" ${dis}
          role="${q.type === 'pg' ? 'radio' : 'checkbox'}" aria-checked="${optState(q, i, R, a) === 'sel'}">
          <span class="key">${LETTERS[i]}</span><span>${esc(o)}</span></button>`).join('')}</div>`;
    }
    if (q.type === 'bs') {
      const st = v => {
        if (!R.revealed) return R.sel === v ? 'sel' : '';
        if (q.answer === v) return 'right';
        return a && a.resp === v ? 'wrong' : 'dim';
      };
      return `<div class="bs-grid">
        <button class="opt bs-btn ${st(true)}" data-act="pick" data-v="1" ${dis}><span class="big">👍</span>Benar</button>
        <button class="opt bs-btn ${st(false)}" data-act="pick" data-v="0" ${dis}><span class="big">👎</span>Salah</button></div>`;
    }
    const cls = R.revealed ? (a && a.ok ? 'right' : 'wrong') : '';
    return `<div class="isian-box ${cls}"><input class="input" id="isian" placeholder="Ketik jawabanmu di sini" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" value="${esc(R.revealed ? (a && a.resp) || '' : R.sel || '')}" ${dis}></div>`;
  }
  function feedbackHTML(q, a, sc) {
    const showExp = sc.showExplanation && q.explanation;
    const gain = a.gained ? `<span class="gain">${a.gained > 0 ? '+' : ''}${a.gained}</span>` : '';
    if (a.ok) {
      const cheers = ['Mantap!', 'Tepat sekali!', 'Keren!', 'Betul!', 'Hebat!'];
      return `<div class="feedback ok">${mascot('cheer', 46)}<div><h4>${cheers[(S.run.idx) % cheers.length]}${gain}</h4>
        ${a.bonus.length ? `<p><b>${esc(a.bonus.join(' · '))}</b></p>` : ''}${showExp ? `<p>${nl2br(q.explanation)}</p>` : ''}</div></div>`;
    }
    const corr = A.describe(q, q.answer);
    return `<div class="feedback no">${mascot('sad', 46)}<div><h4>${a.resp == null ? 'Waktu habis' : 'Belum tepat'}${gain}</h4>
      <p>Jawaban benar: <b>${esc(corr)}</b></p>${showExp ? `<p>${nl2br(q.explanation)}</p>` : ''}</div></div>`;
  }
  function pick(el) {
    const R = S.run, q = R.qs[R.idx];
    if (R.revealed) return;
    if (q.type === 'pg') R.sel = +el.dataset.i;
    else if (q.type === 'bs') R.sel = el.dataset.v === '1';
    else if (q.type === 'pgk') { const i = +el.dataset.i; const s = new Set(R.sel || []); s.has(i) ? s.delete(i) : s.add(i); R.sel = [...s]; }
    $$('[data-act="pick"]', app).forEach(b => {
      let on;
      if (q.type === 'bs') on = (b.dataset.v === '1') === R.sel;
      else if (q.type === 'pgk') on = R.sel.includes(+b.dataset.i);
      else on = +b.dataset.i === R.sel;
      b.classList.toggle('sel', on); b.setAttribute('aria-checked', on);
    });
    const sb = $('#submitBtn'); if (sb) sb.disabled = !hasSel(q, R.sel);
  }
  function submit(timeout = false) {
    const R = S.run; if (!R || R.revealed) return;
    const q = R.qs[R.idx], sc = S.quiz.scoring;
    const answered = !timeout && hasSel(q, R.sel);
    if (!answered && !timeout) { toast('Pilih jawaban dulu, ya'); return; }
    const resp = answered ? (q.type === 'isian' ? String(R.sel).trim() : R.sel) : null;
    const ok = answered && A.checkAnswer(q, resp);
    const elapsed = (Date.now() - R.qStart) / 1000;
    let gained = 0; const bonus = [];
    if (ok) {
      R.correct++; R.streak++; R.bestStreak = Math.max(R.bestStreak, R.streak);
      gained = +sc.pointsCorrect || 0;
      if (sc.speedBonus && sc.timerMode === 'perQuestion') {
        const b = Math.round((+sc.speedBonusMax || 0) * Math.max(0, 1 - elapsed / sc.timerPerQuestion));
        if (b > 0) { gained += b; bonus.push(`⚡ +${b} cepat`); }
      }
      if (sc.streakBonus && R.streak >= 3) { gained += +sc.streakBonusPoints || 0; bonus.push(`🔥 streak ${R.streak} +${sc.streakBonusPoints}`); }
    } else {
      R.streak = 0;
      if (answered) { R.wrong++; gained = -(+sc.pointsWrong || 0); } else R.skipped++;
    }
    R.points += gained;
    R.answers[R.idx] = { resp, ok, gained, elapsed, bonus };
    if (sc.feedback === 'instant') {
      R.revealed = true;
      if (sc.timerMode === 'perQuestion') stopTimer();
      A.stopSpeak(); render();
      saveProgress();
      if (navigator.vibrate) navigator.vibrate(ok ? 18 : [30, 40, 30]);
      setTimeout(() => { const nb = $('#nextBtn'); nb && nb.focus({ preventScroll: true }); }, 50);
    } else next();
  }
  function next() {
    const R = S.run;
    R.idx++; R.sel = null; R.revealed = false; R.qStart = Date.now();
    if (R.idx >= R.qs.length) return finish();
    A.stopSpeak(); render();
    saveProgress();
    if (S.quiz.scoring.timerMode === 'perQuestion') startTimer();
    window.scrollTo({ top: 0 });
  }
  function startTimer() {
    stopTimer();
    const sc = S.quiz.scoring;
    if (sc.timerMode === 'none') return;
    const tick = () => {
      const R = S.run; if (!R || S.view !== 'play') return stopTimer();
      let left;
      if (sc.timerMode === 'perQuestion') { if (R.revealed) return; left = R.qStart + sc.timerPerQuestion * 1000 - Date.now(); }
      else left = R.deadline - Date.now();
      const el = $('#timer');
      if (el) { el.lastElementChild.textContent = A.fmtClock(left); el.classList.toggle('warn', left <= (sc.timerMode === 'total' ? 30000 : 5000)); }
      if (left <= 0) {
        if (sc.timerMode === 'perQuestion') { stopTimer(); submit(true); if (sc.feedback !== 'instant') startTimer(); }
        else { stopTimer(); timeUp(); }
      }
    };
    tick();
    timerId = setInterval(tick, 250);
  }
  function stopTimer() { clearInterval(timerId); timerId = null; }
  function timeUp() {
    const R = S.run;
    if (!R.revealed && R.answers[R.idx] == null) { R.skipped++; R.answers[R.idx] = { resp: null, ok: false, gained: 0, elapsed: 0, bonus: [] }; R.streak = 0; }
    for (let i = R.idx + 1; i < R.qs.length; i++) { R.skipped++; R.answers[i] = { resp: null, ok: false, gained: 0, elapsed: 0, bonus: [] }; }
    toast('⏰ Waktu habis!');
    finish();
  }
  function finish() {
    stopTimer(); A.stopSpeak();
    const R = S.run, q = S.quiz, n = R.qs.length;
    progDel(q, R.pkey);
    const percent = Math.round((R.correct / n) * 100);
    const points = Math.max(0, R.points);
    const tier = q.reward.enabled ? q.reward.tiers.find(t => percent >= t.min) : null;
    const pass = percent >= q.scoring.passingScore;
    const dur = (Date.now() - R.startedAt) / 1000;
    S.result = { percent, points, tier, pass, dur };
    const h = history();
    h.unshift({
      quizId: q.id, title: q.title, emoji: q.emoji, theme: themeOf(q), subject: q.subject, level: q.level, name: S.name,
      percent, points, correct: R.correct, wrong: R.wrong, skipped: R.skipped, bestStreak: R.bestStreak, total: n,
      pass, passingScore: q.scoring.passingScore, dur: Math.round(dur), at: Date.now(),
      tier: tier ? { emoji: tier.emoji, title: tier.title, code: tier.code || '' } : null,
      detail: {
        showExp: !!q.scoring.showExplanation,
        qs: R.qs.map(x => ({ type: x.type, question: x.question, options: x.options, answer: x.answer, explanation: q.scoring.showExplanation ? (x.explanation || '') : '' })),
        ans: R.qs.map((_, i) => { const a = R.answers[i]; return a ? { resp: a.resp, ok: !!a.ok } : { resp: null, ok: false }; })
      }
    });
    saveHistory(h);
    go('result', { push: false });
    if (q.reward.enabled && q.reward.confetti && pass) setTimeout(() => A.confetti(), 350);
  }

  VIEWS.result = function () {
    const R = S.run, q = S.quiz, res = S.result, n = R.qs.length;
    const C = 2 * Math.PI * 70;
    const color = res.percent >= q.scoring.passingScore ? 'var(--mint)' : res.percent >= 50 ? 'var(--sun)' : 'var(--rose)';
    const mood = res.pass ? 'cheer' : res.percent >= 50 ? 'happy' : 'think';
    const t = res.tier;
    return `<main class="wrap">
      ${subHeader('Hasil latihan', 'hub')}
      <section class="result-card t-${themeOf(q)} rise">
        ${mascot(mood, 84)}
        <h2>${res.pass ? `Selamat, ${esc(S.name)}!` : `Tetap semangat, ${esc(S.name)}!`}</h2>
        <p class="small">${esc(q.title)}</p>
        <div class="ring">
          <svg width="168" height="168" viewBox="0 0 168 168"><circle cx="84" cy="84" r="70" stroke="rgba(255,255,255,.7)" stroke-width="14" fill="none"/>
          <circle class="fg" id="ringfg" cx="84" cy="84" r="70" stroke="${color}" stroke-width="14" fill="none" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-target="${C * (1 - res.percent / 100)}"/></svg>
          <div class="val"><b>${res.percent}</b><span>nilai</span></div>
        </div>
        <div class="row gap flexwrap" style="justify-content:center;gap:6px">
          <span class="pill dark">★ ${res.points} poin</span>
          <span class="pill ${res.pass ? 'mint' : 'rose'}">${res.pass ? '✓ Lulus' : '✗ Belum lulus'} (KKM ${q.scoring.passingScore})</span>
        </div>
        ${t ? `<div class="reward-badge pop"><span class="e">${esc(t.emoji)}</span><div><b>${esc(t.title)}</b><span>${esc(t.message)}</span></div></div>` : ''}
        ${t && t.code ? `<div class="reward-code"><div class="tiny muted">Kode hadiahmu, tunjukkan ke guru/panitia</div><b>${esc(t.code)}</b></div>` : ''}
        <div class="stats">
          <div class="stat"><b style="color:var(--mint)">${R.correct}</b><span>Benar</span></div>
          <div class="stat"><b style="color:var(--rose)">${R.wrong}</b><span>Salah</span></div>
          <div class="stat"><b>${R.skipped}</b><span>Kosong</span></div>
          <div class="stat"><b>${R.bestStreak}</b><span>Streak</span></div>
        </div>
        <p class="tiny">Waktu pengerjaan ${A.fmtDur(res.dur)}</p>
      </section>
      <div class="row gap result-actions">
        <button class="btn btn-primary grow" data-act="start">${icon('refresh', 'sm')} Ulangi</button>
        <button class="btn btn-outline grow" data-act="share">${icon('share', 'sm')} Bagikan</button>
      </div>
      ${q.lesson.length && !res.pass ? `<button class="tease" data-act="nav" data-to="lesson"><span class="tease-ic">${icon('book')}</span><span class="grow"><b>Baca lagi ringkasan materinya</b><span>Lihat konsep dan contoh soal sebelum mencoba lagi.</span></span><span class="tease-go">${icon('play', 'sm')}</span></button>` : ''}
      <div class="section-title"><h2>Pembahasan</h2><span class="muted small">${R.correct}/${n} benar</span></div>
      ${reviewHTML(R.qs, R.answers, q.scoring.showExplanation)}
    </main>`;
  };
  function reviewHTML(qs, answers, showExp) {
    return `<div class="review">${qs.map((x, i) => {
      const a = answers[i] || { resp: null, ok: false };
      const st = a.ok ? 'ok' : a.resp == null ? 'skip' : 'no';
      return `<div class="rv"><div class="rv-head"><span class="rv-dot ${st}">${a.ok ? '✓' : a.resp == null ? '–' : '✕'}</span><div class="rv-q"><span class="rv-n">Soal ${(x._i != null ? x._i : i) + 1}</span>${nl2br(x.question)}</div></div>
          <div class="rv-a">
            ${!a.ok ? `<div><span class="lab">Jawabanmu:</span>${esc(A.describe(x, a.resp))}</div>` : ''}
            <div><span class="lab">${a.ok ? 'Jawabanmu benar:' : 'Kunci:'}</span><b>${esc(A.describe(x, a.ok ? a.resp : x.answer))}</b></div>
          </div>
          ${showExp && x.explanation ? `<div class="rv-exp">💡 ${nl2br(x.explanation)}</div>` : ''}</div>`;
    }).join('')}</div>`;
  }

  /* ================= RIWAYAT ================= */
  VIEWS.history = function () {
    const h = history();
    return `<main class="wrap has-nav">
      ${subHeader('Riwayat latihan', 'home', h.length ? `<button class="round" data-act="clear-hist" aria-label="Hapus riwayat">${icon('trash', 'sm')}</button>` : '')}
      ${h.length ? `<p class="lead">Ketuk salah satu untuk melihat detail dan pembahasan.</p><div class="stack">${h.map((x, i) => `
        <button class="hist" data-act="hist-open" data-i="${i}">
          <span class="topic-ic t-${esc(x.theme || 'lavender')}">${esc(x.emoji || '📘')}</span>
          <span class="grow" style="min-width:0"><b class="ellip">${esc(x.title)}</b>
          <span class="tiny muted">${esc(x.name)}, ${x.correct}/${x.total} benar, ${new Date(x.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></span>
          <span class="sc" style="background:${scoreBg(x.percent)}">${x.percent}</span>
        </button>`).join('')}</div>`
        : `<div class="empty card">${mascot('think', 80)}<p class="muted">Belum ada riwayat. Hasil latihan yang selesai akan tersimpan di sini.</p><button class="btn btn-primary" data-act="nav" data-to="home">Pilih topik</button></div>`}
    </main>${bottomNav('history')}`;
  };
  VIEWS.hdetail = function () {
    const x = history()[S.hsel];
    if (!x) { S.view = 'history'; return VIEWS.history(); }
    const d = x.detail, n = x.total;
    const wrong = x.wrong != null ? x.wrong : (d ? d.ans.filter(a => !a.ok && a.resp != null).length : null);
    const skipped = x.skipped != null ? x.skipped : (d ? d.ans.filter(a => a.resp == null).length : null);
    const stillThere = S.quizzes.some(q => q.id === x.quizId && A.isActive(q));
    const filt = S.hfilter || 'all';
    const qs = [], ans = [];
    if (d) d.qs.forEach((q, i) => {
      const a = d.ans[i], st = a.ok ? 'ok' : a.resp == null ? 'skip' : 'no';
      if (filt === 'all' || (filt === 'no' && st !== 'ok') || filt === st) { qs.push({ ...q, _i: i }); ans.push(a); }
    });
    return `<main class="wrap">
      ${subHeader('Detail hasil', 'history')}
      <section class="hd-card t-${esc(x.theme || 'lavender')}">
        <div class="hd-top">
          <span class="topic-ic">${esc(x.emoji || '📘')}</span>
          <div class="grow" style="min-width:0">
            <h2>${esc(x.title)}</h2>
            <span class="tiny">${esc(x.name)}, ${esc(fmtAt(x.at))}</span>
          </div>
          <div class="sc big">${x.percent}</div>
        </div>
        <div class="row gap flexwrap" style="gap:6px">
          <span class="pill dark">★ ${x.points} poin</span>
          ${x.passingScore != null ? `<span class="pill ${x.pass ? 'mint' : 'rose'}">${x.pass ? '✓ Lulus' : '✗ Belum lulus'} (KKM ${x.passingScore})</span>` : ''}
          ${x.dur != null ? `<span class="pill">${icon('clock', 'sm')}${esc(A.fmtDur(x.dur))}</span>` : ''}
          ${x.tier ? `<span class="pill">${esc(x.tier.emoji)} ${esc(x.tier.title)}</span>` : ''}
        </div>
        ${x.tier && x.tier.code ? `<div class="reward-code"><div class="tiny muted">Kode hadiah</div><b>${esc(x.tier.code)}</b></div>` : ''}
        <div class="stats">
          <div class="stat"><b style="color:var(--mint)">${x.correct}</b><span>Benar</span></div>
          <div class="stat"><b style="color:var(--rose)">${wrong != null ? wrong : '–'}</b><span>Salah</span></div>
          <div class="stat"><b>${skipped != null ? skipped : '–'}</b><span>Kosong</span></div>
          <div class="stat"><b>${n}</b><span>Soal</span></div>
        </div>
        ${stillThere ? `<button class="btn btn-primary btn-block" data-act="hist-retry" data-id="${esc(x.quizId)}">${icon('refresh', 'sm')} Buka topik ini lagi</button>` : ''}
      </section>
      ${d ? `
      <div class="section-title"><h2>Pembahasan</h2><span class="muted small">${x.correct}/${n} benar</span></div>
      <div class="scroll-x chips" role="tablist" style="margin-bottom:12px">
        ${[['all', 'Semua', n], ['no', 'Salah & kosong', n - x.correct], ['ok', 'Benar', x.correct]].map(([k, l, c]) => `<button class="chip ${filt === k ? 'on' : ''}" data-act="hfilter" data-v="${k}">${l} (${c})</button>`).join('')}
      </div>
      ${qs.length ? reviewHTML(qs, ans, d.showExp) : `<div class="empty">${mascot('cheer', 72)}<p class="muted">Tidak ada soal di kategori ini.</p></div>`}`
      : `<div class="notice" style="margin-top:16px">Detail per soal tidak tersedia untuk riwayat ini karena dikerjakan sebelum fitur detail ada. Latihan berikutnya akan tersimpan lengkap.</div>`}
    </main>`;
  };

  /* ================= setelah render & event ================= */
  function afterRender() {
    const ring = $('#ringfg');
    if (ring) requestAnimationFrame(() => setTimeout(() => ring.style.strokeDashoffset = ring.dataset.target, 60));
    const s = $('#search');
    if (s) s.addEventListener('input', () => { S.search = s.value; $('#grid').innerHTML = gridHTML(); });
    const is = $('#isian');
    if (is && S.run && !S.run.revealed) {
      is.addEventListener('input', () => { S.run.sel = is.value; const sb = $('#submitBtn'); if (sb) sb.disabled = !is.value.trim(); });
      is.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      if (matchMedia('(min-width: 700px)').matches) is.focus({ preventScroll: true });
    }
    if (S.view === 'tool') mountTool();
  }

  function nav(to) {
    if (to === 'home') { S.quiz = S.quiz && S.quiz._direct ? S.quiz : null; return go('home'); }
    if (to === 'lesson' || to === 'cards' || to === 'hub') {
      if (!S.quiz) return go('home');
      if (to === 'cards') startDeck(false);
      return go(to);
    }
    if (to === 'tools') { S.quiz = S.quiz && S.quiz._direct ? S.quiz : null; return go('tools'); }
    if (to === 'history') return go('history');
    go('home');
  }

  app.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act;
    if (el.tagName === 'A') e.preventDefault();
    switch (act) {
      case 'nav': nav(el.dataset.to); break;
      case 'filter': S.filter = el.dataset.v; render(); break;
      case 'reload': S.loaded = false; render(); await loadQuizzes(); render(); break;
      case 'open': S.quiz = S.quizzes.find(x => x.id === el.dataset.id); if (S.quiz) go('hub'); break;
      case 'menu': openMenu(); break;
      case 'speak': e.stopPropagation(); A.speak(el.dataset.text, el.dataset.lang, el); break;
      case 'jump': { const t = $('#sec' + el.dataset.i); if (t) window.scrollTo({ top: t.getBoundingClientRect().top + scrollY - 80, behavior: 'smooth' }); break; }
      case 'read-done': {
        markRead(S.quiz);
        const n = el.dataset.next;
        if (n === 'cards') { startDeck(false); go('cards'); } else if (n === 'start') startQuiz(); else go('hub');
        break;
      }
      case 'tool': S.toolFrom = S.view === 'lesson' ? 'lesson' : 'tools'; S.tool = el.dataset.t; go('tool'); break;
      case 't-set': {
        const k = el.dataset.k; let v = el.dataset.v; if (/^\d+$/.test(v)) v = +v;
        S.T[k] = v; refreshTool(); break;
      }
      case 't-time': S.T.start = el.dataset.a; S.T.end = el.dataset.b; refreshTool(); break;
      case 'flip': if (!e.target.closest('.speak')) { S.deck.flipped = !S.deck.flipped; A.stopSpeak(); const f = $('.flip'); f && f.classList.toggle('flipped', S.deck.flipped); $$('.deck-actions button').forEach(b => b.disabled = !S.deck.flipped); const da = $('.deck-actions'); da && da.classList.toggle('wait', !S.deck.flipped); const hint = $('.deck-wrap > p'); if (hint) hint.textContent = S.deck.flipped ? 'Jujur, ya: kartu yang belum hafal akan muncul lagi.' : 'Pikirkan jawabannya dulu, lalu ketuk kartu.'; } break;
      case 'deck-yes': deckMark(true); break;
      case 'deck-no': deckMark(false); break;
      case 'deck-again': startDeck(true); render(); window.scrollTo(0, 0); break;
      case 'deck-all': startDeck(false); render(); window.scrollTo(0, 0); break;
      case 'start': startQuiz(); break;
      case 'resume': { const p = progGet(S.quiz); if (p) resumeQuiz(p); else startQuiz(); break; }
      case 'resume-key': {
        const p = progAll()[el.dataset.k]; if (!p) { render(); break; }
        S.quiz = p.quiz._direct ? null : (S.quizzes.find(x => x.id === el.dataset.k) || null);
        p.run.pkey = el.dataset.k;
        resumeQuiz(p); break;
      }
      case 'restart':
        if (await A.confirmSheet({ title: 'Mulai dari awal?', text: 'Jawaban yang sudah tersimpan akan dihapus.', ok: 'Mulai ulang', danger: true })) { progDel(S.quiz); startQuiz(); }
        break;
      case 'pick': pick(el); break;
      case 'submit': submit(); break;
      case 'next': next(); break;
      case 'quit':
        if (await A.confirmSheet({ title: 'Keluar dari latihan?', text: 'Tenang, jawabanmu sudah tersimpan. Kamu bisa lanjutkan nanti dari soal ini.', ok: 'Keluar', mood: 'sad' })) { saveProgress(); stopTimer(); go('hub', { replace: true }); }
        break;
      case 'share': share(); break;
      case 'edit-name': editName(); break;
      case 'hist-open': S.hsel = +el.dataset.i; S.hfilter = 'all'; go('hdetail'); break;
      case 'hfilter': S.hfilter = el.dataset.v; render(); break;
      case 'hist-retry': { const q = S.quizzes.find(x => x.id === el.dataset.id); if (q) { S.quiz = q; go('hub'); } break; }
      case 'clear-hist':
        if (await A.confirmSheet({ title: 'Hapus riwayat?', text: 'Riwayat di perangkat ini akan dihapus.', ok: 'Hapus', danger: true })) { LS.del('ancha.history'); render(); }
        break;
    }
  });
  app.addEventListener('input', e => {
    const k = e.target.dataset && e.target.dataset.tool; if (!k) return;
    const el = e.target;
    S.T[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value;
    if (el.type !== 'time' || el.value) refreshTool();
  });
  app.addEventListener('keydown', e => {
    if (e.target.classList && e.target.classList.contains('flip') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.target.click(); }
  });
  document.addEventListener('keydown', e => {
    if (S.view !== 'play' || !S.run || e.target.tagName === 'INPUT') return;
    const q = S.run.qs[S.run.idx];
    if (e.key === 'Enter') { e.preventDefault(); S.run.revealed ? next() : (hasSel(q, S.run.sel) && submit()); return; }
    if (S.run.revealed) return;
    const k = e.key.toUpperCase();
    if ((q.type === 'pg' || q.type === 'pgk')) {
      const i = /^[1-8]$/.test(k) ? +k - 1 : LETTERS.indexOf(k);
      if (i >= 0 && i < q.options.length) pick($(`[data-act="pick"][data-i="${i}"]`));
    } else if (q.type === 'bs') {
      if (k === 'B' || k === '1') pick($('[data-v="1"]'));
      if (k === 'S' || k === '2') pick($('[data-v="0"]'));
    }
  });

  function openMenu() {
    const s = A.openSheet(`<div class="menu-sheet">
      <button data-m="name">${icon('user')}<span><b>${S.name ? 'Ganti nama' : 'Isi namamu'}</b><small>${S.name ? esc(S.name) : 'Dipakai di hasil latihan'}</small></span></button>
      <button data-m="history">${icon('history')}<span><b>Riwayat latihan</b><small>Nilai & pembahasan yang sudah selesai</small></span></button>
      <button data-m="tools">${icon('shapes')}<span><b>Peraga interaktif</b><small>Sudut, luas, jam, bilangan prima</small></span></button>
      <a href="admin.html">${icon('settings')}<span><b>Masuk CMS</b><small>Untuk guru / orang tua</small></span></a>
    </div>`);
    s.addEventListener('click', e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      A.closeSheet();
      if (b.dataset.m === 'name') editName(); else nav(b.dataset.m);
    });
  }
  function editName(after) {
    const s = A.openSheet(`<div class="sheet-center">${mascot('happy', 72)}<h3>Siapa namamu?</h3>
      <input class="input" id="nm" maxlength="40" placeholder="Nama panggilan" value="${esc(S.name)}" style="text-align:center">
      <button class="btn btn-primary btn-block" id="nmok">Simpan</button></div>`);
    const inp = $('#nm', s); setTimeout(() => inp.focus(), 250);
    const save = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } S.name = v; LS.set('ancha.name', v); A.closeSheet(); if (after) after(); else render(); };
    $('#nmok', s).onclick = save;
    inp.onkeydown = e => { if (e.key === 'Enter') save(); };
  }
  async function share() {
    const q = S.quiz, res = S.result;
    const link = q._direct ? location.href : `${location.origin}${location.pathname}?k=${encodeURIComponent(q.id)}`;
    const text = `${res.tier ? res.tier.emoji + ' ' : ''}${S.name} dapat nilai ${res.percent} (${S.run.correct}/${S.run.qs.length} benar, ${res.points} poin) di latihan "${q.title}"!`;
    if (navigator.share) { try { await navigator.share({ title: q.title, text, url: link }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const s = A.openSheet(`<div class="sheet-center"><h3>Bagikan hasil</h3><p class="muted small">${esc(text)}</p>
      <div class="row gap"><a class="btn btn-mint grow" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text + ' ' + link)}">WhatsApp</a>
      <button class="btn btn-soft grow" id="cp">${icon('copy', 'sm')} Salin</button></div></div>`);
    $('#cp', s).onclick = async () => { await A.copyText(text + ' ' + link); toast('Tersalin ✓', 'ok'); };
  }

  /* ================= mulai ================= */
  async function openDirect(hash) {
    try {
      const q = A.normalizeQuiz(await A.unpackQuiz(hash.slice(3)));
      if (q && A.hasContentQ(q)) { q._direct = true; S.quiz = q; S.directHash = hash; return true; }
    } catch (e) { }
    toast('Link latihan tidak valid', 'error');
    return false;
  }
  async function boot() {
    const hash = location.hash;
    if (hash.startsWith('#d=') && await openDirect(hash)) {
      S.view = 'hub'; render();
      loadQuizzes();
      return;
    }
    render();
    await loadQuizzes();
    fromUrl();
    try { window.history.replaceState({ view: S.view }, '', location.href); } catch (e) { }
    render();
  }
  window.addEventListener('hashchange', async () => {
    if (!location.hash.startsWith('#d=') || S.view === 'play') return;
    if (await openDirect(location.hash)) { S.view = 'hub'; render(); window.scrollTo(0, 0); }
  });
  if (A.canSpeak()) { try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => { }; } catch (e) { } }
  boot();
})();
