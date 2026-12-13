/* Ancha — portal siswa */
(function () {
  'use strict';
  const A = window.Ancha;
  const { $, $$, esc, nl2br, LS, icon, mascot, toast, LETTERS, TYPES } = A;
  const app = document.getElementById('app');

  const S = {
    quizzes: [], loaded: false, loadError: false,
    name: LS.get('ancha.name', ''),
    view: 'home', quiz: null, run: null, result: null, hsel: null,
    filter: 'Semua', search: ''
  };
  let timerId = null;

  /* ---------- data ---------- */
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
  const history = () => LS.get('ancha.history', []);
  const HIST_MAX = 60, HIST_DETAIL_MAX = 30;

  /* ---------- progres tersimpan (lanjutkan latihan) ---------- */
  const PROG_KEY = 'ancha.progress', PROG_TTL = 14 * 86400000, PROG_MAX = 6;
  function hashStr(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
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
    const now = Date.now();
    const m = progAll();
    if (!R.pkey) R.pkey = progKey(q);
    m[R.pkey] = {
      savedAt: now, name: S.name,
      quiz: { ...q, questions: [] },           // soal tidak disalin dua kali; urutan soal ada di run.qs
      run: {
        ...R,
        elapsed: now - R.startedAt,
        qElapsed: now - R.qStart,
        remaining: R.deadline ? Math.max(0, R.deadline - now) : null
      }
    };
    const keys = Object.keys(m).sort((a, b) => m[b].savedAt - m[a].savedAt);
    keys.slice(PROG_MAX).forEach(k => delete m[k]);
    try { localStorage.setItem(PROG_KEY, JSON.stringify(m)); } catch (e) { /* penyimpanan penuh: lewati */ }
  }
  function resumeQuiz(p) {
    const now = Date.now(), r = p.run;
    if (!r.pkey && S.quiz) r.pkey = progKey(S.quiz);
    if (!S.quiz) { S.quiz = A.normalizeQuiz({ ...p.quiz, questions: r.qs }); if (p.quiz._direct) S.quiz._direct = true; }
    if (p.name) { S.name = p.name; LS.set('ancha.name', p.name); }
    S.run = {
      ...r,
      startedAt: now - (r.elapsed || 0),
      // timer per soal: lanjut dari sisa waktu soal itu; timer total: waktu berhenti selama ditinggal
      qStart: now - Math.min(r.qElapsed || 0, S.quiz.scoring.timerMode === 'perQuestion' ? S.quiz.scoring.timerPerQuestion * 1000 - 3000 : Infinity),
      deadline: r.remaining != null ? now + Math.max(r.remaining, 5000) : null
    };
    ['elapsed', 'qElapsed', 'remaining'].forEach(k => delete S.run[k]);
    // soal terakhir sudah dicek tapi belum ditekan "Lanjut" → langsung ke soal berikutnya
    if (S.run.revealed || S.run.answers[S.run.idx]) {
      S.run.idx++; S.run.sel = null; S.run.revealed = false; S.run.qStart = now;
      if (S.run.idx >= S.run.qs.length) { S.view = 'play'; return finish(); }
    }
    go('play', false);
    startTimer();
    toast(`Lanjut dari soal ${S.run.idx + 1} 👍`);
  }
  // daftar latihan yang belum selesai & masih bisa dilanjutkan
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
  function saveHistory(h) {
    h = h.slice(0, HIST_MAX);
    h.forEach((x, i) => { if (i >= HIST_DETAIL_MAX && x.detail) delete x.detail; });
    // kalau penyimpanan penuh, buang detail dari riwayat paling lama dulu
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

  /* ---------- router kecil ---------- */
  function go(view, push = true) {
    stopTimer();
    S.view = view;
    if (push) {
      const url = new URL(location.href);
      url.hash = '';
      if ((view === 'intro') && S.quiz && !S.quiz._direct) url.searchParams.set('k', S.quiz.id);
      else if (view === 'home' || view === 'history' || view === 'hdetail') url.searchParams.delete('k');
      if (S.quiz && S.quiz._direct && view !== 'home' && view !== 'history' && view !== 'hdetail') url.hash = location.hash;
      history_push(view, url);
    }
    render();
    window.scrollTo(0, 0);
  }
  function history_push(view, url) { try { window.history.pushState({ view }, '', url); } catch (e) { } }
  window.addEventListener('popstate', async ev => {
    if (S.view === 'play') {
      history_push('play', location.href);
      if (await A.confirmSheet({ title: 'Keluar dari latihan?', text: 'Tenang, jawabanmu sudah tersimpan. Kamu bisa lanjutkan nanti dari soal ini.', ok: 'Keluar', mood: 'sad' })) { saveProgress(); stopTimer(); S.view = 'home'; render(); }
      return;
    }
    const sv = ev.state && ev.state.view;
    if (sv === 'history' || (sv === 'hdetail' && S.hsel != null)) S.view = sv;
    else S.view = new URL(location.href).searchParams.get('k') && S.quiz ? 'intro' : 'home';
    render();
  });

  /* ---------- render ---------- */
  function render() {
    const v = { home: viewHome, intro: viewIntro, play: viewPlay, result: viewResult, history: viewHistory, hdetail: viewHistDetail }[S.view] || viewHome;
    app.innerHTML = v();
    afterRender();
  }

  function topbar(extra = '') {
    return `<header class="topbar"><div class="topbar-inner">
      <a class="brand" href="./" data-act="home">${mascot('happy', 38)}<div><b>Ancha</b><small>Latihan soal</small></div></a>
      <div class="spacer"></div>${extra}
      <button class="btn btn-soft btn-sm" data-act="history">${icon('history', 'sm')} Riwayat</button>
    </div></header>`;
  }
  function greet() {
    const h = new Date().getHours();
    return h < 11 ? 'Selamat pagi ☀️' : h < 15 ? 'Selamat siang 🌤️' : h < 18 ? 'Selamat sore 🌇' : 'Selamat malam 🌙';
  }

  function viewHome() {
    const active = S.quizzes.filter(A.isActive);
    const subjects = ['Semua', ...new Set(active.map(q => q.subject).filter(Boolean))];
    if (!subjects.includes(S.filter)) S.filter = 'Semua';
    return `${topbar()}
    <main class="wrap">
      <section class="hero card rise">
        <div class="hero-text">
          <p class="eyebrow">${greet()}</p>
          <h1>${S.name ? `Hai, ${esc(S.name)}!` : 'Hai, teman belajar!'}</h1>
          <p class="muted">Pilih latihan, kerjakan santai, kumpulkan bintangmu.</p>
          <button class="link-btn" data-act="edit-name">${S.name ? 'Ganti nama' : 'Isi namamu dulu'}</button>
        </div>
        <div class="hero-mascot bob">${mascot('happy', 104)}</div>
      </section>
      ${pendingHTML()}
      ${active.length > 3 ? `<label class="search"><span class="sr">Cari latihan</span>${icon('search')}<input class="input" id="search" type="search" placeholder="Cari latihan…" value="${esc(S.search)}" autocomplete="off"></label>` : '<div style="height:10px"></div>'}
      ${subjects.length > 2 ? `<div class="scroll-x" role="tablist">${subjects.map(s => `<button class="chip ${s === S.filter ? 'on' : ''}" data-act="filter" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
      <div id="grid">${gridHTML()}</div>
      <footer class="foot">Dibuat dengan 💜 · <a href="admin.html">Masuk CMS</a></footer>
    </main>`;
  }

  function pendingHTML() {
    const list = pendingList();
    if (!list.length) return '';
    return `<div class="section-title" style="margin-top:14px"><h2>Lanjutkan latihan</h2></div>
      <div class="stack" style="margin-bottom:6px">${list.map(({ key, p }) => `
        <button class="hist resume-card t-${esc(p.quiz.theme || 'lavender')}" data-act="resume-key" data-k="${esc(key)}">
          <div class="qc-emoji" style="width:48px;height:48px;border-radius:15px;font-size:24px">${esc(p.quiz.emoji || '📘')}</div>
          <div class="grow" style="min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.quiz.title)}</b>
            <span class="tiny muted">${esc(p.name || '')} · ${progDone(p)}/${p.run.qs.length} soal · ${esc(ago(p.savedAt))}</span>
            <div class="progress" style="margin-top:6px"><i style="width:${progDone(p) / p.run.qs.length * 100}%"></i></div></div>
          <span class="pill brand">▶ Lanjut</span>
        </button>`).join('')}</div>`;
  }

  function gridHTML() {
    if (!S.loaded) return `<div class="quiz-grid">${'<div class="skel" style="height:92px"></div>'.repeat(4)}</div>`;
    const active = S.quizzes.filter(A.isActive);
    const best = bestScores();
    const term = S.search.trim().toLowerCase();
    const list = active.filter(q => (S.filter === 'Semua' || q.subject === S.filter) &&
      (!term || `${q.title} ${q.subject} ${q.level}`.toLowerCase().includes(term)));
    if (!active.length) return `<div class="empty card">${mascot('think', 90)}<h3>${S.loadError ? 'Belum bisa memuat latihan' : 'Belum ada latihan aktif'}</h3>
      <p class="muted small">${S.loadError ? 'Periksa koneksi lalu coba lagi.' : 'Latihan baru akan muncul di sini begitu gurumu menerbitkannya.'}</p>
      ${S.loadError ? `<button class="btn btn-soft" data-act="reload">${icon('refresh', 'sm')} Coba lagi</button>` : ''}</div>`;
    if (!list.length) return `<div class="empty">${mascot('think', 72)}<p class="muted">Tidak ada latihan yang cocok.</p></div>`;
    return `<div class="quiz-grid">${list.map((q, i) => `
      <button class="quiz-card t-${q.theme} rise" style="animation-delay:${Math.min(i, 8) * 40}ms" data-act="open" data-id="${esc(q.id)}">
        <div class="qc-emoji">${esc(q.emoji)}</div>
        <div class="qc-body">
          <div class="qc-sub">${esc([q.subject, q.level].filter(Boolean).join(' · ') || 'Latihan')}</div>
          <h3>${esc(q.title)}</h3>
          <div class="qc-meta"><span class="pill">${q.questions.length} soal</span>${q.scoring.timerMode !== 'none' ? `<span class="pill">${icon('clock', 'sm')}${esc(A.timerLabel(q.scoring))}</span>` : ''}${q.expiresAt ? `<span class="pill sun">s/d ${esc(A.fmtDate(q.expiresAt))}</span>` : ''}</div>
        </div>
        ${best[q.id] != null ? `<span class="qc-best">★ ${best[q.id]}</span>` : ''}
      </button>`).join('')}</div>`;
  }

  const progDone = p => p.run.answers.filter(Boolean).length;
  const progNext = p => Math.min(p.run.qs.length, (p.run.revealed ? p.run.idx + 2 : p.run.idx + 1));
  function ago(t) {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'baru saja'; if (m < 60) return m + ' menit lalu';
    const h = Math.round(m / 60); if (h < 24) return h + ' jam lalu';
    return Math.round(h / 24) + ' hari lalu';
  }

  function viewIntro() {
    const q = S.quiz, sc = q.scoring, rw = q.reward;
    const prog = progGet(q);
    const expired = A.isExpired(q), inactive = q.active === false;
    const types = [...new Set(q.questions.map(x => x.type))].map(t => TYPES[t].label).join(', ');
    return `${topbar()}
    <main class="wrap">
      <button class="btn btn-ghost btn-sm" data-act="home" style="margin:6px 0 0 -8px">${icon('back', 'sm')} Semua latihan</button>
      <article class="card intro t-${q.theme} rise">
        <div class="intro-head">
          <div class="intro-emoji pop">${esc(q.emoji)}</div>
          <div class="qc-sub">${esc([q.subject, q.level].filter(Boolean).join(' · '))}</div>
          <h1 style="font-size:clamp(24px,5.5vw,30px)">${esc(q.title)}</h1>
          ${q.description ? `<p class="muted" style="max-width:480px">${nl2br(q.description)}</p>` : ''}
        </div>
        <div class="intro-body">
          ${prog && !(expired || inactive) ? `<div class="resume-box">
            <div class="resume-info">${mascot('happy', 44)}<div><b>Latihanmu belum selesai</b><span class="small muted">${esc(prog.name || '')} · sudah ${progDone(prog)} dari ${prog.run.qs.length} soal · ${esc(ago(prog.savedAt))}</span></div></div>
            <div class="progress"><i style="width:${progDone(prog) / prog.run.qs.length * 100}%"></i></div>
            <button class="btn btn-primary btn-lg btn-block" data-act="resume">▶ Lanjutkan dari soal ${progNext(prog)}</button>
            <button class="btn btn-soft btn-block" data-act="restart">Mulai dari awal</button>
          </div>` : ''}
          <div class="facts">
            <div class="fact"><b>${q.questions.length}</b><span>soal</span></div>
            <div class="fact"><b>${sc.timerMode === 'none' ? '∞' : sc.timerMode === 'total' ? sc.timerTotal + "'" : sc.timerPerQuestion + '"'}</b><span>${sc.timerMode === 'none' ? 'tanpa batas waktu' : sc.timerMode === 'total' ? 'menit total' : 'detik per soal'}</span></div>
            <div class="fact"><b>+${sc.pointsCorrect}</b><span>poin/benar${sc.pointsWrong ? ` · −${sc.pointsWrong} salah` : ''}</span></div>
            <div class="fact"><b>${sc.passingScore}</b><span>nilai lulus</span></div>
          </div>
          <div class="row gap flexwrap" style="gap:6px">
            <span class="pill brand wrapok">${esc(types)}</span>
            ${sc.speedBonus && sc.timerMode === 'perQuestion' ? '<span class="pill sun">⚡ Bonus cepat</span>' : ''}
            ${sc.streakBonus ? `<span class="pill rose">🔥 Bonus streak +${sc.streakBonusPoints}</span>` : ''}
            <span class="pill">${sc.feedback === 'instant' ? 'Jawaban langsung dicek' : 'Hasil di akhir'}</span>
          </div>
          ${rw.enabled ? `<div><h3 style="margin-bottom:8px">🎁 Hadiah menantimu</h3><div class="tiers">${rw.tiers.map(t => `<div class="tier"><span class="e">${esc(t.emoji)}</span><b>${esc(t.title)}</b>${t.code ? '<span class="pill sun">+ kode hadiah</span>' : ''}<span class="min">≥ ${t.min}</span></div>`).join('')}</div></div>` : ''}
          ${expired || inactive ? `<div class="notice warn">⏰ Latihan ini sudah ${expired ? 'berakhir' : 'ditutup'}.</div>` : `
          ${prog ? '' : `
          <label class="field"><span class="lbl">Nama kamu</span><input class="input" id="name" maxlength="40" placeholder="Tulis nama panggilan" value="${esc(S.name)}" autocomplete="nickname"></label>
          <button class="btn btn-primary btn-lg btn-block" data-act="start">Mulai latihan ✨</button>`}`}
        </div>
      </article>
    </main>`;
  }

  /* ---------- sesi latihan ---------- */
  function startQuiz() {
    const nameEl = $('#name');
    const nm = (nameEl ? nameEl.value : S.name).trim();
    if (!nm) { toast('Tulis namamu dulu, ya 😊'); nameEl && nameEl.focus(); return; }
    S.name = nm; LS.set('ancha.name', nm);
    const q = S.quiz, sc = q.scoring;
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
    go('play', false);
    saveProgress();
    startTimer();
  }

  function viewPlay() {
    const R = S.run, q = S.quiz, sc = q.scoring, cur = R.qs[R.idx], n = R.qs.length;
    const pct = ((R.idx + (R.revealed ? 1 : 0)) / n) * 100;
    const a = R.answers[R.idx];
    return `<div class="play t-${q.theme}">
      <div class="play-top"><div class="play-top-inner">
        <div class="row gap">
          <button class="btn btn-soft btn-icon sm" data-act="quit" aria-label="Keluar">${icon('close', 'sm')}</button>
          <b style="font-family:var(--display);font-weight:600">${R.idx + 1}<span class="muted">/${n}</span></b>
          <div class="spacer"></div>
          ${sc.timerMode !== 'none' ? `<span class="pill timer-pill" id="timer">${icon('clock', 'sm')}<span>–:–</span></span>` : ''}
          ${R.streak >= 2 ? `<span class="pill rose">${icon('flame', 'sm')}${R.streak}</span>` : ''}
          <span class="pill brand score-pill">★ ${R.points}</span>
        </div>
        <div class="progress" aria-hidden="true"><i style="width:${pct}%"></i></div>
      </div></div>
      <main class="wrap" style="padding-bottom:12px">
        <section class="card q-card rise" key="${R.idx}">
          <div class="row gap"><span class="q-num">Soal ${R.idx + 1}</span><span class="pill">${TYPES[cur.type].hint}</span></div>
          <div class="q-text">${nl2br(cur.question)}</div>
          ${answersHTML(cur, R, a)}
        </section>
      </main>
      <div class="play-foot"><div class="play-foot-inner">
        ${R.revealed ? feedbackHTML(cur, a, sc) : ''}
        ${R.revealed
        ? `<button class="btn btn-dark btn-lg btn-block" data-act="next" id="nextBtn">${R.idx + 1 < n ? 'Lanjut →' : 'Lihat hasil 🎉'}</button>`
        : `<button class="btn btn-primary btn-lg btn-block" data-act="submit" id="submitBtn" ${hasSel(cur, R.sel) ? '' : 'disabled'}>${sc.feedback === 'instant' ? 'Cek jawaban' : (R.idx + 1 < n ? 'Lanjut →' : 'Selesai')}</button>`}
      </div></div>
    </div>`;
  }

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
    else if (q.type === 'pgk') {
      const i = +el.dataset.i; const s = new Set(R.sel || []);
      s.has(i) ? s.delete(i) : s.add(i); R.sel = [...s];
    }
    // update tanpa render ulang penuh supaya halus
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
      render();
      saveProgress();
      if (navigator.vibrate) navigator.vibrate(ok ? 18 : [30, 40, 30]);
      setTimeout(() => { const nb = $('#nextBtn'); nb && nb.focus({ preventScroll: true }); }, 50);
    } else next();
  }

  function next() {
    const R = S.run;
    R.idx++; R.sel = null; R.revealed = false; R.qStart = Date.now();
    if (R.idx >= R.qs.length) return finish();
    render();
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
    stopTimer();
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
      quizId: q.id, title: q.title, emoji: q.emoji, theme: q.theme, subject: q.subject, level: q.level, name: S.name,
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
    go('result', false);
    if (q.reward.enabled && q.reward.confetti && pass) setTimeout(() => A.confetti(), 350);
  }

  function viewResult() {
    const R = S.run, q = S.quiz, res = S.result, n = R.qs.length;
    const C = 2 * Math.PI * 70;
    const color = res.percent >= q.scoring.passingScore ? 'var(--mint)' : res.percent >= 50 ? 'var(--sun)' : 'var(--rose)';
    const mood = res.pass ? 'cheer' : res.percent >= 50 ? 'happy' : 'think';
    const t = res.tier;
    return `${topbar()}
    <main class="wrap">
      <section class="card result-card rise">
        ${mascot(mood, 84)}
        <h2>${res.pass ? `Selamat, ${esc(S.name)}!` : `Tetap semangat, ${esc(S.name)}!`}</h2>
        <p class="muted small">${esc(q.title)}</p>
        <div class="ring">
          <svg width="168" height="168" viewBox="0 0 168 168"><circle cx="84" cy="84" r="70" stroke="#EFE8DF" stroke-width="14" fill="none"/>
          <circle class="fg" id="ringfg" cx="84" cy="84" r="70" stroke="${color}" stroke-width="14" fill="none" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-target="${C * (1 - res.percent / 100)}"/></svg>
          <div class="val"><b>${res.percent}</b><span>nilai</span></div>
        </div>
        <div class="row gap flexwrap" style="justify-content:center;gap:6px">
          <span class="pill brand">★ ${res.points} poin</span>
          <span class="pill ${res.pass ? 'mint' : 'rose'}">${res.pass ? '✓ Lulus' : '✗ Belum lulus'} (KKM ${q.scoring.passingScore})</span>
        </div>
        ${t ? `<div class="reward-badge pop"><span class="e">${esc(t.emoji)}</span><div><b>${esc(t.title)}</b><span>${esc(t.message)}</span></div></div>` : ''}
        ${t && t.code ? `<div class="reward-code"><div class="tiny muted">Kode hadiahmu — tunjukkan ke guru/panitia</div><b>${esc(t.code)}</b></div>` : ''}
        <div class="stats">
          <div class="stat"><b style="color:var(--mint)">${R.correct}</b><span>Benar</span></div>
          <div class="stat"><b style="color:var(--rose)">${R.wrong}</b><span>Salah</span></div>
          <div class="stat"><b>${R.skipped}</b><span>Kosong</span></div>
          <div class="stat"><b>${R.bestStreak}</b><span>Streak</span></div>
        </div>
        <p class="tiny muted">Waktu pengerjaan ${A.fmtDur(res.dur)}</p>
        <div class="row gap" style="width:100%;max-width:520px;flex-wrap:wrap">
          <button class="btn btn-primary grow" data-act="retry">${icon('refresh', 'sm')} Ulangi</button>
          <button class="btn btn-outline grow" data-act="share">${icon('share', 'sm')} Bagikan</button>
          <button class="btn btn-soft grow" data-act="home">${icon('home', 'sm')} Beranda</button>
        </div>
      </section>
      <div class="section-title"><h2>Pembahasan</h2><span class="muted small">${R.correct}/${n} benar</span></div>
      ${reviewHTML(R.qs, R.answers, q.scoring.showExplanation)}
    </main>`;
  }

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

  const fmtAt = t => new Date(t).toLocaleString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const scoreBg = p => p >= 75 ? 'var(--mint-soft)' : p >= 50 ? 'var(--sun-soft)' : 'var(--rose-soft)';

  function viewHistDetail() {
    const x = history()[S.hsel];
    if (!x) { S.view = 'history'; return viewHistory(); }
    const d = x.detail;
    const n = x.total, wrong = x.wrong != null ? x.wrong : (d ? d.ans.filter(a => !a.ok && a.resp != null).length : null);
    const skipped = x.skipped != null ? x.skipped : (d ? d.ans.filter(a => a.resp == null).length : null);
    const stillThere = S.quizzes.some(q => q.id === x.quizId && A.isActive(q));
    const filt = S.hfilter || 'all';
    let qs = [], ans = [];
    if (d) d.qs.forEach((q, i) => {
      const a = d.ans[i];
      const st = a.ok ? 'ok' : a.resp == null ? 'skip' : 'no';
      if (filt === 'all' || (filt === 'no' && st !== 'ok') || filt === st) { qs.push({ ...q, _i: i }); ans.push(a); }
    });
    return `${topbar()}
    <main class="wrap">
      <button class="btn btn-ghost btn-sm" data-act="history" style="margin:6px 0 0 -8px">${icon('back', 'sm')} Riwayat</button>
      <section class="card hd-card t-${esc(x.theme || 'lavender')} rise">
        <div class="hd-top">
          <div class="qc-emoji" style="width:56px;height:56px;border-radius:17px;font-size:28px">${esc(x.emoji || '📘')}</div>
          <div class="grow" style="min-width:0">
            ${x.subject || x.level ? `<div class="qc-sub">${esc([x.subject, x.level].filter(Boolean).join(' · '))}</div>` : ''}
            <h2 style="margin:2px 0 4px">${esc(x.title)}</h2>
            <span class="tiny muted">${esc(x.name)} · ${esc(fmtAt(x.at))}</span>
          </div>
          <div class="sc big" style="background:${scoreBg(x.percent)}">${x.percent}</div>
        </div>
        <div class="row gap flexwrap" style="gap:6px">
          <span class="pill brand">★ ${x.points} poin</span>
          ${x.passingScore != null ? `<span class="pill ${x.pass ? 'mint' : 'rose'}">${x.pass ? '✓ Lulus' : '✗ Belum lulus'} (KKM ${x.passingScore})</span>` : ''}
          ${x.dur != null ? `<span class="pill">${icon('clock', 'sm')}${esc(A.fmtDur(x.dur))}</span>` : ''}
          ${x.tier ? `<span class="pill sun">${esc(x.tier.emoji)} ${esc(x.tier.title)}</span>` : ''}
        </div>
        ${x.tier && x.tier.code ? `<div class="reward-code"><div class="tiny muted">Kode hadiah</div><b>${esc(x.tier.code)}</b></div>` : ''}
        <div class="stats">
          <div class="stat"><b style="color:var(--mint)">${x.correct}</b><span>Benar</span></div>
          <div class="stat"><b style="color:var(--rose)">${wrong != null ? wrong : '–'}</b><span>Salah</span></div>
          <div class="stat"><b>${skipped != null ? skipped : '–'}</b><span>Kosong</span></div>
          <div class="stat"><b>${n}</b><span>Soal</span></div>
        </div>
        ${stillThere ? `<button class="btn btn-primary btn-block" data-act="hist-retry" data-id="${esc(x.quizId)}">${icon('refresh', 'sm')} Kerjakan lagi</button>` : ''}
      </section>
      ${d ? `
      <div class="section-title"><h2>Pembahasan</h2><span class="muted small">${x.correct}/${n} benar</span></div>
      <div class="scroll-x" role="tablist" style="margin-bottom:10px">
        ${[['all', 'Semua', n], ['no', 'Salah & kosong', n - x.correct], ['ok', 'Benar', x.correct]].map(([k, l, c]) => `<button class="chip ${filt === k ? 'on' : ''}" data-act="hfilter" data-v="${k}">${l} · ${c}</button>`).join('')}
      </div>
      ${qs.length ? reviewHTML(qs, ans, d.showExp) : `<div class="empty">${mascot('cheer', 72)}<p class="muted">Tidak ada soal di kategori ini.</p></div>`}`
      : `<div class="notice" style="margin-top:16px">Detail per soal tidak tersedia untuk riwayat ini (dikerjakan sebelum fitur detail ada). Latihan berikutnya akan tersimpan lengkap.</div>`}
    </main>`;
  }
  function viewHistory() {
    const h = history();
    return `${topbar()}
    <main class="wrap">
      <button class="btn btn-ghost btn-sm" data-act="home" style="margin:6px 0 0 -8px">${icon('back', 'sm')} Beranda</button>
      <div class="section-title" style="margin-top:8px"><h2>Riwayat latihanmu</h2>${h.length ? '<button class="link-btn" data-act="clear-hist">Hapus</button>' : ''}</div>
      ${h.length ? `<p class="tiny muted" style="margin:-4px 0 10px">Ketuk salah satu untuk melihat detail & pembahasan.</p><div class="stack">${h.map((x, i) => `
        <button class="hist t-${esc(x.theme || 'lavender')}" data-act="hist-open" data-i="${i}">
          <div class="qc-emoji" style="width:48px;height:48px;border-radius:15px;font-size:24px">${esc(x.emoji || '📘')}</div>
          <div class="grow" style="min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.title)}</b>
          <span class="tiny muted">${esc(x.name)} · ${x.correct}/${x.total} benar · ${new Date(x.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
          <div class="sc" style="background:${scoreBg(x.percent)}">${x.percent}</div>
          <span class="hist-chev" aria-hidden="true">›</span>
        </button>`).join('')}</div>`
        : `<div class="empty card">${mascot('think', 80)}<p class="muted">Belum ada riwayat. Yuk mulai latihan pertamamu!</p><button class="btn btn-primary" data-act="home">Lihat latihan</button></div>`}
    </main>`;
  }

  /* ---------- event ---------- */
  function afterRender() {
    const ring = $('#ringfg');
    if (ring) requestAnimationFrame(() => setTimeout(() => ring.style.strokeDashoffset = ring.dataset.target, 60));
    const s = $('#search');
    if (s) s.addEventListener('input', () => { S.search = s.value; $('#grid').innerHTML = gridHTML(); });
    const is = $('#isian');
    if (is && !S.run.revealed) {
      is.addEventListener('input', () => { S.run.sel = is.value; const sb = $('#submitBtn'); if (sb) sb.disabled = !is.value.trim(); });
      is.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      if (matchMedia('(min-width: 700px)').matches) is.focus({ preventScroll: true });
    }
    const tb = $('.topbar');
    if (tb) tb.classList.toggle('scrolled', scrollY > 4);
  }
  window.addEventListener('scroll', () => { const tb = $('.topbar'); if (tb) tb.classList.toggle('scrolled', scrollY > 4); }, { passive: true });

  app.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act;
    if (el.tagName === 'A') e.preventDefault();
    switch (act) {
      case 'home': S.quiz = S.quiz && S.quiz._direct ? S.quiz : null; go('home'); break;
      case 'history': go('history'); break;
      case 'hist-open': S.hsel = +el.dataset.i; S.hfilter = 'all'; go('hdetail'); break;
      case 'hfilter': S.hfilter = el.dataset.v; render(); break;
      case 'hist-retry': { const q = S.quizzes.find(x => x.id === el.dataset.id); if (q) { S.quiz = q; go('intro'); } break; }
      case 'filter': S.filter = el.dataset.v; render(); break;
      case 'reload': S.loaded = false; render(); await loadQuizzes(); render(); break;
      case 'open': S.quiz = S.quizzes.find(x => x.id === el.dataset.id); if (S.quiz) go('intro'); break;
      case 'start': startQuiz(); break;
      case 'resume': { const p = progGet(S.quiz); if (p) resumeQuiz(p); else startQuiz(); break; }
      case 'resume-key': {
        const p = progAll()[el.dataset.k]; if (!p) { render(); break; }
        S.quiz = p.quiz._direct ? null : (S.quizzes.find(x => x.id === el.dataset.k) || null);
        p.run.pkey = el.dataset.k;
        resumeQuiz(p); break;
      }
      case 'restart':
        if (await A.confirmSheet({ title: 'Mulai dari awal?', text: 'Jawaban yang sudah tersimpan akan dihapus.', ok: 'Mulai ulang', danger: true })) { progDel(S.quiz); render(); }
        break;
      case 'pick': pick(el); break;
      case 'submit': submit(); break;
      case 'next': next(); break;
      case 'retry': go('intro', false); break;
      case 'quit':
        if (await A.confirmSheet({ title: 'Keluar dari latihan?', text: 'Tenang, jawabanmu sudah tersimpan. Kamu bisa lanjutkan nanti dari soal ini.', ok: 'Keluar', mood: 'sad' })) { saveProgress(); stopTimer(); go('intro', false); }
        break;
      case 'share': share(); break;
      case 'edit-name': editName(); break;
      case 'clear-hist':
        if (await A.confirmSheet({ title: 'Hapus riwayat?', text: 'Riwayat di perangkat ini akan dihapus.', ok: 'Hapus', danger: true })) { LS.del('ancha.history'); render(); }
        break;
    }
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

  function editName() {
    const s = A.openSheet(`<div class="sheet-center">${mascot('happy', 72)}<h3>Siapa namamu?</h3>
      <input class="input" id="nm" maxlength="40" placeholder="Nama panggilan" value="${esc(S.name)}" style="text-align:center">
      <button class="btn btn-primary btn-block" id="nmok">Simpan</button></div>`);
    const inp = $('#nm', s); setTimeout(() => inp.focus(), 250);
    const save = () => { const v = inp.value.trim(); if (!v) return; S.name = v; LS.set('ancha.name', v); A.closeSheet(); render(); };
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

  /* ---------- mulai ---------- */
  async function boot() {
    const hash = location.hash;
    if (hash.startsWith('#d=')) {
      try {
        const q = A.normalizeQuiz(await A.unpackQuiz(hash.slice(3)));
        if (q && q.questions.length) { q._direct = true; S.quiz = q; S.view = 'intro'; render(); loadQuizzes().then(() => { if (S.view === 'home') render(); }); return; }
      } catch (e) { toast('Link latihan tidak valid', 'error'); }
    }
    render();
    await loadQuizzes();
    const k = new URLSearchParams(location.search).get('k');
    if (k) {
      const q = S.quizzes.find(x => x.id === k);
      if (q) { S.quiz = q; S.view = 'intro'; }
      else toast('Latihan tidak ditemukan', 'error');
    }
    render();
  }
  window.addEventListener('hashchange', async () => {
    if (!location.hash.startsWith('#d=') || S.view === 'play') return;
    try {
      const q = A.normalizeQuiz(await A.unpackQuiz(location.hash.slice(3)));
      if (q && q.questions.length) { q._direct = true; S.quiz = q; S.view = 'intro'; render(); window.scrollTo(0, 0); }
    } catch (e) { toast('Link latihan tidak valid', 'error'); }
  });
  boot();
})();
