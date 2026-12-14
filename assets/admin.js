/* Ancha — CMS pembuat latihan soal */
(function () {
  'use strict';
  const A = window.Ancha;
  const { $, $$, esc, nl2br, LS, icon, mascot, toast, LETTERS, TYPES, DIFFS, LEVELS, THEMES } = A;
  const root = document.getElementById('admin');
  const BATCH = 10;

  /* ================= pengaturan ================= */
  const PROVIDERS = {
    claude: { name: 'Claude', by: 'Anthropic', model: 'claude-sonnet-5-5', models: ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'], keyUrl: 'https://console.anthropic.com/settings/keys', keyHint: 'sk-ant-…' },
    gemini: { name: 'Gemini', by: 'Google · ada kuota gratis', model: 'gemini-flash-latest', models: ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-2.5-pro'], keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'AIza…' },
    openai: { name: 'ChatGPT', by: 'OpenAI', model: 'gpt-5-mini', models: ['gpt-5-mini', 'gpt-5', 'gpt-4.1-mini'], keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'sk-…' },
    openrouter: { name: 'OpenRouter', by: 'Model gratis', model: 'openrouter/free', models: ['openrouter/free'], keyUrl: 'https://openrouter.ai/settings/keys', keyHint: 'sk-or-…' },
    manual: { name: 'Salin-tempel', by: 'Gratis · tanpa API key', model: '', models: [], manual: true }
  };
  function guessRepo() {
    const h = location.hostname;
    if (h.endsWith('.github.io')) {
      const owner = h.split('.')[0];
      const seg = location.pathname.split('/').filter(Boolean)[0];
      return { owner, repo: seg && !seg.includes('.') ? seg : `${owner}.github.io` };
    }
    return { owner: 'tithodr', repo: 'ancha' };
  }
  function loadSettings() {
    const g = guessRepo(), s = LS.get('ancha.settings', {});
    const models = {}; Object.keys(PROVIDERS).forEach(k => models[k] = PROVIDERS[k].model);
    return {
      provider: PROVIDERS[s.provider] ? s.provider : 'claude',
      models: { ...models, ...(s.models || {}) },
      keys: { claude: '', gemini: '', openai: '', openrouter: '', ...(s.keys || {}) },
      gh: { owner: g.owner, repo: g.repo, branch: 'main', path: 'data/quizzes.json', token: '', ...(s.gh || {}) }
    };
  }
  let ST = loadSettings();
  const saveSettings = () => LS.set('ancha.settings', ST);
  const aiReady = () => ST.provider === 'manual' || !!(ST.keys[ST.provider] || '').trim();

  /* ================= data editor ================= */
  const blankSpec = () => ({ prompt: '', count: 10, types: ['pg'], optionCount: 4, difficulty: 'campuran', language: 'id', explanation: true, extra: '', cardCount: 15 });
  function blankQuiz() {
    return {
      id: A.uid('k'), title: '', subject: '', level: 'SMP', description: '', emoji: '📘', theme: 'lavender',
      active: true, expiresAt: '', createdAt: new Date().toISOString(), updatedAt: null, publishedAt: null,
      spec: blankSpec(), scoring: { ...A.DEFAULT_SCORING }, reward: A.clone(A.DEFAULT_REWARD), questions: [], lesson: [], cards: []
    };
  }
  function hydrate(q) {
    const b = blankQuiz();
    return {
      ...b, ...q,
      spec: { ...blankSpec(), ...(q.spec || {}) },
      scoring: { ...A.DEFAULT_SCORING, ...(q.scoring || {}) },
      reward: A.normalizeReward(q.reward),
      questions: (q.questions || []).map(x => ({ ...A.clone(x), id: x.id || A.uid('s') })),
      lesson: (q.lesson || []).map(x => ({ title: '', summary: '', points: [], example: null, tip: '', tool: '', ...A.clone(x), id: x.id || A.uid('m') })),
      cards: (q.cards || []).map(x => ({ front: '', back: '', example: '', frontLang: '', backLang: '', ...A.clone(x), id: x.id || A.uid('f') }))
    };
  }
  const drafts = () => LS.get('ancha.drafts', {});
  const hasContent = q => q.questions.length > 0 || (q.lesson || []).length > 0 || (q.cards || []).length > 0 || (q.spec.prompt || '').trim() || (q.subject || '').trim() || (q.title || '').trim();
  let E = (() => { const id = LS.get('ancha.cur', null); const d = drafts(); return id && d[id] ? hydrate(d[id]) : blankQuiz(); })();
  let saveT;
  function persist() {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      if (!hasContent(E)) return;
      E.updatedAt = new Date().toISOString();
      const d = drafts(); d[E.id] = E; LS.set('ancha.drafts', d); LS.set('ancha.cur', E.id);
      const s = $('#saveState'); if (s) s.textContent = 'Tersimpan otomatis ✓';
    }, 350);
  }
  function setEditor(q) { E = hydrate(q); U.editQ = null; U.editL = null; LS.set('ancha.cur', E.id); }

  /* ================= state UI ================= */
  const U = { tab: 'create', editQ: null, editL: null, busyL: null, open: { score: false, reward: false, look: false, extra: false }, list: null, listSrc: '', listErr: '', listLoading: false, ctrl: null, busyQ: null };

  const getP = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const setP = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => (a[k] = a[k] ?? {}), o); t[last] = v; };

  /* ================= shell ================= */
  function shell() {
    root.innerHTML = `
    <header class="topbar wide-bar"><div class="topbar-inner">
      <a class="brand" href="./" target="_blank" rel="noopener">${A.logo(30)}<div><b>Ancha <span class="badge-cms">CMS</span></b><small>Pembuat latihan soal</small></div></a>
      <div class="spacer"></div>
      <a class="btn btn-soft btn-sm" href="./" target="_blank" rel="noopener">${icon('eye', 'sm')}<span>Lihat portal</span></a>
    </div>
    <div class="admin-tabs"><div class="tabs" role="tablist">
      <button data-tab="create">${icon('sparkle', 'sm')}Buat</button>
      <button data-tab="list">${icon('list', 'sm')}Kuis saya</button>
      <button data-tab="monitor">${icon('activity', 'sm')}Pantau</button>
      <button data-tab="settings">${icon('settings', 'sm')}Pengaturan</button>
    </div></div></header>
    <main class="wrap wide" id="view"></main>`;
  }
  function render() {
    $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === U.tab));
    const v = $('#view');
    v.innerHTML = U.tab === 'create' ? viewEditor() : U.tab === 'list' ? viewList() : U.tab === 'monitor' ? viewMonitor() : viewSettings();
  }
  function goTab(t) {
    U.tab = t; render(); window.scrollTo({ top: 0 });
    if (t === 'list') loadList();
    if (t === 'monitor') monStart();
  }

  /* ================= editor ================= */
  const TEMPLATES = [
    { label: 'Poin kisi-kisi', text: 'Kisi-kisi:\n1. Peserta dapat menjelaskan pengertian …\n2. Peserta dapat membedakan … dan …\n3. Peserta dapat menghitung …\n4. Peserta dapat menerapkan … dalam kehidupan sehari-hari' },
    { label: 'Dari materi', text: 'Buat soal hanya berdasarkan materi berikut:\n\n(tempel ringkasan materi di sini)' },
    { label: 'Soal cerita / HOTS', text: 'Topik: …\nGunakan soal cerita dengan konteks kehidupan sehari-hari di Indonesia. Utamakan soal penalaran (HOTS), bukan hafalan.' }
  ];
  const EMOJIS = ['📘', '🧮', '🔬', '🧪', '🌏', '🏛️', '🗣️', '📖', '🎨', '🎵', '⚽', '💡', '🧠', '💼', '📊', '🏍️'];

  function seg(path, opts, cur) {
    return `<div class="seg">${opts.map(([v, l]) => `<button type="button" class="${String(cur) === String(v) ? 'on' : ''}" data-set="${path}" data-v="${esc(v)}">${l}</button>`).join('')}</div>`;
  }
  function sw(path, title, sub, on) {
    return `<label class="switch"><span class="txt"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</span><input type="checkbox" data-k="${path}" data-type="bool" ${on ? 'checked' : ''}><span class="tg"></span></label>`;
  }
  function details(key, num, title, sub, body) {
    return `<details class="card sec" data-det="${key}" ${U.open[key] ? 'open' : ''}><summary><div class="sec-head"><span class="sec-num">${num}</span><div><h2>${title}</h2><p>${sub}</p></div><span class="chev">${icon('down')}</span></div></summary>${body}</details>`;
  }

  function viewEditor() {
    const sp = E.spec, sc = E.scoring, rw = E.reward;
    const pv = PROVIDERS[ST.provider];
    const hasKey = aiReady();
    const needOpts = sp.types.includes('pg') || sp.types.includes('pgk');
    const n = E.questions.length;
    return `
    <section class="card sec rise">
      <div class="sec-head"><span class="sec-num">1</span><div><h2>Topik & kisi-kisi</h2><p>Tulis poin kisi-kisi atau perintah bebas — soal dibuat otomatis.</p></div></div>
      <div class="stack">
        <div class="grid2">
          <label class="field"><span class="lbl">Mata pelajaran / topik</span><input class="input" data-k="subject" value="${esc(E.subject)}" placeholder="mis. IPA – Sistem Pencernaan"></label>
          <label class="field"><span class="lbl">Jenjang / peserta</span><select class="select" data-k="level">${LEVELS.map(l => `<option ${l === E.level ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        </div>
        <label class="field"><span class="lbl">Kisi-kisi / prompt</span>
          <textarea class="textarea" data-k="spec.prompt" rows="6" placeholder="Contoh:&#10;1. Organ pencernaan manusia dan fungsinya&#10;2. Enzim pencernaan&#10;3. Gangguan pada sistem pencernaan&#10;Fokus pada pemahaman, bukan hafalan.">${esc(sp.prompt)}</textarea>
        </label>
        <div class="prompt-tpl"><span class="tiny muted" style="align-self:center">Template:</span>${TEMPLATES.map((t, i) => `<button class="chip" style="padding:5px 11px;font-size:13px" data-act="tpl" data-i="${i}">${t.label}</button>`).join('')}</div>
        <label class="field"><span class="lbl">Judul latihan <span class="lbl-opt">(opsional — otomatis dari topik)</span></span><input class="input" data-k="title" value="${esc(E.title)}" placeholder="${esc(autoTitle() || 'mis. Latihan Harian Bab 3')}"></label>
      </div>
    </section>

    <section class="card sec rise" style="animation-delay:40ms">
      <div class="sec-head"><span class="sec-num">2</span><div><h2>Format soal</h2><p>Jumlah soal, jenis jawaban, dan tingkat kesulitan.</p></div></div>
      <div class="stack">
        <div class="grid2">
          <div class="field"><span class="lbl">Jumlah soal</span>
            <div class="stepper"><button type="button" data-act="step" data-d="-1" aria-label="Kurangi">−</button><input type="number" inputmode="numeric" min="1" max="50" data-k="spec.count" data-type="int" value="${esc(sp.count)}" aria-label="Jumlah soal"><button type="button" data-act="step" data-d="1" aria-label="Tambah">+</button></div>
            <p class="help">Maksimal 50 soal sekali buat.</p></div>
          <div class="field"><span class="lbl">Tingkat kesulitan</span>${seg('spec.difficulty', Object.entries(DIFFS), sp.difficulty)}</div>
        </div>
        <div class="field"><span class="lbl">Jenis jawaban <span class="lbl-opt">— pilih satu atau lebih (campuran)</span></span>
          <div class="type-chips">${Object.entries(TYPES).map(([k, t]) => `<button type="button" class="type-chip ${sp.types.includes(k) ? 'on' : ''}" data-act="type" data-v="${k}"><b>${t.label}</b><span>${{ pg: 'A/B/C/D, 1 jawaban', pgk: 'Lebih dari 1 jawaban', bs: 'Pernyataan B/S', isian: 'Jawaban singkat' }[k]}</span></button>`).join('')}</div></div>
        <div class="grid2">
          ${needOpts ? `<div class="field"><span class="lbl">Jumlah pilihan jawaban</span>${seg('spec.optionCount', [[3, '3 (A–C)'], [4, '4 (A–D)'], [5, '5 (A–E)']], sp.optionCount)}</div>` : ''}
          <div class="field"><span class="lbl">Bahasa soal</span>${seg('spec.language', [['id', 'Indonesia'], ['en', 'English']], sp.language)}</div>
        </div>
        <div>${sw('spec.explanation', 'Sertakan pembahasan', 'Penjelasan singkat muncul setelah menjawab', sp.explanation)}</div>
        <details data-det="extra" ${U.open.extra ? 'open' : ''}><summary class="link-btn" style="cursor:pointer;list-style:none">+ Instruksi tambahan untuk AI (opsional)</summary>
          <textarea class="textarea" style="margin-top:10px;min-height:80px" data-k="spec.extra" placeholder="mis. Gunakan nama tokoh Indonesia, hindari soal hitungan, sertakan satuan.">${esc(sp.extra)}</textarea></details>
        <div class="gen-bar">
          <button class="btn btn-primary btn-lg" data-act="generate" ${hasKey ? '' : 'disabled'}>${icon('sparkle')}<span id="genLabel">${n ? 'Buat soal lagi' : `Buat ${A.clamp(+sp.count || 10, 1, 50)} soal otomatis`}</span></button>
          <div class="small muted">${hasKey ? `Mesin: <b style="color:var(--ink)">${pv.name}</b> · ${pv.manual ? 'gratis' : esc(ST.models[ST.provider])} · <button class="link-btn small" data-act="tab" data-v="settings">ganti</button>` : ''}</div>
        </div>
        ${hasKey ? '' : `<div class="notice warn"><div>Masukkan API key AI dulu supaya soal bisa dibuat otomatis. <button class="link-btn" data-act="tab" data-v="settings">Buka Pengaturan →</button></div></div>`}
      </div>
    </section>

    <section class="card sec rise" id="qsec" style="animation-delay:80ms">
      <div class="sec-head"><span class="sec-num">3</span><div class="grow"><h2>Daftar soal ${n ? `<span class="pill brand" style="vertical-align:middle">${n}</span>` : ''}</h2><p>Periksa, edit, atau buat ulang soal satu per satu.</p></div></div>
      ${n ? `<div class="qlist">${E.questions.map(qItemHTML).join('')}</div>` : `<div class="empty" style="padding:18px">${mascot('think', 70)}<p class="muted small">Soal hasil AI akan muncul di sini. Kamu juga bisa menulis soal sendiri.</p></div>`}
      <div class="row gap flexwrap" style="margin-top:14px">
        <button class="btn btn-soft btn-sm" data-act="q-add">${icon('plus', 'sm')} Tambah soal manual</button>
        ${n ? `<button class="btn btn-ghost btn-sm" data-act="q-clear">${icon('trash', 'sm')} Kosongkan</button>` : ''}
      </div>
    </section>

    ${studyHTML()}

    ${details('score', '5', 'Skor & waktu', 'Opsional — atur poin, timer, bonus, dan nilai lulus', `
      <div class="stack">
        <div class="grid3">
          <label class="field"><span class="lbl">Poin per benar</span><input class="input" type="number" inputmode="numeric" min="0" data-k="scoring.pointsCorrect" data-type="num" value="${sc.pointsCorrect}"></label>
          <label class="field"><span class="lbl">Pengurangan per salah</span><input class="input" type="number" inputmode="numeric" min="0" data-k="scoring.pointsWrong" data-type="num" value="${sc.pointsWrong}"></label>
          <label class="field"><span class="lbl">Nilai lulus (KKM)</span><input class="input" type="number" inputmode="numeric" min="0" max="100" data-k="scoring.passingScore" data-type="num" value="${sc.passingScore}"></label>
        </div>
        <div class="field"><span class="lbl">Batas waktu</span>${seg('scoring.timerMode', [['none', 'Tanpa'], ['perQuestion', 'Per soal'], ['total', 'Total']], sc.timerMode)}</div>
        ${sc.timerMode === 'perQuestion' ? `<label class="field"><span class="lbl">Detik per soal</span><input class="input" type="number" min="5" data-k="scoring.timerPerQuestion" data-type="num" value="${sc.timerPerQuestion}"></label>` : ''}
        ${sc.timerMode === 'total' ? `<label class="field"><span class="lbl">Total menit</span><input class="input" type="number" min="1" data-k="scoring.timerTotal" data-type="num" value="${sc.timerTotal}"></label>` : ''}
        <div class="field"><span class="lbl">Kapan jawaban dicek?</span>${seg('scoring.feedback', [['instant', 'Langsung tiap soal'], ['end', 'Di akhir saja']], sc.feedback)}</div>
        <div>
          ${sc.timerMode === 'perQuestion' ? sw('scoring.speedBonus', '⚡ Bonus menjawab cepat', `Sampai +${sc.speedBonusMax} poin makin cepat menjawab`, sc.speedBonus) : ''}
          ${sc.speedBonus && sc.timerMode === 'perQuestion' ? `<label class="field" style="padding-bottom:10px"><span class="lbl">Bonus cepat maksimal</span><input class="input" type="number" min="1" data-k="scoring.speedBonusMax" data-type="num" value="${sc.speedBonusMax}"></label>` : ''}
          ${sw('scoring.streakBonus', '🔥 Bonus streak', 'Bonus tiap benar 3× berturut-turut atau lebih', sc.streakBonus)}
          ${sc.streakBonus ? `<label class="field" style="padding-bottom:10px"><span class="lbl">Poin bonus streak</span><input class="input" type="number" min="1" data-k="scoring.streakBonusPoints" data-type="num" value="${sc.streakBonusPoints}"></label>` : ''}
          ${sw('scoring.shuffleQuestions', 'Acak urutan soal', 'Tiap siswa dapat urutan berbeda', sc.shuffleQuestions)}
          ${sw('scoring.shuffleOptions', 'Acak urutan pilihan', 'Posisi A/B/C/D diacak', sc.shuffleOptions)}
          ${sw('scoring.showExplanation', 'Tampilkan pembahasan', 'Di umpan balik & halaman hasil', sc.showExplanation)}
        </div>
      </div>`)}

    ${details('reward', '6', 'Reward', 'Opsional — lencana, pesan, dan kode hadiah sesuai nilai', `
      <div class="stack">
        <div>${sw('reward.enabled', 'Aktifkan reward', 'Penghargaan muncul di halaman hasil', rw.enabled)}${rw.enabled ? sw('reward.confetti', 'Efek konfeti', 'Saat siswa lulus KKM', rw.confetti) : ''}</div>
        ${rw.enabled ? `<p class="help" style="margin:0">Siswa mendapat tingkat tertinggi yang nilainya terpenuhi. Kode hadiah (opsional) bisa ditukar ke guru/panitia.</p>
        <div class="stack">${rw.tiers.map((t, i) => `
          <div class="tier-edit">
            <label><span class="tiny muted">Nilai ≥</span><input class="input" type="number" min="0" max="100" data-tier="${i}" data-tf="min" value="${t.min}"></label>
            <label><span class="tiny muted">Ikon</span><input class="input" maxlength="4" data-tier="${i}" data-tf="emoji" value="${esc(t.emoji)}" style="text-align:center"></label>
            <label><span class="tiny muted">Judul</span><input class="input" data-tier="${i}" data-tf="title" value="${esc(t.title)}"></label>
            <div class="full">
              <input class="input msg" data-tier="${i}" data-tf="message" value="${esc(t.message)}" placeholder="Pesan untuk siswa">
              <input class="input" data-tier="${i}" data-tf="code" value="${esc(t.code)}" placeholder="Kode hadiah (opsional)">
              <button class="btn btn-ghost btn-icon sm" data-act="tier-del" data-i="${i}" aria-label="Hapus tingkat">${icon('trash', 'sm')}</button>
            </div>
          </div>`).join('')}</div>
        <button class="btn btn-soft btn-sm" data-act="tier-add">${icon('plus', 'sm')} Tambah tingkat</button>` : ''}
      </div>`)}

    ${details('look', '7', 'Deskripsi & masa aktif', 'Keterangan singkat dan tanggal berakhir', `
      <div class="stack">
        <label class="field"><span class="lbl">Deskripsi singkat <span class="lbl-opt">(opsional)</span></span><textarea class="textarea" style="min-height:70px" data-k="description" placeholder="mis. Latihan persiapan ulangan harian Bab 3.">${esc(E.description)}</textarea></label>
        <div class="grid2">
          <label class="field"><span class="lbl">Aktif sampai <span class="lbl-opt">(kosong = tanpa batas)</span></span><input class="input" type="date" data-k="expiresAt" value="${esc(E.expiresAt)}"></label>
          <div>${sw('active', 'Latihan aktif', 'Matikan untuk menyembunyikan dari siswa', E.active)}</div>
        </div>
      </div>`)}

    <div class="action-bar"><div class="inner">
      <div class="info grow"><b>${[n + ' soal', E.lesson.length ? E.lesson.length + ' materi' : '', E.cards.length ? E.cards.length + ' kartu' : ''].filter(Boolean).join(', ')}${E.publishedAt ? ' · terbit' : ''}</b><span id="saveState">${hasContent(E) ? 'Tersimpan otomatis di perangkat ini' : 'Draf baru'}</span></div>
      <button class="btn btn-soft" data-act="new" title="Latihan baru">${icon('plus', 'sm')}<span class="hide-sm">Baru</span></button>
      <button class="btn btn-primary" data-act="publish" ${n || E.lesson.length || E.cards.length ? '' : 'disabled'}>${icon('globe', 'sm')} Terbitkan</button>
    </div></div>`;
  }

  /* ---------- materi & flashcard ---------- */
  const TOOL_OPTS = [['', 'Tanpa peraga'], ...Object.entries(A.TOOLS).map(([k, t]) => [k, t.emoji + ' ' + t.name])];
  function studyHTML() {
    const hasKey = aiReady();
    const L = E.lesson, C = E.cards;
    return `<section class="card sec rise" id="lsec" style="animation-delay:100ms">
      <div class="sec-head"><span class="sec-num">4</span><div class="grow"><h2>Materi & flashcard</h2><p>Opsional. Dibuat dari kisi-kisi yang sama, tampil sebelum latihan soal.</p></div></div>

      <div class="cms-sub"><h3>Ringkasan materi ${L.length ? `<span class="pill brand">${L.length} bagian</span>` : ''}</h3></div>
      <p class="help" style="margin:-4px 0 10px">Satu bagian untuk tiap poin kisi-kisi: konsep inti, contoh soal dengan langkah, jebakan, dan peraga interaktif bila cocok.</p>
      ${L.length ? `<div class="qlist">${L.map(lItemHTML).join('')}</div>` : ''}
      <div class="row gap flexwrap" style="margin-top:12px">
        <button class="btn btn-primary btn-sm" data-act="gen-lesson" ${hasKey ? '' : 'disabled'}>${icon('sparkle', 'sm')} ${L.length ? 'Buat ulang ringkasan' : 'Buat ringkasan otomatis'}</button>
        <button class="btn btn-soft btn-sm" data-act="l-add">${icon('plus', 'sm')} Tambah bagian</button>
      </div>

      <div class="cms-sub" style="margin-top:26px"><h3>Flashcard ${C.length ? `<span class="pill brand">${C.length} kartu</span>` : ''}</h3></div>
      <p class="help" style="margin:-4px 0 10px">Istilah, rumus, kosakata, dan fakta yang perlu dihafal. Siswa membalik kartu, lalu menandai sudah atau belum hafal.</p>
      ${C.length ? `<div class="stack" id="fclist">${C.map(fcRowHTML).join('')}</div>` : ''}
      <div class="row gap flexwrap" style="margin-top:12px;align-items:center">
        <div class="stepper" style="width:150px"><button type="button" data-act="fc-step" data-d="-5" aria-label="Kurangi">−</button><input type="number" min="5" max="40" data-k="spec.cardCount" data-type="int" value="${esc(E.spec.cardCount || 15)}" aria-label="Jumlah flashcard"><button type="button" data-act="fc-step" data-d="5" aria-label="Tambah">+</button></div>
        <button class="btn btn-primary btn-sm" data-act="gen-cards" ${hasKey ? '' : 'disabled'}>${icon('sparkle', 'sm')} ${C.length ? 'Tambah kartu otomatis' : 'Buat flashcard otomatis'}</button>
        <button class="btn btn-soft btn-sm" data-act="fc-add">${icon('plus', 'sm')} Tambah kartu</button>
        ${C.length ? `<button class="btn btn-ghost btn-sm" data-act="fc-clear">${icon('trash', 'sm')} Kosongkan</button>` : ''}
      </div>
      ${hasKey ? '' : `<div class="notice warn" style="margin-top:12px"><div>Masukkan API key AI di <button class="link-btn" data-act="tab" data-v="settings">Pengaturan</button> untuk membuat materi & flashcard otomatis.</div></div>`}
    </section>`;
  }
  function lItemHTML(m, i) {
    const ed = U.editL === m.id, busy = U.busyL === m.id;
    const ex = m.example || {};
    return `<div class="li ${ed ? 'editing' : ''}" data-lid="${m.id}">
      <div class="li-head"><span class="qi-n">${i + 1}</span><b>${m.title ? esc(m.title) : '<span class="muted">(judul kosong)</span>'}</b>
        <div class="qi-actions">${busy ? '<span class="btn btn-icon sm"><span class="spinner"></span></span>' : `
          <button class="btn btn-ghost btn-icon sm" data-act="l-edit" aria-label="Edit">${icon(ed ? 'close' : 'edit', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" data-act="l-regen" aria-label="Buat ulang bagian ini" title="Buat ulang">${icon('refresh', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" data-act="l-up" aria-label="Naikkan" ${i === 0 ? 'disabled' : ''}>${icon('up', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" data-act="l-del" aria-label="Hapus">${icon('trash', 'sm')}</button>`}</div></div>
      ${ed ? `<div class="qi-edit">
        <label class="field"><span class="lbl">Judul bagian</span><input class="input" data-lf="title" value="${esc(m.title)}"></label>
        <label class="field"><span class="lbl">Ringkasan singkat</span><textarea class="textarea" style="min-height:64px" data-lf="summary">${esc(m.summary)}</textarea></label>
        <label class="field"><span class="lbl">Poin penting <span class="lbl-opt">— satu poin per baris</span></span><textarea class="textarea" style="min-height:110px" data-lf="points">${esc((m.points || []).join('\n'))}</textarea></label>
        <label class="field"><span class="lbl">Contoh soal <span class="lbl-opt">(opsional)</span></span><textarea class="textarea" style="min-height:64px" data-lf="ex.question">${esc(ex.question || '')}</textarea></label>
        <label class="field"><span class="lbl">Langkah penyelesaian <span class="lbl-opt">— satu langkah per baris</span></span><textarea class="textarea" style="min-height:90px" data-lf="ex.steps">${esc((ex.steps || []).join('\n'))}</textarea></label>
        <label class="field"><span class="lbl">Jawaban contoh</span><input class="input" data-lf="ex.answer" value="${esc(ex.answer || '')}"></label>
        <label class="field"><span class="lbl">Awas jebakan <span class="lbl-opt">(opsional)</span></span><textarea class="textarea" style="min-height:56px" data-lf="tip">${esc(m.tip)}</textarea></label>
        <label class="field"><span class="lbl">Peraga interaktif</span><select class="select" data-lf="tool">${TOOL_OPTS.map(([k, l]) => `<option value="${k}" ${m.tool === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <div class="row"><button type="button" class="btn btn-dark btn-sm" data-act="l-edit">Selesai</button></div>
      </div>` : `<div class="li-body">
        ${m.summary ? `<div>${esc(m.summary)}</div>` : ''}
        ${(m.points || []).length ? `<ul>${m.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
        ${ex.question ? `<div>Contoh: <i>${esc(ex.question)}</i>${ex.answer ? ` → <b>${esc(ex.answer)}</b>` : ''}</div>` : ''}
        ${m.tip ? `<div>Perhatikan: ${esc(m.tip)}</div>` : ''}
        ${m.tool && A.TOOLS[m.tool] ? `<div><span class="pill">${A.TOOLS[m.tool].emoji} Peraga: ${esc(A.TOOLS[m.tool].name)}</span></div>` : ''}
      </div>`}
    </div>`;
  }
  function fcRowHTML(c) {
    return `<div class="fc-row" data-fid="${c.id}">
      <input class="input" data-ff="front" value="${esc(c.front)}" placeholder="Depan: istilah / pertanyaan" aria-label="Sisi depan">
      <input class="input" data-ff="back" value="${esc(c.back)}" placeholder="Belakang: jawaban / arti" aria-label="Sisi belakang">
      <button class="btn btn-ghost btn-icon sm" data-act="fc-del" aria-label="Hapus kartu">${icon('trash', 'sm')}</button>
    </div>`;
  }
  function refreshStudy() {
    const sec = $('#lsec'); if (!sec) return render();
    const tmp = document.createElement('div'); tmp.innerHTML = studyHTML();
    sec.replaceWith(tmp.firstElementChild);
    const bar = $('.action-bar'); if (bar) { const t2 = document.createElement('div'); t2.innerHTML = viewEditor(); const nb = t2.querySelector('.action-bar'); if (nb) bar.replaceWith(nb); }
  }
  const lById = id => E.lesson.find(m => m.id === id);
  const fById = id => E.cards.find(c => c.id === id);
  function cleanLesson() { return A.normalizeLesson(E.lesson.map(m => ({ ...m, example: m.example && (m.example.question || '').trim() ? m.example : null }))); }
  const cleanCards = () => A.normalizeCards(E.cards);

  function autoTitle() {
    if (E.subject.trim()) return E.subject.trim();
    const first = (E.spec.prompt || '').split('\n').map(s => s.replace(/^[\s\d.\-•*]+/, '').trim()).find(Boolean);
    return first ? first.slice(0, 48) : '';
  }

  /* ---------- item soal ---------- */
  function qValid(q) { return !!cleanQ(q); }
  function cleanQ(q) {
    const c = A.clone(q);
    if (c.type === 'pg' || c.type === 'pgk') {
      const map = []; const opts = [];
      (c.options || []).forEach((o, i) => { if (String(o).trim()) { map[i] = opts.length; opts.push(String(o).trim()); } });
      c.options = opts;
      if (c.type === 'pg') c.answer = map[c.answer] ?? -1;
      else c.answer = (c.answer || []).map(a => map[a]).filter(a => a != null);
    }
    return A.normalizeQuestion(c);
  }
  function qItemHTML(q, i) {
    const ed = U.editQ === q.id, busy = U.busyQ === q.id;
    const dc = { mudah: 'mint', sedang: 'sky', sulit: 'rose' }[q.difficulty] || '';
    return `<div class="qi ${ed ? 'editing' : ''}" data-qid="${q.id}">
      <div class="qi-head"><span class="qi-n">${i + 1}</span>
        <div class="qi-q">${q.question ? nl2br(q.question) : '<span class="muted">(pertanyaan kosong)</span>'}</div>
        </div>
      <div class="qi-meta"><span class="pill brand">${TYPES[q.type].short}</span><span class="pill ${dc}">${esc(q.difficulty)}</span>${qValid(q) ? '' : '<span class="pill rose">⚠ belum lengkap</span>'}<span class="spacer"></span>
<div class="qi-actions">
          ${busy ? '<span class="btn btn-icon sm" style="color:var(--brand)"><span class="spinner"></span></span>' : `
          <button class="btn btn-ghost btn-icon sm" data-act="q-edit" title="${ed ? 'Tutup' : 'Edit'}" aria-label="Edit soal">${icon(ed ? 'close' : 'edit', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" data-act="q-regen" title="Buat ulang soal ini" aria-label="Buat ulang">${icon('refresh', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" data-act="q-up" title="Naikkan" aria-label="Naikkan" ${i === 0 ? 'disabled' : ''}>${icon('up', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" data-act="q-del" title="Hapus" aria-label="Hapus soal">${icon('trash', 'sm')}</button>`}
        </div></div>
      ${ed ? editFormHTML(q) : previewHTML(q)}
    </div>`;
  }
  function previewHTML(q) {
    let body = '';
    if (q.type === 'pg' || q.type === 'pgk') {
      const right = i => q.type === 'pg' ? q.answer === i : (q.answer || []).includes(i);
      body = `<div class="qi-opts">${(q.options || []).map((o, i) => `<div class="${right(i) ? 'ok' : ''}">${LETTERS[i]}. ${esc(o)}${right(i) ? ' ✓' : ''}</div>`).join('')}</div>`;
    } else if (q.type === 'bs') body = `<div class="qi-opts"><div class="ok">Kunci: ${q.answer ? 'Benar' : 'Salah'}</div></div>`;
    else body = `<div class="qi-opts"><div class="ok">Kunci: ${esc((q.answer || []).join(' / '))}</div></div>`;
    return body + (q.explanation ? `<div class="qi-exp">💡 ${esc(q.explanation)}</div>` : '');
  }
  function editFormHTML(q) {
    let ans = '';
    if (q.type === 'pg' || q.type === 'pgk') {
      const right = i => q.type === 'pg' ? q.answer === i : (q.answer || []).includes(i);
      ans = `<div class="field"><span class="lbl">Pilihan jawaban <span class="lbl-opt">— ketuk huruf untuk menandai kunci${q.type === 'pgk' ? ' (boleh lebih dari satu)' : ''}</span></span>
        <div style="display:grid;gap:8px">${(q.options || []).map((o, i) => `<div class="opt-edit"><button type="button" class="mark ${right(i) ? 'on' : ''}" data-act="opt-mark" data-i="${i}" aria-label="Tandai ${LETTERS[i]} sebagai kunci">${LETTERS[i]}</button><input class="input" data-opt="${i}" value="${esc(o)}" placeholder="Pilihan ${LETTERS[i]}"><button type="button" class="btn btn-ghost btn-icon sm" data-act="opt-del" data-i="${i}" aria-label="Hapus pilihan" ${(q.options || []).length <= 2 ? 'disabled' : ''}>${icon('trash', 'sm')}</button></div>`).join('')}</div>
        ${(q.options || []).length < 6 ? `<button type="button" class="btn btn-soft btn-sm" style="margin-top:8px" data-act="opt-add">${icon('plus', 'sm')} Tambah pilihan</button>` : ''}</div>`;
    } else if (q.type === 'bs') {
      ans = `<div class="field"><span class="lbl">Kunci jawaban</span><div class="seg"><button type="button" class="${q.answer === true ? 'on' : ''}" data-act="bs-set" data-v="1">👍 Benar</button><button type="button" class="${q.answer === false ? 'on' : ''}" data-act="bs-set" data-v="0">👎 Salah</button></div></div>`;
    } else {
      ans = `<label class="field"><span class="lbl">Jawaban yang diterima</span><input class="input" data-qf="answerText" value="${esc((q.answer || []).join('; '))}" placeholder="mis. fotosintesis; foto sintesis"><p class="help">Pisahkan variasi jawaban dengan titik koma (;). Huruf besar/kecil & salah ketik kecil tetap diterima.</p></label>`;
    }
    return `<div class="qi-edit">
      <div class="grid2">
        <label class="field"><span class="lbl">Jenis</span><select class="select" data-qf="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${q.type === k ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>
        <label class="field"><span class="lbl">Kesulitan</span><select class="select" data-qf="difficulty">${['mudah', 'sedang', 'sulit'].map(d => `<option ${q.difficulty === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span class="lbl">Pertanyaan</span><textarea class="textarea" style="min-height:90px" data-qf="question">${esc(q.question)}</textarea></label>
      ${ans}
      <label class="field"><span class="lbl">Pembahasan <span class="lbl-opt">(opsional)</span></span><textarea class="textarea" style="min-height:64px" data-qf="explanation">${esc(q.explanation)}</textarea></label>
      <div class="row"><button type="button" class="btn btn-dark btn-sm" data-act="q-edit">Selesai</button></div>
    </div>`;
  }
  function convertType(q, t) {
    if (q.type === t) return;
    const old = A.clone(q);
    const choice = old.type === 'pg' || old.type === 'pgk';
    const baseOpts = choice ? old.options : old.type === 'bs' ? ['Benar', 'Salah'] : [(old.answer || [])[0] || '', '', '', ''];
    if (t === 'pg') { q.options = baseOpts; q.answer = old.type === 'pgk' ? (old.answer[0] ?? 0) : old.type === 'bs' ? (old.answer ? 0 : 1) : old.type === 'pg' ? old.answer : 0; }
    if (t === 'pgk') { q.options = baseOpts; q.answer = old.type === 'pg' ? [old.answer] : old.type === 'bs' ? [old.answer ? 0 : 1] : old.type === 'pgk' ? old.answer : [0]; }
    if (t === 'bs') { delete q.options; q.answer = true; }
    if (t === 'isian') {
      q.answer = old.type === 'pg' ? [old.options[old.answer]] : old.type === 'pgk' ? old.answer.map(i => old.options[i]) : old.type === 'bs' ? [old.answer ? 'Benar' : 'Salah'] : old.answer;
      q.answer = (q.answer || []).filter(Boolean); delete q.options;
    }
    q.type = t;
  }
  const qById = id => E.questions.find(q => q.id === id);

  function refreshQList() {
    const sec = $('#qsec'); if (!sec) return render();
    const tmp = document.createElement('div'); tmp.innerHTML = viewEditor();
    sec.replaceWith(tmp.querySelector('#qsec'));
    const bar = $('.action-bar'); const nb = tmp.querySelector('.action-bar'); if (bar && nb) bar.replaceWith(nb);
    const gl = $('#genLabel'); const ngl = tmp.querySelector('#genLabel'); if (gl && ngl) gl.textContent = ngl.textContent;
  }

  /* ================= AI ================= */
  function planTypes(types, n) { const out = []; for (let i = 0; i < n; i++) out.push(types[i % types.length]); return out; }
  const countTypes = list => list.reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {});

  function buildPrompt(sp, counts, avoid, extraNote = '') {
    const k = +sp.optionCount || 4;
    const lang = sp.language === 'en' ? 'English (tulis soal, opsi, dan pembahasan dalam bahasa Inggris)' : 'Bahasa Indonesia yang baku dan mudah dipahami';
    const diff = { mudah: 'mudah', sedang: 'sedang', sulit: 'sulit (penalaran/analisis, HOTS)', campuran: 'campuran — sekitar 30% mudah, 50% sedang, 20% sulit' }[sp.difficulty] || 'sedang';
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const lines = [], ex = [];
    const opts = Array.from({ length: k }, (_, i) => `"…${LETTERS[i]}"`).join(',');
    if (counts.pg) { lines.push(`- ${counts.pg} soal pilihan ganda (type "pg"): tepat ${k} opsi, tepat 1 jawaban benar`); ex.push(`{"type":"pg","question":"…","options":[${opts}],"answer":1,"explanation":"…","difficulty":"sedang"}`); }
    if (counts.pgk) { lines.push(`- ${counts.pgk} soal pilihan ganda kompleks (type "pgk"): tepat ${k} opsi, 2 atau lebih jawaban benar tetapi tidak semuanya benar`); ex.push(`{"type":"pgk","question":"… (pilih semua yang benar)","options":[${opts}],"answer":[0,2],"explanation":"…","difficulty":"sulit"}`); }
    if (counts.bs) { lines.push(`- ${counts.bs} soal benar/salah (type "bs"): berupa satu pernyataan yang jelas benar atau jelas salah`); ex.push(`{"type":"bs","question":"(pernyataan)","answer":false,"explanation":"…","difficulty":"mudah"}`); }
    if (counts.isian) { lines.push(`- ${counts.isian} soal isian singkat (type "isian"): jawabannya pasti dan singkat (1–3 kata atau angka)`); ex.push(`{"type":"isian","question":"…","answer":["jawaban utama","variasi penulisan lain"],"explanation":"…","difficulty":"sedang"}`); }

    const system = 'Kamu adalah penyusun soal latihan profesional dan teliti. Soal buatanmu akurat secara fakta, sesuai jenjang peserta, jelas, tidak ambigu, dan setiap soal hanya punya kunci yang bisa dipertanggungjawabkan. Jawab HANYA dengan satu objek JSON valid, tanpa markdown dan tanpa teks lain.';
    const user = `Buat tepat ${total} soal latihan.

TOPIK / MATA PELAJARAN: ${E.subject.trim() || '(ikuti kisi-kisi)'}
JENJANG / PESERTA: ${E.level || 'umum'}
BAHASA: ${lang}
TINGKAT KESULITAN: ${diff}

KISI-KISI / INSTRUKSI DARI PEMBUAT:
"""
${(sp.prompt || '').trim() || '(tidak ada — gunakan topik di atas)'}
"""
${(sp.extra || '').trim() ? `\nINSTRUKSI TAMBAHAN:\n${sp.extra.trim()}\n` : ''}${extraNote ? `\n${extraNote}\n` : ''}
KOMPOSISI (wajib persis):
${lines.join('\n')}
${avoid.length ? `\nSOAL BERIKUT SUDAH ADA — jangan diulang atau diparafrasekan:\n${avoid.slice(-40).map(s => '- ' + String(s).replace(/\s+/g, ' ').slice(0, 140)).join('\n')}\n` : ''}
ATURAN:
1. Ikuti kisi-kisi dan sebarkan soal ke semua poinnya.
2. Tulis opsi tanpa huruf/nomor di depannya (jangan "A." atau "1)").
3. "answer" untuk pg = indeks opsi benar dimulai dari 0. Acak posisi jawaban benar antarsoal.
4. "answer" untuk pgk = array indeks opsi yang benar.
5. "answer" untuk bs = true (Benar) atau false (Salah); seimbangkan jumlah benar dan salah.
6. "answer" untuk isian = array: jawaban utama lalu variasi penulisan lain yang juga benar (sinonim, singkatan, angka/huruf).
7. Hindari opsi "semua benar", "semua salah", "A dan B benar", serta kalimat negatif ganda. Pengecoh harus masuk akal.
8. ${sp.explanation ? '"explanation" = pembahasan singkat 1–2 kalimat mengapa kunci itu benar.' : '"explanation" = string kosong "".'}
9. "difficulty" bernilai "mudah", "sedang", atau "sulit".

FORMAT OUTPUT:
{"questions":[
${ex.join(',\n')}
]}`;
    return { system, user };
  }

  function friendlyErr(status, msg) {
    const raw = msg ? ` (${String(msg).slice(0, 160)})` : '';
    if (status === 401 || status === 403) return 'API key ditolak. Periksa kembali key di Pengaturan.' + raw;
    if (status === 404) return `Model "${ST.models[ST.provider]}" tidak ditemukan. Ganti nama model di Pengaturan.` + raw;
    if (status === 429 && ST.provider === 'openrouter') return 'Kuota gratis OpenRouter hari ini habis. Coba lagi besok (reset 07.00 WIB) atau pakai mode Salin-tempel.' + raw;
    if (status === 429 && ST.provider === 'gemini') return 'Kuota gratis Gemini tercapai. Tunggu 1 menit, atau coba lagi setelah 15.00 WIB saat kuota harian direset. Bisa juga pakai mode Salin-tempel.' + raw;
    if (status === 402) return 'Saldo akun AI habis. Pilih OpenRouter (model gratis) atau Salin-tempel di Pengaturan.' + raw;
    if (status === 429) return 'Batas pemakaian/kuota AI tercapai. Tunggu sebentar atau cek saldo akun AI.' + raw;
    if (status >= 500) return 'Server AI sedang sibuk. Coba lagi sebentar lagi.' + raw;
    return 'Permintaan ke AI gagal' + raw;
  }

  async function callAI(system, user, signal) {
    const p = ST.provider;
    if (p === 'manual') return manualAI(system, user, signal);
    const key = (ST.keys[p] || '').trim(), model = (ST.models[p] || PROVIDERS[p].model).trim();
    if (!key) throw new Error('API key belum diisi di Pengaturan.');
    let res;
    try {
      if (p === 'claude') {
        res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
          body: JSON.stringify({ model, max_tokens: 8000, system, messages: [{ role: 'user', content: user }] })
        });
      } else if (p === 'gemini') {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST', signal, headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.9, maxOutputTokens: 16384 } })
        });
      } else if (p === 'openrouter') {
        res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key, 'HTTP-Referer': location.origin, 'X-Title': 'Ancha' },
          body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
        });
      } else {
        res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
          body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], response_format: { type: 'json_object' } })
        });
      }
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new Error('Tidak bisa terhubung ke layanan AI. Cek koneksi internet dan API key.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(friendlyErr(res.status, (data.error && (data.error.message || data.error.type)) || data.message));
    let text = '';
    if (p === 'claude') text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    else if (p === 'gemini') text = (((data.candidates || [])[0] || {}).content || {}).parts?.map(x => x.text || '').join('') || '';
    else text = (((data.choices || [])[0] || {}).message || {}).content || '';
    if (!text) throw new Error('AI tidak mengirim jawaban. Coba lagi.');
    return text;
  }

  /* mode salin-tempel: pakai chat AI gratis (Gemini/ChatGPT/Claude) tanpa API key */
  function manualAI(system, user, signal) {
    const prompt = `${system}\n\n${user}`;
    return new Promise((resolve, reject) => {
      let done = false;
      const abort = () => { if (done) return; done = true; const e = new Error('Dibatalkan'); e.name = 'AbortError'; reject(e); };
      if (signal && signal.aborted) return abort();
      const s = A.openSheet(`<h3 style="margin-bottom:4px">Mode salin-tempel (gratis)</h3>
        <p class="muted small" style="margin-bottom:14px">Pakai chat AI gratis seperti biasa. Tidak perlu API key.</p>
        <div class="stack">
          <div><b class="small">1. Salin perintah</b>
            <textarea class="textarea" readonly style="min-height:80px;font-size:13px;margin-top:6px">${esc(prompt)}</textarea>
            <button class="btn btn-dark btn-sm" style="margin-top:8px" data-m="copy">${icon('copy', 'sm')} Salin perintah</button></div>
          <div><b class="small">2. Tempel di salah satu chat AI, lalu kirim</b>
            <div class="row gap flexwrap" style="margin-top:8px">
              <a class="btn btn-soft btn-sm" href="https://gemini.google.com/app" target="_blank" rel="noopener">Gemini ↗</a>
              <a class="btn btn-soft btn-sm" href="https://chatgpt.com/" target="_blank" rel="noopener">ChatGPT ↗</a>
              <a class="btn btn-soft btn-sm" href="https://claude.ai/new" target="_blank" rel="noopener">Claude ↗</a></div></div>
          <div><b class="small">3. Salin seluruh jawaban AI, tempel di sini</b>
            <textarea class="textarea" id="mReply" style="min-height:120px;font-size:13px;margin-top:6px" placeholder="Jawaban AI biasanya diawali tanda {"></textarea></div>
          <div class="row gap"><button class="btn btn-soft grow" data-m="cancel">Batal</button><button class="btn btn-primary grow" data-m="ok">Pakai jawaban ini</button></div>
        </div>`, { onClose: abort });
      s.parentElement.style.zIndex = 160;
      s.addEventListener('click', async e => {
        const b = e.target.closest('[data-m]'); if (!b) return;
        const m = b.dataset.m;
        if (m === 'copy') { await A.copyText(prompt); toast('Perintah tersalin. Tempel di chat AI.', 'ok'); }
        if (m === 'cancel') { A.closeSheet(); abort(); }
        if (m === 'ok') {
          const t = $('#mReply', s).value.trim();
          if (!t) { toast('Tempel jawaban AI dulu', 'error'); return; }
          try { parseJSON(t); } catch (er) { toast('Jawaban belum terbaca. Pastikan seluruh jawaban AI ikut tersalin.', 'error'); return; }
          done = true; A.closeSheet(); resolve(t);
        }
      });
      if (signal) signal.addEventListener('abort', () => { A.closeSheet(); abort(); }, { once: true });
    });
  }

  function parseJSON(t) {
    t = String(t).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(t); } catch (e) { }
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { } }
    const c = t.indexOf('['), d = t.lastIndexOf(']');
    if (c >= 0 && d > c) { try { return JSON.parse(t.slice(c, d + 1)); } catch (e) { } }
    throw new Error('Format jawaban AI tidak terbaca. Coba lagi atau kurangi jumlah soal.');
  }

  async function generateBatch(sp, counts, avoid, signal, extraNote) {
    const { system, user } = buildPrompt(sp, counts, avoid, extraNote);
    const data = parseJSON(await callAI(system, user, signal));
    const arr = Array.isArray(data) ? data : (data.questions || data.soal || []);
    const allowed = new Set(Object.keys(counts));
    return arr.map(A.normalizeQuestion).filter(q => q && allowed.has(q.type)).map(q => ({ ...q, id: A.uid('s') }));
  }

  /* ---------- loader ---------- */
  const TIPS = ['Menyusun pengecoh yang masuk akal…', 'Mengecek kunci jawaban…', 'Menulis pembahasan singkat…', 'Menyebar soal ke semua poin kisi-kisi…', 'Mengatur tingkat kesulitan…'];
  let tipT;
  let loaderUnit = 'soal', loaderTitle = 'Ancha sedang menyusun soal…';
  function showLoader(done, total) {
    let el = $('#loader');
    if (!el) {
      el = document.createElement('div'); el.id = 'loader'; el.className = 'loader';
      el.innerHTML = `<div class="loader-box">${mascot('think', 96)}<h3>${loaderTitle}</h3><div class="progress"><i id="ldbar" style="width:4%"></i></div><b id="ldtxt" style="font-family:var(--display);font-weight:600"></b><p class="loader-tip" id="ldtip">${TIPS[0]}</p><button class="btn btn-soft btn-sm" data-act="cancel-gen">Batalkan</button></div>`;
      document.body.appendChild(el); document.body.classList.add('no-scroll');
      let i = 0; tipT = setInterval(() => { const t = $('#ldtip'); if (t) t.textContent = TIPS[++i % TIPS.length]; }, 2600);
      el.addEventListener('click', e => { if (e.target.closest('[data-act="cancel-gen"]') && U.ctrl) U.ctrl.abort(); });
    }
    $('#ldbar').style.width = Math.max(4, done / total * 100) + '%';
    $('#ldtxt').textContent = total > 1 ? `${done} / ${total} ${loaderUnit}` : '';
  }
  function hideLoader() { loaderUnit = 'soal'; loaderTitle = 'Ancha sedang menyusun soal…'; clearInterval(tipT); const el = $('#loader'); if (el) el.remove(); document.body.classList.remove('no-scroll'); }

  async function generateAll(mode) {
    const sp = E.spec;
    if (!sp.prompt.trim() && !E.subject.trim()) { toast('Isi topik atau kisi-kisi dulu, ya', 'error'); $('[data-k="spec.prompt"]')?.focus(); return; }
    if (!sp.types.length) { toast('Pilih minimal satu jenis jawaban', 'error'); return; }
    if (!aiReady()) { toast('Masukkan API key dulu di Pengaturan', 'error'); return goTab('settings'); }
    const n = A.clamp(parseInt(sp.count, 10) || 10, 1, 50); sp.count = n;
    const plan = planTypes(sp.types, n);
    const existing = mode === 'append' ? E.questions.map(q => q.question) : [];
    const out = [];
    U.ctrl = new AbortController();
    showLoader(0, n);
    let err = null;
    try {
      const bs = ST.provider === 'manual' ? 50 : BATCH;
      for (let i = 0; i < n; i += bs) {
        const slice = plan.slice(i, i + bs);
        const got = await generateBatch(sp, countTypes(slice), [...existing, ...out.map(q => q.question)], U.ctrl.signal);
        out.push(...got.slice(0, slice.length));
        showLoader(out.length, n);
      }
      if (out.length < n) {
        const missing = plan.slice(out.length);
        const got = await generateBatch(sp, countTypes(missing), [...existing, ...out.map(q => q.question)], U.ctrl.signal);
        out.push(...got.slice(0, missing.length));
      }
    } catch (e) { err = e; }
    hideLoader(); U.ctrl = null;
    if (err && err.name === 'AbortError') { toast(out.length ? `Dibatalkan — ${out.length} soal tetap disimpan` : 'Dibatalkan'); }
    else if (err) { errorSheet(err.message, out.length); }
    if (!out.length) return;
    E.questions = mode === 'append' ? [...E.questions, ...out] : out;
    if (!E.title.trim()) E.title = autoTitle();
    persist(); render();
    setTimeout(() => $('#qsec')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    if (!err) toast(`${out.length} soal siap. Silakan diperiksa.`, 'ok');
  }
  function errorSheet(msg, partial, unit = 'soal') {
    A.openSheet(`<div class="sheet-center">${mascot('sad', 72)}<h3>Gagal membuat ${unit}</h3><p class="muted small">${esc(msg)}</p>
      ${partial ? `<p class="small"><b>${partial} ${unit}</b> yang sudah jadi tetap disimpan.</p>` : ''}
      <div class="row gap"><button class="btn btn-soft grow" data-close>Tutup</button><button class="btn btn-primary grow" data-close id="toSet">Cek pengaturan</button></div></div>`)
      .querySelector('#toSet').addEventListener('click', () => goTab('settings'));
  }

  /* ---------- AI: ringkasan materi & flashcard ---------- */
  function studyContext() {
    const sp = E.spec;
    return `TOPIK / MATA PELAJARAN: ${E.subject.trim() || '(ikuti kisi-kisi)'}
JENJANG / PESERTA: ${E.level || 'umum'}

KISI-KISI / INSTRUKSI DARI PEMBUAT:
"""
${(sp.prompt || '').trim() || '(tidak ada, gunakan topik di atas)'}
"""
${(sp.extra || '').trim() ? `\nINSTRUKSI TAMBAHAN:\n${sp.extra.trim()}\n` : ''}`;
  }
  const STUDY_SYSTEM = 'Kamu adalah guru berpengalaman yang menyiapkan bahan belajar persiapan ujian. Isi buatanmu akurat secara fakta dan hitungan, sesuai jenjang siswa, singkat, jelas, dan ramah anak. Jawab HANYA dengan satu objek JSON valid, tanpa markdown dan tanpa teks lain.';
  function lessonPrompt(only) {
    const en = E.spec.language === 'en';
    return `${only ? 'Buat ulang SATU bagian ringkasan materi berjudul/bertopik: "' + only + '". Isinya harus lebih jelas dan contoh soalnya berbeda dari sebelumnya.' : 'Buat ringkasan materi untuk persiapan ujian dari kisi-kisi berikut.'}

${studyContext()}
BAHASA: ${en ? 'English untuk istilah, contoh soal, dan jawaban (sesuai bahasa ujian); penjelasan konsep boleh Bahasa Indonesia sederhana dengan istilah English di dalam kurung' : 'Bahasa Indonesia yang baku dan mudah dipahami siswa'}

ATURAN:
1. ${only ? 'Kembalikan tepat 1 bagian.' : 'Buat 1 bagian untuk setiap poin/topik utama kisi-kisi (gabungkan poin yang sangat mirip). Paling banyak 10 bagian.'}
2. Tiap bagian berisi: "title" (judul singkat), "summary" (1–2 kalimat inti), "points" (3–6 poin penting, kalimat pendek), "example" (satu contoh soal khas ujian dengan "question", "steps" berisi 2–5 langkah penyelesaian, dan "answer"), "tip" (satu jebakan atau kesalahan yang sering terjadi; boleh "").
3. "tool" diisi salah satu peraga ini HANYA jika cocok dengan isi bagian: "sudut" (jenis/besar sudut, sudut pada garis lurus), "luas" (luas & keliling persegi, persegi panjang, bangun gabungan L), "jam" (lama waktu/durasi, jam mulai & selesai), "prima" (bilangan prima, komposit, faktor). Selain itu isi "".
4. Periksa ulang setiap angka dan hitungan. Jangan memakai markdown, tanda bintang, atau emoji.

FORMAT OUTPUT:
{"sections":[{"title":"…","summary":"…","points":["…","…"],"example":{"question":"…","steps":["…","…"],"answer":"…"},"tip":"…","tool":""}]}`;
  }
  function cardsPrompt(n, avoid) {
    const en = E.spec.language === 'en';
    return `Buat tepat ${n} flashcard untuk membantu siswa menghafal materi ujian.

${studyContext()}
ATURAN:
1. "front" = istilah, pertanyaan singkat, atau rumus yang ditanya (maks. 12 kata). "back" = jawaban, arti, atau definisi singkat (maks. 25 kata). "example" = contoh pemakaian singkat (boleh "").
2. Pilih hal yang memang perlu dihafal: istilah, definisi, rumus, kosakata, konversi satuan, fakta kunci. Sebarkan ke semua poin kisi-kisi dan jangan ada yang sama.
3. ${en ? 'Ujian berbahasa Inggris: tulis "front" dalam English. "back" boleh Bahasa Indonesia (arti/penjelasan) atau English (jawaban singkat).' : 'Gunakan Bahasa Indonesia, kecuali untuk istilah asing yang memang perlu dihafal.'} Isi "frontLang" dan "backLang" dengan "en" atau "id" sesuai bahasa teksnya.
4. Periksa ulang setiap fakta dan angka. Jangan memakai markdown.
${avoid.length ? `\nKARTU BERIKUT SUDAH ADA, jangan diulang:\n${avoid.slice(-60).map(x => '- ' + x).join('\n')}\n` : ''}
FORMAT OUTPUT:
{"cards":[{"front":"…","back":"…","example":"…","frontLang":"${en ? 'en' : 'id'}","backLang":"id"}]}`;
  }
  function needAI() {
    if (!E.spec.prompt.trim() && !E.subject.trim()) { toast('Isi topik atau kisi-kisi dulu, ya', 'error'); $('[data-k="spec.prompt"]')?.focus(); return false; }
    if (!aiReady()) { toast('Masukkan API key dulu di Pengaturan', 'error'); goTab('settings'); return false; }
    return true;
  }
  async function generateLesson() {
    if (!needAI()) return;
    if (E.lesson.length && !(await A.confirmSheet({ title: 'Ganti ringkasan materi?', text: `${E.lesson.length} bagian yang ada akan diganti hasil baru.`, ok: 'Ganti' }))) return;
    U.ctrl = new AbortController();
    loaderUnit = ''; loaderTitle = 'Ancha sedang menulis ringkasan materi…'; showLoader(0, 1);
    try {
      const data = parseJSON(await callAI(STUDY_SYSTEM, lessonPrompt(), U.ctrl.signal));
      const got = A.normalizeLesson(data.sections || data.lesson || data);
      if (!got.length) throw new Error('AI tidak menghasilkan materi yang valid. Coba lagi.');
      E.lesson = got.map(m => ({ ...m, id: A.uid('m') }));
      persist(); hideLoader(); U.ctrl = null; refreshStudy();
      $('#lsec')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast(`${got.length} bagian materi siap. Silakan diperiksa.`, 'ok');
    } catch (e) {
      hideLoader(); U.ctrl = null;
      if (e.name === 'AbortError') toast('Dibatalkan'); else errorSheet(e.message, 0, 'materi');
    }
  }
  async function regenSection(id) {
    const m = lById(id); if (!m || !needAI()) return;
    U.busyL = id; refreshStudy();
    try {
      const data = parseJSON(await callAI(STUDY_SYSTEM, lessonPrompt(m.title || 'bagian baru')));
      const got = A.normalizeLesson(data.sections || data.lesson || data);
      if (!got.length) throw new Error('AI tidak menghasilkan materi yang valid. Coba lagi.');
      const i = E.lesson.findIndex(x => x.id === id);
      if (i >= 0) E.lesson[i] = { ...got[0], id };
      persist(); toast('Bagian materi diganti ✓', 'ok');
    } catch (e) { toast(e.message, 'error'); }
    U.busyL = null; refreshStudy();
  }
  async function generateCards() {
    if (!needAI()) return;
    const n = A.clamp(parseInt(E.spec.cardCount, 10) || 15, 5, 40); E.spec.cardCount = n;
    U.ctrl = new AbortController();
    loaderUnit = 'kartu'; loaderTitle = 'Ancha sedang membuat flashcard…'; showLoader(0, n);
    const out = []; let err = null;
    try {
      const have = () => [...E.cards.map(c => c.front), ...out.map(c => c.front)];
      for (let tries = 0; out.length < n && tries < 3; tries++) {
        const want = Math.min(20, n - out.length);
        const data = parseJSON(await callAI(STUDY_SYSTEM, cardsPrompt(want, have()), U.ctrl.signal));
        const seen = new Set(have().map(f => f.toLowerCase().trim()));
        A.normalizeCards(data.cards || data).forEach(c => { const k = c.front.toLowerCase().trim(); if (!seen.has(k) && out.length < n) { seen.add(k); out.push({ ...c, id: A.uid('f') }); } });
        showLoader(out.length, n);
      }
    } catch (e) { err = e; }
    hideLoader(); U.ctrl = null;
    if (err && err.name === 'AbortError') toast(out.length ? `Dibatalkan, ${out.length} kartu tetap disimpan` : 'Dibatalkan');
    else if (err) errorSheet(err.message, out.length, 'kartu');
    if (!out.length) return;
    E.cards = [...E.cards, ...out];
    persist(); refreshStudy();
    if (!err) toast(`${out.length} flashcard siap`, 'ok');
  }

  async function regenOne(id) {
    const q = qById(id); if (!q) return;
    if (!aiReady()) { toast('Masukkan API key dulu di Pengaturan', 'error'); return; }
    U.busyQ = id; refreshQList();
    try {
      const got = await generateBatch(E.spec, { [q.type]: 1 }, E.questions.map(x => x.question), undefined, 'Buat soal pengganti yang benar-benar baru dan berbeda dari soal yang sudah ada.');
      if (!got.length) throw new Error('AI tidak menghasilkan soal yang valid. Coba lagi.');
      const i = E.questions.findIndex(x => x.id === id);
      if (i >= 0) E.questions[i] = { ...got[0], id };
      persist(); toast('Soal diganti ✓', 'ok');
    } catch (e) { toast(e.message, 'error'); }
    U.busyQ = null; refreshQList();
  }

  /* ================= GitHub ================= */
  const ghPath = () => ST.gh.path.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
  function ghErr(status, msg) {
    if (status === 401) return 'Token GitHub tidak valid atau sudah kedaluwarsa.';
    if (status === 403) return 'Token tidak punya izin menulis. Pastikan izin "Contents: Read and write" untuk repo ini.' + (msg ? ` (${msg})` : '');
    if (status === 404) return `Repo "${ST.gh.owner}/${ST.gh.repo}" atau branch "${ST.gh.branch}" tidak ditemukan, atau token tidak punya akses ke repo ini.`;
    if (status === 409) return 'Versi file bentrok. Coba lagi.';
    return `GitHub menolak permintaan (${status})${msg ? ': ' + msg : ''}`;
  }
  async function ghFetch(path, opts = {}) {
    const g = ST.gh;
    if (!g.token.trim()) throw new Error('Token GitHub belum diisi di Pengaturan.');
    try {
      return await fetch(`https://api.github.com/repos/${encodeURIComponent(g.owner.trim())}/${encodeURIComponent(g.repo.trim())}${path}`, {
        ...opts, cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + g.token.trim(), 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }
      });
    } catch (e) { throw new Error('Tidak bisa terhubung ke GitHub. Cek koneksi internet.'); }
  }
  async function ghRead() {
    const r = await ghFetch(`/contents/${ghPath()}?ref=${encodeURIComponent(ST.gh.branch)}`);
    if (r.status === 404) {
      const rr = await ghFetch('');
      if (!rr.ok) throw new Error(ghErr(rr.status));
      return { sha: null, db: { quizzes: [] } };
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(ghErr(r.status, d.message));
    let db;
    try { db = JSON.parse(A.b64ToUtf8(d.content || '')); } catch (e) { db = { quizzes: [] }; }
    if (!db || !Array.isArray(db.quizzes)) db = { quizzes: [] };
    return { sha: d.sha, db };
  }
  async function ghWrite(db, sha, message) {
    const body = { message, content: A.utf8ToB64(JSON.stringify(db, null, 2) + '\n'), branch: ST.gh.branch };
    if (sha) body.sha = sha;
    const r = await ghFetch(`/contents/${ghPath()}`, { method: 'PUT', body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(ghErr(r.status, d.message)); e.status = r.status; throw e; }
    return d;
  }
  async function mutateRemote(fn, message) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { sha, db } = await ghRead();
      fn(db);
      db.updatedAt = new Date().toISOString();
      try { await ghWrite(db, sha, message); return db; }
      catch (e) { if ((e.status === 409 || e.status === 422) && attempt < 2) continue; throw e; }
    }
  }

  /* ================= terbitkan ================= */
  const portalBase = () => new URL('./', location.href).href;
  const shortLink = id => portalBase() + '?k=' + encodeURIComponent(id);
  async function directLink(q) { return portalBase() + '#d=' + await A.packQuiz(q); }

  function exportQuiz() {
    const questions = E.questions.map(cleanQ).filter(Boolean);
    const q = {
      id: E.id, title: (E.title.trim() || autoTitle() || 'Latihan'), subject: E.subject.trim(), level: E.level,
      description: E.description.trim(), emoji: E.emoji || '📘', theme: E.theme, active: E.active, expiresAt: E.expiresAt,
      createdAt: E.createdAt, updatedAt: E.updatedAt || new Date().toISOString(), publishedAt: new Date().toISOString(),
      spec: E.spec, scoring: E.scoring, reward: E.reward, questions,
      lesson: cleanLesson(), cards: cleanCards()
    };
    return { quiz: q, skipped: E.questions.length - questions.length };
  }

  async function openPublish() {
    const { quiz, skipped } = exportQuiz();
    if (!quiz.questions.length && !quiz.lesson.length && !quiz.cards.length) { toast('Belum ada soal, materi, atau flashcard yang lengkap', 'error'); return; }
    if (skipped && !(await A.confirmSheet({ title: `${skipped} soal belum lengkap`, text: 'Soal yang belum lengkap akan dilewati saat diterbitkan. Lanjutkan?', ok: 'Lanjutkan' }))) return;
    const hasTok = !!ST.gh.token.trim();
    const s = A.openSheet(`<h3 style="margin-bottom:4px">Bagikan ke siswa</h3><p class="muted small" style="margin-bottom:14px">“${esc(quiz.title)}”: ${[quiz.questions.length ? quiz.questions.length + ' soal' : '', quiz.lesson.length ? quiz.lesson.length + ' bagian materi' : '', quiz.cards.length ? quiz.cards.length + ' flashcard' : ''].filter(Boolean).join(', ')}</p>
      <div style="display:grid;gap:10px">
        <button class="pub-opt" data-pub="site"><span class="pi">${icon('globe')}</span><div><b>Terbitkan ke portal</b><span>${hasTok ? `Muncul di daftar latihan · link pendek` : 'Perlu token GitHub di Pengaturan'}</span></div></button>
        <button class="pub-opt" data-pub="direct"><span class="pi">${icon('link')}</span><div><b>Salin link langsung</b><span>Tanpa terbit — soal tersimpan di dalam link (link panjang)</span></div></button>
        <button class="pub-opt" data-pub="preview"><span class="pi">${icon('eye')}</span><div><b>Coba sebagai siswa</b><span>Buka pratinjau di tab baru</span></div></button>
        <button class="pub-opt" data-pub="json"><span class="pi">${icon('download')}</span><div><b>Unduh quizzes.json</b><span>Untuk diunggah manual ke folder data/ di repo</span></div></button>
      </div>`);
    s.addEventListener('click', async e => {
      const b = e.target.closest('[data-pub]'); if (!b) return;
      const k = b.dataset.pub;
      if (k === 'preview') { const w = window.open('about:blank', '_blank'); const url = await directLink(quiz); if (w) w.location.href = url; else location.href = url; return; }
      if (k === 'direct') {
        const url = await directLink(quiz);
        await A.copyText(url); A.closeSheet();
        toast(url.length > 6000 ? 'Link tersalin ✓ (cukup panjang — lebih rapi pakai “Terbitkan”)' : 'Link langsung tersalin ✓', 'ok');
        return;
      }
      if (k === 'json') { await downloadMerged(quiz); return; }
      if (k === 'site') {
        if (!hasTok) { A.closeSheet(); goTab('settings'); toast('Isi token GitHub dulu, ya'); return; }
        b.disabled = true; b.querySelector('.pi').innerHTML = '<span class="spinner"></span>';
        try {
          await mutateRemote(db => { const i = db.quizzes.findIndex(x => x.id === quiz.id); if (i >= 0) db.quizzes[i] = quiz; else db.quizzes.unshift(quiz); }, `Terbitkan latihan: ${quiz.title}`);
          E.publishedAt = quiz.publishedAt; E.title = quiz.title;
          const d = drafts(); d[E.id] = E; LS.set('ancha.drafts', d);
          A.closeSheet(); render(); successSheet(quiz);
        } catch (er) { b.disabled = false; b.querySelector('.pi').innerHTML = icon('globe'); toast(er.message, 'error'); }
      }
    });
  }
  function successSheet(quiz) {
    const link = shortLink(quiz.id);
    const s = A.openSheet(`<div class="sheet-center">${mascot('cheer', 84)}<h3>Sudah terbit</h3>
      <p class="muted small">Bagikan link ini ke siswa. GitHub Pages butuh sekitar 1 menit untuk memperbarui portal.</p>
      <div class="linkbox"><code>${esc(link)}</code><button class="btn btn-dark btn-sm" id="cpl">${icon('copy', 'sm')} Salin</button></div>
      <div class="row gap"><a class="btn btn-mint grow" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Yuk kerjakan latihan "${quiz.title}" ✨ ${link}`)}">WhatsApp</a>
      <a class="btn btn-soft grow" href="${esc(link)}" target="_blank" rel="noopener">Buka</a></div></div>`);
    $('#cpl', s).onclick = async () => { await A.copyText(link); toast('Link tersalin ✓', 'ok'); };
  }
  async function downloadMerged(quiz) {
    let db = { quizzes: [] };
    try { const r = await fetch('data/quizzes.json?v=' + Date.now(), { cache: 'no-store' }); if (r.ok) db = await r.json(); } catch (e) { }
    if (!Array.isArray(db.quizzes)) db.quizzes = [];
    const i = db.quizzes.findIndex(x => x.id === quiz.id);
    if (i >= 0) db.quizzes[i] = quiz; else db.quizzes.unshift(quiz);
    db.updatedAt = new Date().toISOString();
    download('quizzes.json', JSON.stringify(db, null, 2));
    toast('quizzes.json diunduh — unggah ke folder data/ di repo', 'ok');
  }
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ================= daftar kuis ================= */
  async function loadList() {
    U.listLoading = true; U.listErr = ''; if (U.tab === 'list') render();
    try {
      if (ST.gh.token.trim()) { const { db } = await ghRead(); U.list = db.quizzes; U.listSrc = 'github'; }
      else {
        const r = await fetch('data/quizzes.json?v=' + Date.now(), { cache: 'no-store' });
        const db = r.ok ? await r.json() : { quizzes: [] };
        U.list = db.quizzes || []; U.listSrc = 'site';
      }
    } catch (e) { U.list = []; U.listErr = e.message; }
    U.listLoading = false;
    if (U.tab === 'list') render();
  }
  function listItems() {
    const d = drafts(), out = [], seen = new Set();
    (U.list || []).forEach(rq => { seen.add(rq.id); out.push({ q: d[rq.id] || rq, remote: rq, draft: !!d[rq.id] }); });
    Object.values(d).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).forEach(dq => { if (!seen.has(dq.id)) out.push({ q: dq, remote: null, draft: true }); });
    return out;
  }
  function viewList() {
    const items = listItems();
    const head = `<div class="section-title" style="margin-top:14px"><h2>Kuis saya</h2><div class="row gap"><button class="btn btn-ghost btn-sm" data-act="reload-list">${icon('refresh', 'sm')}</button><button class="btn btn-primary btn-sm" data-act="new">${icon('plus', 'sm')} Baru</button></div></div>`;
    const src = U.listSrc === 'site' && !U.listLoading ? `<div class="notice" style="margin-bottom:12px"><div>Mode baca saja. Isi token GitHub di <button class="link-btn" data-act="tab" data-v="settings">Pengaturan</button> untuk menonaktifkan atau menghapus latihan yang sudah terbit dari sini.</div></div>` : '';
    if (U.listLoading && !U.list) return head + `<div class="stack">${'<div class="skel" style="height:80px"></div>'.repeat(3)}</div>`;
    return head + src + (U.listErr ? `<div class="notice warn" style="margin-bottom:12px"><div>${esc(U.listErr)}</div></div>` : '') +
      (items.length ? `<div class="stack">${items.map(rowHTML).join('')}</div>` : `<div class="empty card">${mascot('think', 80)}<h3>Belum ada latihan</h3><p class="muted small">Buat latihan pertamamu dari kisi-kisi.</p><button class="btn btn-primary" data-act="tab" data-v="create">${icon('sparkle', 'sm')} Buat latihan</button></div>`);
  }
  function rowHTML(it) {
    const q = it.q, r = it.remote;
    const qq = A.normalizeQuiz(r || q);
    const badges = [];
    if (r) {
      if (A.isExpired(qq)) badges.push('<span class="pill sun">Berakhir</span>');
      else if (r.active === false) badges.push('<span class="pill">Nonaktif</span>');
      else badges.push('<span class="pill mint">● Terbit</span>');
      if (it.draft && q.updatedAt && r.publishedAt && q.updatedAt > r.publishedAt) badges.push('<span class="pill brand">Ada perubahan belum terbit</span>');
    } else badges.push('<span class="pill">Draf</span>');
    const count = (q.questions || []).length, lc = (q.lesson || []).length, cc = (q.cards || []).length;
    return `<div class="qz-row t-${esc(q.theme || 'lavender')}" data-id="${esc(q.id)}">
      <div class="qc-emoji tile c-${A.subjectColor(q)}">${icon(A.subjectIcon(q))}</div>
      <div class="grow" style="min-width:0"><h3 style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(q.title || '(tanpa judul)')}</h3>
        <div class="row">${badges.join('')}<span class="pill">${count} soal</span>${lc ? `<span class="pill">${lc} materi</span>` : ''}${cc ? `<span class="pill">${cc} kartu</span>` : ''}${q.expiresAt ? `<span class="pill">s/d ${esc(A.fmtDate(q.expiresAt))}</span>` : ''}</div></div>
      <div class="qz-actions">
        <button class="btn btn-ghost btn-icon sm" data-act="l-edit" title="Edit" aria-label="Edit">${icon('edit', 'sm')}</button>
        <button class="btn btn-ghost btn-icon sm" data-act="l-link" title="Salin link" aria-label="Salin link">${icon('link', 'sm')}</button>
        ${r && U.listSrc === 'github' ? `<button class="btn btn-ghost btn-icon sm" data-act="l-toggle" title="${r.active === false ? 'Aktifkan' : 'Nonaktifkan'}" aria-label="Aktif/nonaktif" style="color:${r.active === false ? 'var(--muted)' : 'var(--mint)'}">${icon('power', 'sm')}</button>` : ''}
        <button class="btn btn-ghost btn-icon sm" data-act="l-dup" title="Duplikat" aria-label="Duplikat">${icon('dup', 'sm')}</button>
        <button class="btn btn-ghost btn-icon sm" data-act="l-del" title="Hapus" aria-label="Hapus">${icon('trash', 'sm')}</button>
      </div></div>`;
  }
  async function listAction(act, id) {
    const it = listItems().find(x => x.q.id === id); if (!it) return;
    if (act === 'l-edit') { setEditor(it.q); goTab('create'); return; }
    if (act === 'l-dup') {
      const c = hydrate(A.clone(it.q)); c.id = A.uid('k'); c.title = (c.title || 'Latihan') + ' (salinan)'; c.publishedAt = null; c.createdAt = new Date().toISOString();
      setEditor(c); persist(); goTab('create'); toast('Salinan dibuat ✓', 'ok'); return;
    }
    if (act === 'l-link') {
      const url = it.remote ? shortLink(id) : await directLink(A.normalizeQuiz(it.q));
      await A.copyText(url); toast(it.remote ? 'Link tersalin ✓' : 'Link langsung (draf) tersalin ✓', 'ok'); return;
    }
    if (act === 'l-toggle') {
      const to = it.remote.active === false;
      try {
        toast(to ? 'Mengaktifkan…' : 'Menonaktifkan…');
        const db = await mutateRemote(db => { const x = db.quizzes.find(z => z.id === id); if (x) x.active = to; }, `${to ? 'Aktifkan' : 'Nonaktifkan'} latihan: ${it.q.title}`);
        U.list = db.quizzes;
        const d = drafts(); if (d[id]) { d[id].active = to; LS.set('ancha.drafts', d); }
        if (E.id === id) E.active = to;
        render(); toast(to ? 'Latihan aktif ✓' : 'Latihan disembunyikan ✓', 'ok');
      } catch (e) { toast(e.message, 'error'); }
      return;
    }
    if (act === 'l-del') {
      const remote = !!it.remote && U.listSrc === 'github';
      if (!(await A.confirmSheet({ title: 'Hapus latihan ini?', text: remote ? 'Latihan akan dihapus dari portal dan dari draf di perangkat ini.' : it.remote ? 'Draf lokal dihapus. Untuk menghapus dari portal, isi token GitHub di Pengaturan.' : 'Draf di perangkat ini akan dihapus.', ok: 'Hapus', danger: true, mood: 'sad' }))) return;
      try {
        if (remote) { const db = await mutateRemote(db => { db.quizzes = db.quizzes.filter(z => z.id !== id); }, `Hapus latihan: ${it.q.title}`); U.list = db.quizzes; }
        const d = drafts(); delete d[id]; LS.set('ancha.drafts', d);
        if (E.id === id) { E = blankQuiz(); LS.del('ancha.cur'); }
        render(); toast('Dihapus ✓', 'ok');
      } catch (e) { toast(e.message, 'error'); }
    }
  }

  /* ================= PANTAU (Firebase) ================= */
  const C = window.AnchaCloud;
  const M = { st: 'idle', err: '', user: null, students: [], sessions: [], activity: [], kid: null, sess: null, unsub: [], setup: false, showPin: {}, authMode: 'login', loaded: { s: false, x: false, a: false } };
  const fbLocal = () => LS.get('ancha.fbconfig', null);
  const ONLINE_MS = 90000, LIVE_MS = 5 * 60000;
  const minsAgo = t => { if (!t) return 'belum pernah'; const m = Math.round((Date.now() - t) / 60000); if (m < 1) return 'baru saja'; if (m < 60) return m + ' menit lalu'; const h = Math.round(m / 60); if (h < 24) return h + ' jam lalu'; const d = Math.round(h / 24); return d + ' hari lalu'; };
  const fmtWhen = t => t ? new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
  const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
  const isOnline = k => k.lastSeen && Date.now() - k.lastSeen < ONLINE_MS;
  const VIEW_LABEL = { home: 'di beranda', hub: 'membuka topik', lesson: 'membaca ringkasan materi', cards: 'menghafal flashcard', play: 'mengerjakan latihan', result: 'melihat hasil', tools: 'membuka peraga', tool: 'memakai peraga', history: 'melihat riwayat', hdetail: 'melihat pembahasan', login: 'di halaman login', boot: 'membuka aplikasi' };
  const scoreCls = p => p >= 75 ? 'good' : p >= 50 ? 'mid' : 'low';
  let monTick = null, monT = null;

  async function monStart() {
    if (M.st === 'ready' || M.st === 'loading') return render();
    let cfg = fbLocal();
    if (!cfg) cfg = await C.loadSiteConfig();
    if (!cfg) { M.st = 'nocfg'; return render(); }
    M.st = 'loading'; render();
    try { await C.init(cfg, 'ancha-admin'); } catch (e) { M.st = 'nocfg'; M.err = 'Konfigurasi Firebase tidak bisa dimuat: ' + e.message; return render(); }
    C.onAuth(user => { if (!M.creating) handleAdmin(user); });
  }
  async function handleAdmin(user) {
    monStop();
    if (!user) { M.user = null; M.st = 'login'; return render(); }
    if (C.isStudentEmail(user.email)) { M.err = 'Itu akun siswa. Masuk dengan akun admin.'; await C.signOut(); return; } // sesi CMS terpisah dari portal siswa
    try {
      const own = await C.ownerInfo();
      if (!own || own.uid !== user.uid) { M.err = own ? 'Akun ini bukan admin Ancha.' : 'Akun admin belum terdaftar.'; await C.signOut(); return; }
    } catch (e) { M.err = e.message; M.st = 'login'; await C.signOut(); return render(); }
    M.user = user; M.err = ''; M.st = 'ready'; M.loaded = { s: false, x: false, a: false };
    const onErr = e => { M.err = e.message; monRender(); };
    M.unsub.push(C.watchStudents(l => { M.students = l; M.loaded.s = true; monRender(); }, onErr));
    M.unsub.push(C.watchSessions(l => { M.sessions = l; M.loaded.x = true; monRender(); }, 200, onErr));
    M.unsub.push(C.watchActivity(l => { M.activity = l; M.loaded.a = true; monRender(); }, 200, onErr));
    clearInterval(monTick); monTick = setInterval(() => monRender(), 30000);
    render();
  }
  function monStop() { M.unsub.forEach(f => { try { f(); } catch (e) { } }); M.unsub = []; clearInterval(monTick); }
  function monRender() {
    if (U.tab !== 'monitor') return;
    clearTimeout(monT);
    monT = setTimeout(render, 120);
  }

  function viewMonitor() {
    if (M.setup || M.st === 'nocfg') return viewSetup();
    if (M.st === 'idle' || M.st === 'loading') return `<div class="card empty" style="margin-top:14px"><span class="spinner"></span><p class="muted small">Menghubungkan ke Firebase…</p></div>`;
    if (M.st === 'login') return viewAdminLogin();
    if (M.kid) return M.sess ? viewSession() : viewKid();
    return viewDash();
  }

  /* ---------- setup Firebase ---------- */
  function viewSetup() {
    const cur = fbLocal();
    const host = location.hostname || 'tithodr.github.io';
    return `<section class="card sec">
      <div class="sec-head"><span class="sec-num">${icon('lock')}</span><div><h2>Aktifkan login & pantauan</h2><p>Sekali saja, sekitar 5 menit. Gratis untuk pemakaian keluarga.</p></div></div>
      ${M.err ? `<div class="notice bad" style="margin-bottom:14px"><div>${esc(M.err)}</div></div>` : ''}
      <ol class="setup-steps">
        <li>Buka <a href="https://console.firebase.google.com/" target="_blank" rel="noopener">console.firebase.google.com</a>, masuk dengan akun Google, lalu <b>Create a project</b> (nama bebas, mis. <i>ancha</i>). Google Analytics boleh dimatikan.</li>
        <li>Menu <b>Build → Authentication → Get started</b>. Di tab <b>Sign-in method</b>, aktifkan <b>Email/Password</b>.</li>
        <li>Masih di Authentication, tab <b>Settings → Authorized domains → Add domain</b>: isi <code>${esc(host)}</code>.</li>
        <li>Menu <b>Build → Firestore Database → Create database</b>. Pilih lokasi <b>asia-southeast2 (Jakarta)</b> dan <b>production mode</b>.</li>
        <li>Di Firestore, buka tab <b>Rules</b>, ganti semua isinya dengan aturan di bawah, lalu klik <b>Publish</b>.
          <div class="codebox" style="margin-top:8px"><pre>${esc(C.RULES)}</pre><button class="btn btn-soft btn-sm" data-act="copy-rules">${icon('copy', 'sm')} Salin</button></div></li>
        <li>Klik ikon roda gigi <b>Project settings</b> → bagian <b>Your apps</b> → ikon <b>&lt;/&gt;</b> (Web). Beri nama, klik <b>Register app</b>, lalu salin kode <code>firebaseConfig</code> dan tempel di bawah.</li>
      </ol>
      <label class="field" style="margin-top:16px"><span class="lbl">Konfigurasi Firebase</span>
        <textarea class="textarea" id="fbcfg" style="min-height:140px;font-size:13px" placeholder="const firebaseConfig = {&#10;  apiKey: &quot;…&quot;,&#10;  authDomain: &quot;…&quot;,&#10;  projectId: &quot;…&quot;,&#10;  …&#10;};">${cur ? esc(JSON.stringify(cur, null, 2)) : ''}</textarea>
        <p class="help">Konfigurasi ini memang publik (bukan kata sandi) dan akan disimpan di <code>data/config.json</code> supaya portal siswa bisa memakai login. Keamanan data dijaga oleh aturan di langkah 5.</p></label>
      <div class="row gap flexwrap" style="margin-top:14px">
        <button class="btn btn-primary" data-act="fb-save">${icon('check', 'sm')} Simpan & terbitkan</button>
        ${M.setup ? '<button class="btn btn-ghost" data-act="fb-cancel">Batal</button>' : ''}
      </div>
    </section>`;
  }
  async function saveFbConfig() {
    const cfg = C.parseConfig($('#fbcfg').value);
    if (!cfg || !cfg.apiKey || !cfg.projectId) { toast('Konfigurasi tidak terbaca. Tempel seluruh blok firebaseConfig.', 'error'); return; }
    const clean = { apiKey: cfg.apiKey, authDomain: cfg.authDomain, projectId: cfg.projectId, storageBucket: cfg.storageBucket, messagingSenderId: cfg.messagingSenderId, appId: cfg.appId };
    LS.set('ancha.fbconfig', clean);
    let published = false;
    if (ST.gh.token.trim()) {
      try { await ghPutFile('data/config.json', JSON.stringify({ firebase: clean }, null, 2) + '\n', 'Aktifkan login Firebase'); published = true; }
      catch (e) { toast('Tersimpan di perangkat ini, tapi gagal terbit: ' + e.message, 'error'); }
    }
    if (!published && !ST.gh.token.trim()) download('config.json', JSON.stringify({ firebase: clean }, null, 2));
    toast(published ? 'Konfigurasi terbit. Portal siswa memakai login dalam ±1 menit.' : 'Tersimpan. Unggah config.json ke folder data/ di repo.', 'ok');
    M.setup = false; M.err = ''; M.st = 'idle';
    if (C.ready()) location.reload(); else monStart();
  }
  async function ghPutFile(path, text, message) {
    const enc = path.split('/').map(encodeURIComponent).join('/');
    const r = await ghFetch(`/contents/${enc}?ref=${encodeURIComponent(ST.gh.branch)}`);
    const d = r.ok ? await r.json() : null;
    const body = { message, content: A.utf8ToB64(text), branch: ST.gh.branch };
    if (d && d.sha) body.sha = d.sha;
    const w = await ghFetch(`/contents/${enc}`, { method: 'PUT', body: JSON.stringify(body) });
    if (!w.ok) { const x = await w.json().catch(() => ({})); throw new Error(ghErr(w.status, x.message)); }
  }

  /* ---------- login admin ---------- */
  function viewAdminLogin() {
    const create = M.authMode === 'create';
    return `<section class="card sec" style="max-width:440px;margin:24px auto 0">
      <div class="sec-head"><span class="sec-num">${icon('lock')}</span><div><h2>${create ? 'Buat akun admin' : 'Masuk sebagai admin'}</h2><p>${create ? 'Hanya bisa sekali. Akun ini yang bisa memantau semua anak.' : 'Pakai email & kata sandi admin Ancha.'}</p></div></div>
      ${M.err ? `<div class="notice bad" style="margin-bottom:14px"><div>${esc(M.err)}</div></div>` : ''}
      <form id="adminForm" class="stack">
        ${create ? `<label class="field"><span class="lbl">Nama kamu</span><input class="input" id="adName" autocomplete="name" placeholder="mis. Bunda / Ayah / Pak Guru"></label>` : ''}
        <label class="field"><span class="lbl">Email</span><input class="input" id="adEmail" type="email" autocomplete="email" required></label>
        <label class="field"><span class="lbl">Kata sandi</span><input class="input" id="adPw" type="password" autocomplete="${create ? 'new-password' : 'current-password'}" minlength="6" required>${create ? '<p class="help">Minimal 6 karakter.</p>' : ''}</label>
        <button class="btn btn-primary btn-block" id="adBtn">${create ? 'Buat akun admin' : 'Masuk'}</button>
      </form>
      <div class="row gap flexwrap" style="justify-content:space-between;margin-top:14px">
        <button class="link-btn" data-act="ad-mode">${create ? 'Sudah punya akun? Masuk' : 'Belum punya akun admin? Buat'}</button>
        <button class="link-btn" data-act="fb-setup" style="color:var(--muted)">Ubah konfigurasi</button>
      </div>
    </section>`;
  }
  async function adminSubmit(e) {
    e.preventDefault();
    const email = $('#adEmail').value, pw = $('#adPw').value, btn = $('#adBtn');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>'; M.err = '';
    try {
      if (M.authMode === 'create') {
        M.creating = true;
        try { await C.createOwner(email, pw, ($('#adName') || {}).value || ''); } finally { M.creating = false; }
        handleAdmin(C.currentUser());
      } else await C.signInAdmin(email, pw);
    } catch (x) {
      M.err = x.code === 'permission-denied' && M.authMode === 'create' ? 'Akun admin sudah ada. Masuk dengan akun admin yang terdaftar.' : x.message;
      render();
    }
  }

  /* ---------- dasbor ---------- */
  function kidSessions(uid) { return M.sessions.filter(s => s.uid === uid); }
  function liveSession(uid) { return kidSessions(uid).find(s => s.status === 'playing' && Date.now() - (s.updatedMs || 0) < LIVE_MS); }
  function dotsHTML(s) {
    return `<div class="ansdots">${Array.from({ length: s.total || 0 }, (_, i) => { const a = (s.ans || [])[i]; return `<i class="${a ? (a.ok ? 'ok' : a.resp == null ? 'skip' : 'no') : s.status === 'playing' && i === (s.ans || []).filter(Boolean).length ? 'cur' : ''}"></i>`; }).join('')}</div>`;
  }
  function liveHTML(s) {
    return `<div class="kid-now">
      <div class="row gap"><span class="livedot"></span><span class="t grow">${esc(s.title)}</span><span class="pill">${(s.ans || []).filter(Boolean).length}/${s.total}</span></div>
      <span class="s">Mengerjakan soal ${Math.min((s.ans || []).filter(Boolean).length + 1, s.total)} dari ${s.total} · ${s.correct || 0} benar · ${s.wrong || 0} salah · ${s.points || 0} poin · diperbarui ${minsAgo(s.updatedMs)}</span>
      ${dotsHTML(s)}
    </div>`;
  }
  function kidStats(k) {
    const done = kidSessions(k.id).filter(s => s.status === 'done');
    const last = done.slice(0, 5);
    const avg = last.length ? Math.round(last.reduce((a, s) => a + (s.percent || 0), 0) / last.length) : null;
    const act = M.activity.filter(a => a.uid === k.id);
    const lessons = new Set(act.filter(a => a.type === 'lesson').map(a => a.quizId)).size;
    const cards = act.filter(a => a.type === 'cards').length;
    return { done: done.length, avg, lessons, cards };
  }
  function nowText(k) {
    if (!isOnline(k)) return `Terakhir aktif ${minsAgo(k.lastSeen)}`;
    const n = k.now || {};
    if (n.view === 'play' && liveSession(k.id)) return 'Online · sedang mengerjakan latihan';
    return `Online · ${VIEW_LABEL[n.view] || 'membuka Ancha'}${n.title ? `: ${n.title}` : ''}${n.detail ? ` (${n.detail})` : ''}`;
  }
  function viewDash() {
    const kids = M.students.slice().sort((a, b) => (isOnline(b) - isOnline(a)) || String(a.name).localeCompare(b.name));
    const feed = [
      ...M.sessions.map(s => ({ t: s.status === 'done' ? (s.finishedMs || s.updatedMs) : s.startedMs, k: s.status === 'done' ? 'done' : 'start', s })),
      ...M.activity.filter(a => a.type !== 'login').map(a => ({ t: a.atMs, k: a.type, a }))
    ].filter(x => x.t).sort((a, b) => b.t - a.t).slice(0, 40);
    return `
    <div class="row gap flexwrap mon-top">
      <div class="grow"><h2 style="font-size:22px">Pantau belajar</h2><p class="muted small">${esc(M.user.email)} · diperbarui otomatis</p></div>
      <button class="btn btn-primary btn-sm" data-act="kid-add">${icon('plus', 'sm')} Tambah anak</button>
      <button class="btn btn-ghost btn-sm" data-act="ad-logout">${icon('logout', 'sm')} Keluar</button>
    </div>
    ${M.err ? `<div class="notice bad" style="margin-top:12px"><div>${esc(M.err)}</div></div>` : ''}
    <div class="mon-grid">
      <section class="card">
        <div class="mon-h"><h2>Anak</h2><span class="muted small">${kids.filter(isOnline).length} online</span></div>
        ${!M.loaded.s ? '<div class="skel" style="height:120px"></div>' : kids.length ? kids.map((k, i) => {
          const live = liveSession(k.id), st = kidStats(k);
          return `<div class="kid ${i === 0 ? 'first' : ''}">
            <button class="kid-top" data-act="kid-open" data-id="${esc(k.id)}" style="border:0;background:none;padding:0;text-align:left;width:100%">
              <span class="avatar lg">${esc(initials(k.name))}</span>
              <span class="grow"><b>${esc(k.name)}${k.active === false ? ' <span class="pill">nonaktif</span>' : ''}</b><span class="sub"><span class="livedot ${isOnline(k) ? '' : 'off'}"></span>${esc(nowText(k))}</span></span>
              ${icon('chev', 'sm')}
            </button>
            ${live ? liveHTML(live) : ''}
            <div class="kid-stats"><div><b>${st.done}</b><span>latihan</span></div><div><b>${st.avg != null ? st.avg : '–'}</b><span>rata-rata</span></div><div><b>${st.lessons}</b><span>materi</span></div><div><b>${st.cards}</b><span>sesi kartu</span></div></div>
          </div>`;
        }).join('') : `<div class="empty">${mascot('happy', 48)}<p class="muted small">Belum ada akun anak. Tambahkan supaya mereka bisa login.</p><button class="btn btn-primary btn-sm" data-act="kid-add">${icon('plus', 'sm')} Tambah anak</button></div>`}
      </section>
      <section class="card">
        <div class="mon-h"><h2>Aktivitas terbaru</h2><span class="livedot"></span></div>
        ${feed.length ? `<div class="feed">${feed.map(feedRow).join('')}</div>` : `<p class="muted small" style="padding:10px 0">Aktivitas anak akan muncul di sini secara langsung.</p>`}
      </section>
    </div>`;
  }
  function feedRow(x) {
    if (x.s) {
      const s = x.s;
      if (x.k === 'done') return `<button class="feed-row" data-act="sess-open" data-id="${esc(s.id)}" data-kid="${esc(s.uid)}" style="width:100%;border-left:0;border-right:0;border-bottom:0;background:none;text-align:left">
        <span class="tile c-green">${icon('check')}</span><span class="grow"><b>${esc(s.name)}</b> menyelesaikan <b>${esc(s.title)}</b><span class="sub">Nilai ${s.percent} · ${s.correct}/${s.total} benar · ${A.fmtDur(s.dur || 0)}</span></span><span class="score ${scoreCls(s.percent)}">${s.percent}</span></button>`;
      return `<div class="feed-row"><span class="tile c-orange">${icon('pencil')}</span><span class="grow"><b>${esc(s.name)}</b> mulai latihan <b>${esc(s.title)}</b><span class="sub">${s.status === 'playing' ? `${(s.ans || []).filter(Boolean).length} dari ${s.total} soal dijawab` : s.status === 'paused' ? 'Dijeda' : s.status === 'abandoned' ? 'Diulang dari awal' : ''}</span></span><span class="when">${fmtWhen(x.t)}</span></div>`;
    }
    const a = x.a;
    if (a.type === 'lesson') return `<div class="feed-row"><span class="tile c-blue">${icon('book')}</span><span class="grow"><b>${esc(a.name)}</b> membaca ringkasan <b>${esc(a.title)}</b></span><span class="when">${fmtWhen(x.t)}</span></div>`;
    if (a.type === 'cards') return `<div class="feed-row"><span class="tile c-pink">${icon('cards')}</span><span class="grow"><b>${esc(a.name)}</b> berlatih flashcard <b>${esc(a.title)}</b><span class="sub">${a.known} hafal, ${a.again} belum · total ${a.mastered}/${a.total} hafal</span></span><span class="when">${fmtWhen(x.t)}</span></div>`;
    return '';
  }

  /* ---------- detail anak ---------- */
  function viewKid() {
    const k = M.students.find(x => x.id === M.kid);
    if (!k) { M.kid = null; return viewDash(); }
    const sess = kidSessions(k.id), live = liveSession(k.id), st = kidStats(k);
    const act = M.activity.filter(a => a.uid === k.id && a.type !== 'login').slice(0, 30);
    return `
    <button class="btn btn-ghost btn-sm" data-act="kid-back" style="margin:14px 0 0 -10px">${icon('back', 'sm')} Semua anak</button>
    <section class="card" style="margin-top:6px">
      <div class="kid-top"><span class="avatar lg">${esc(initials(k.name))}</span>
        <div class="grow"><b style="font-size:19px">${esc(k.name)}</b><span class="sub"><span class="livedot ${isOnline(k) ? '' : 'off'}"></span>${esc(nowText(k))}</span></div>
      </div>
      <div class="kid-stats" style="margin-top:14px"><div><b>${st.done}</b><span>latihan selesai</span></div><div><b>${st.avg != null ? st.avg : '–'}</b><span>rata-rata 5 terakhir</span></div><div><b>${st.lessons}</b><span>materi dibaca</span></div><div><b>${st.cards}</b><span>sesi flashcard</span></div></div>
      <div class="row gap flexwrap" style="margin-top:14px;font-size:14px">
        <span class="muted">Username</span><b>${esc(k.username)}</b>
        <span class="muted" style="margin-left:10px">PIN</span><b class="pinbox">${M.showPin[k.id] ? esc(k.pin) : '••••••'}</b>
        <button class="link-btn" data-act="pin-toggle" data-id="${esc(k.id)}">${M.showPin[k.id] ? 'Sembunyikan' : 'Lihat'}</button>
        <span class="spacer"></span>
        <button class="btn btn-outline btn-sm" data-act="kid-share" data-id="${esc(k.id)}">${icon('share', 'sm')} Kirim info login</button>
        <button class="btn btn-ghost btn-sm" data-act="kid-toggle" data-id="${esc(k.id)}">${icon('power', 'sm')} ${k.active === false ? 'Aktifkan' : 'Nonaktifkan'}</button>
      </div>
    </section>
    ${live ? `<section class="card" style="margin-top:14px"><div class="mon-h"><h2>Sedang mengerjakan</h2><button class="btn btn-soft btn-sm" data-act="sess-open" data-id="${esc(live.id)}" data-kid="${esc(k.id)}">Lihat jawaban</button></div>${liveHTML(live)}</section>` : ''}
    <div class="mon-grid">
      <section class="card">
        <div class="mon-h"><h2>Riwayat latihan</h2><span class="muted small">${sess.length}</span></div>
        ${sess.length ? sess.map(s => `<button class="sess" data-act="sess-open" data-id="${esc(s.id)}" data-kid="${esc(k.id)}">
          ${s.status === 'done' ? `<span class="score ${scoreCls(s.percent)}">${s.percent}</span>` : `<span class="pill ${s.status === 'playing' ? 'mint' : ''}">${s.status === 'playing' ? 'berjalan' : s.status === 'paused' ? 'dijeda' : 'batal'}</span>`}
          <span class="grow"><b>${esc(s.title)}</b><span>${fmtWhen(s.finishedMs || s.updatedMs)} · ${s.status === 'done' ? `${s.correct}/${s.total} benar · ${A.fmtDur(s.dur || 0)}` : `${(s.ans || []).filter(Boolean).length}/${s.total} dijawab`}</span></span>
          ${icon('chev', 'sm')}</button>`).join('') : '<p class="muted small" style="padding:8px 0">Belum ada latihan.</p>'}
      </section>
      <section class="card">
        <div class="mon-h"><h2>Aktivitas belajar</h2></div>
        ${act.length ? `<div class="feed">${act.map(a => feedRow({ t: a.atMs, k: a.type, a })).join('')}</div>` : '<p class="muted small" style="padding:8px 0">Belum ada aktivitas materi atau flashcard.</p>'}
      </section>
    </div>`;
  }
  function viewSession() {
    const s = M.sessions.find(x => x.id === M.sess);
    if (!s) { M.sess = null; return viewKid(); }
    const ans = (s.qs || []).map((_, i) => (s.ans || [])[i] || { resp: null, ok: false });
    const answered = (s.ans || []).map((a, i) => a ? i : -1).filter(i => i >= 0);
    const playing = s.status === 'playing';
    const qs = playing ? answered.map(i => ({ ...s.qs[i], _i: i })) : (s.qs || []);
    const as = playing ? answered.map(i => s.ans[i]) : ans;
    return `
    <button class="btn btn-ghost btn-sm" data-act="sess-back" style="margin:14px 0 0 -10px">${icon('back', 'sm')} ${esc(s.name)}</button>
    <section class="card" style="margin-top:6px;display:grid;gap:12px">
      <div class="row gap"><div class="grow"><span class="eyebrow">${fmtWhen(s.startedMs)}${playing ? ' · sedang berjalan' : ''}</span><h2>${esc(s.title)}</h2></div>${s.status === 'done' ? `<span class="score lg ${scoreCls(s.percent)}">${s.percent}</span>` : '<span class="livedot"></span>'}</div>
      <div class="kv4"><div><b class="ok">${s.correct || 0}</b><span>Benar</span></div><div><b class="bad">${s.wrong || 0}</b><span>Salah</span></div><div><b>${s.skipped || 0}</b><span>Kosong</span></div><div><b>${s.total}</b><span>Soal</span></div></div>
      ${dotsHTML(s)}
      <p class="muted small">${s.status === 'done' ? `${s.pass ? 'Lulus' : 'Belum lulus'} KKM ${s.passingScore} · ${s.points} poin · ${A.fmtDur(s.dur || 0)}` : `${answered.length} dari ${s.total} soal sudah dijawab · diperbarui ${minsAgo(s.updatedMs)}`}</p>
    </section>
    <div class="section-title"><h2>${playing ? 'Jawaban sejauh ini' : 'Jawaban & pembahasan'}</h2></div>
    ${qs.length ? A.reviewHTML(qs, as, true) : '<p class="muted small">Belum ada jawaban.</p>'}`;
  }

  /* ---------- tambah anak ---------- */
  function kidAddSheet() {
    const pin = String(Math.floor(100000 + Math.random() * 900000));
    const s = A.openSheet(`<h3 style="margin-bottom:4px">Tambah akun anak</h3><p class="muted small" style="margin-bottom:16px">Anak login di portal dengan username dan PIN ini.</p>
      <form id="kidForm" class="stack">
        <label class="field"><span class="lbl">Nama</span><input class="input" id="kdName" required placeholder="mis. Ancha"></label>
        <label class="field"><span class="lbl">Username</span><input class="input" id="kdUser" required autocapitalize="off" spellcheck="false" placeholder="mis. ancha"><p class="help">Huruf kecil, angka, titik, atau garis bawah. Minimal 3 karakter.</p></label>
        <label class="field"><span class="lbl">PIN (6 angka)</span><input class="input pinbox" id="kdPin" required inputmode="numeric" maxlength="6" value="${pin}"></label>
        <p class="form-err" id="kdErr"></p>
        <button class="btn btn-primary btn-block" id="kdBtn">Buat akun</button>
      </form>`);
    const nm = $('#kdName', s), us = $('#kdUser', s), pn = $('#kdPin', s);
    let touched = false;
    nm.addEventListener('input', () => { if (!touched) us.value = C.cleanUser(nm.value.split(/\s+/)[0]); });
    us.addEventListener('input', () => { touched = true; us.value = C.cleanUser(us.value); });
    pn.addEventListener('input', () => { pn.value = pn.value.replace(/\D/g, '').slice(0, 6); });
    setTimeout(() => nm.focus(), 200);
    $('#kidForm', s).addEventListener('submit', async e => {
      e.preventDefault();
      const btn = $('#kdBtn', s), err = $('#kdErr', s); err.textContent = '';
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
      try {
        const k = await C.createStudent({ name: nm.value, username: us.value, pin: pn.value });
        A.closeSheet(); setTimeout(() => shareLogin(k, true), 250);
      } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Buat akun'; }
    });
  }
  function loginText(k) { return `Akun belajar Ancha untuk ${k.name}\nBuka: ${portalBase()}\nUsername: ${k.username}\nPIN: ${k.pin}`; }
  function shareLogin(k, fresh) {
    const t = loginText(k);
    const s = A.openSheet(`<div class="sheet-center">${mascot('cheer', 52)}<h3>${fresh ? 'Akun dibuat' : 'Info login'}</h3>
      <div class="card" style="width:100%;text-align:left;font-size:14.5px;display:grid;gap:4px"><span class="muted small">${esc(portalBase())}</span><div>Username: <b>${esc(k.username)}</b></div><div>PIN: <b class="pinbox">${esc(k.pin)}</b></div></div>
      <div class="row gap"><a class="btn btn-primary grow" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(t)}">WhatsApp</a><button class="btn btn-outline grow" id="cpLogin">${icon('copy', 'sm')} Salin</button></div></div>`);
    $('#cpLogin', s).onclick = async () => { await A.copyText(t); toast('Tersalin', 'ok'); };
  }

  async function monAction(act, el) {
    switch (act) {
      case 'copy-rules': await A.copyText(C.RULES); toast('Aturan tersalin', 'ok'); break;
      case 'fb-save': saveFbConfig(); break;
      case 'fb-setup': M.setup = true; render(); break;
      case 'fb-cancel': M.setup = false; render(); break;
      case 'ad-mode': M.authMode = M.authMode === 'create' ? 'login' : 'create'; M.err = ''; render(); break;
      case 'ad-logout': monStop(); await C.signOut(); M.kid = null; M.sess = null; break;
      case 'kid-add': kidAddSheet(); break;
      case 'kid-open': M.kid = el.dataset.id; M.sess = null; render(); window.scrollTo({ top: 0 }); break;
      case 'kid-back': M.kid = null; M.sess = null; render(); break;
      case 'sess-open': M.kid = el.dataset.kid; M.sess = el.dataset.id; render(); window.scrollTo({ top: 0 }); break;
      case 'sess-back': M.sess = null; render(); break;
      case 'pin-toggle': M.showPin[el.dataset.id] = !M.showPin[el.dataset.id]; render(); break;
      case 'kid-share': { const k = M.students.find(x => x.id === el.dataset.id); if (k) shareLogin(k); break; }
      case 'kid-toggle': {
        const k = M.students.find(x => x.id === el.dataset.id); if (!k) break;
        const to = k.active === false;
        if (!to && !(await A.confirmSheet({ title: `Nonaktifkan ${k.name}?`, text: 'Anak tidak bisa login sampai diaktifkan lagi. Riwayatnya tetap tersimpan.', ok: 'Nonaktifkan', danger: true }))) break;
        try { await C.updateStudent(k.id, { active: to }); toast(to ? 'Akun diaktifkan' : 'Akun dinonaktifkan', 'ok'); } catch (e) { toast(e.message, 'error'); }
        break;
      }
    }
  }
  root.addEventListener('submit', e => { if (e.target.id === 'adminForm') adminSubmit(e); });

  /* ================= pengaturan ================= */
  function viewSettings() {
    const p = ST.provider, pv = PROVIDERS[p], g = ST.gh;
    return `
    <section class="card sec rise">
      <div class="sec-head"><span class="sec-num">${icon('sparkle')}</span><div><h2>Mesin AI pembuat soal</h2><p>Pilih layanan AI dan masukkan API key milikmu.</p></div></div>
      <div class="stack">
        <div class="provider-cards">${Object.entries(PROVIDERS).map(([k, v]) => `<button data-act="provider" data-v="${k}" class="${k === p ? 'on' : ''}"><b>${v.name}</b><span>${v.by}</span></button>`).join('')}</div>
        <div class="notice"><div><b>Pilihan gratis:</b> <b>Salin-tempel</b> (pakai chat Gemini/ChatGPT/Claude biasa, tanpa API key), <b>OpenRouter</b> (model gratis, daftar tanpa kartu, sekitar 50 permintaan/hari), atau <b>Gemini</b> (kuota gratis harian dari Google AI Studio).</div></div>
        ${pv.manual ? `<div class="notice"><div>Saat menekan <b>Buat soal</b>, CMS menampilkan perintah untuk disalin. Tempel di chat AI gratis, kirim, lalu salin jawabannya kembali ke CMS. Untuk 1–50 soal cukup satu kali salin-tempel.</div></div>` : `
        <div class="grid2">
          <label class="field"><span class="lbl">Model</span><input class="input" list="models" data-s="models.${p}" value="${esc(ST.models[p])}"><datalist id="models">${pv.models.map(m => `<option value="${m}">`).join('')}</datalist><p class="help">Bawaan: ${pv.model}. Ganti jika layanan merilis model baru.</p></label>
          <label class="field"><span class="lbl">API key ${pv.name}</span><div class="row gap"><input class="input" type="password" autocomplete="off" data-s="keys.${p}" id="keyInput" value="${esc(ST.keys[p])}" placeholder="${pv.keyHint}"><button class="btn btn-soft btn-icon" data-act="peek" data-for="keyInput" aria-label="Tampilkan">${icon('eye', 'sm')}</button></div>
            <p class="help"><a href="${pv.keyUrl}" target="_blank" rel="noopener">Dapatkan API key ${pv.name} ↗</a></p></label>
        </div>
        <div class="row gap flexwrap"><button class="btn btn-dark btn-sm" data-act="test-ai">Tes koneksi AI</button><span class="small" id="aiTest"></span></div>`}
        <div class="notice"><div>API key hanya disimpan di browser perangkat ini dan tidak pernah ikut diterbitkan ke portal.</div></div>
      </div>
    </section>

    <section class="card sec rise" style="animation-delay:40ms">
      <div class="sec-head"><span class="sec-num">${icon('globe')}</span><div><h2>Penerbitan ke GitHub Pages</h2><p>Supaya tombol “Terbitkan” langsung memperbarui portal.</p></div></div>
      <div class="stack">
        <div class="grid3">
          <label class="field"><span class="lbl">Pemilik (owner)</span><input class="input" data-s="gh.owner" value="${esc(g.owner)}" autocapitalize="off"></label>
          <label class="field"><span class="lbl">Repo</span><input class="input" data-s="gh.repo" value="${esc(g.repo)}" autocapitalize="off"></label>
          <label class="field"><span class="lbl">Branch</span><input class="input" data-s="gh.branch" value="${esc(g.branch)}" autocapitalize="off"></label>
        </div>
        <label class="field"><span class="lbl">Lokasi file data</span><input class="input" data-s="gh.path" value="${esc(g.path)}" autocapitalize="off"></label>
        <label class="field"><span class="lbl">Token GitHub (fine-grained)</span><div class="row gap"><input class="input" type="password" autocomplete="off" data-s="gh.token" id="ghTok" value="${esc(g.token)}" placeholder="github_pat_…"><button class="btn btn-soft btn-icon" data-act="peek" data-for="ghTok" aria-label="Tampilkan">${icon('eye', 'sm')}</button></div>
          <p class="help">Buat di <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → Settings → Fine-grained tokens ↗</a>. Pilih <b>Only select repositories</b> → repo <b>${esc(g.repo)}</b>, lalu izin <b>Contents: Read and write</b>.</p></label>
        <div class="row gap flexwrap"><button class="btn btn-dark btn-sm" data-act="test-gh">Tes koneksi GitHub</button><span class="small" id="ghTest"></span></div>
        <div class="notice warn"><div>Token disimpan di browser ini saja. Jangan isi token di komputer umum/bersama.</div></div>
      </div>
    </section>

    <section class="card sec">
      <div class="sec-head"><span class="sec-num">${icon('lock')}</span><div><h2>Login siswa & pantauan</h2><p>Firebase: akun anak, sinkron antar perangkat, dan pantauan realtime.</p></div></div>
      ${fbLocal() ? `<div class="notice"><div>Terhubung ke project <b>${esc(fbLocal().projectId)}</b>. Kelola akun anak di tab <button class="link-btn" data-act="tab" data-v="monitor">Pantau</button>.</div></div>
        <div class="row gap" style="margin-top:12px"><button class="btn btn-outline btn-sm" data-act="fb-setup-go">Ubah konfigurasi</button></div>`
        : `<p class="small muted" style="margin-bottom:12px">Belum aktif. Tanpa ini, portal tetap bisa dipakai tanpa login dan riwayat hanya tersimpan di masing-masing perangkat.</p><button class="btn btn-primary btn-sm" data-act="fb-setup-go">Aktifkan</button>`}
    </section>

    <section class="card sec rise" style="animation-delay:80ms">
      <div class="sec-head"><span class="sec-num">${icon('trash')}</span><div><h2>Data di perangkat ini</h2><p>Draf tersimpan otomatis di browser.</p></div></div>
      <div class="row gap flexwrap">
        <button class="btn btn-soft btn-sm" data-act="export-drafts">${icon('download', 'sm')} Cadangkan draf</button>
        <button class="btn btn-ghost btn-sm" data-act="wipe" style="color:var(--rose)">${icon('trash', 'sm')} Hapus semua data lokal</button>
      </div>
    </section>`;
  }

  async function testAI() {
    const out = $('#aiTest');
    if (ST.provider === 'manual') { out.textContent = 'Mode salin-tempel tidak perlu tes koneksi.'; return; } out.innerHTML = '<span class="spinner" style="width:14px;height:14px"></span> Menguji…'; out.style.color = '';
    try {
      const t = await callAI('Jawab hanya dengan JSON valid.', 'Balas persis: {"ok":true}');
      parseJSON(t);
      out.textContent = '✓ Tersambung'; out.style.color = 'var(--mint)';
    } catch (e) { out.textContent = '✗ ' + e.message; out.style.color = 'var(--rose)'; }
  }
  async function testGH() {
    const out = $('#ghTest'); out.innerHTML = '<span class="spinner" style="width:14px;height:14px"></span> Menguji…'; out.style.color = '';
    try {
      const r = await ghFetch('');
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(ghErr(r.status, d.message));
      if (d.permissions && d.permissions.push === false) throw new Error('Token hanya bisa membaca. Ubah izin Contents menjadi "Read and write".');
      const { sha } = await ghRead();
      out.textContent = sha ? '✓ Tersambung — file data ditemukan' : '✓ Tersambung — file data akan dibuat saat terbit pertama';
      out.style.color = 'var(--mint)';
    } catch (e) { out.textContent = '✗ ' + e.message; out.style.color = 'var(--rose)'; }
  }

  /* ================= event ================= */
  function onInput(e) {
    const el = e.target;
    if (el.dataset.s) {
      setP(ST, el.dataset.s, el.value); saveSettings();
      if (el.dataset.s.startsWith('gh.')) U.list = null;
      return;
    }
    if (el.dataset.k) {
      let v = el.value;
      if (el.dataset.type === 'bool') v = el.checked;
      else if (el.dataset.type === 'num') v = v === '' ? 0 : Number(v);
      else if (el.dataset.type === 'int') v = v === '' ? '' : parseInt(v, 10);
      setP(E, el.dataset.k, v); persist();
      if (el.dataset.k === 'spec.count') { const gl = $('#genLabel'); if (gl && !E.questions.length) gl.textContent = `Buat ${A.clamp(+v || 10, 1, 50)} soal otomatis`; }
      if (el.dataset.type === 'bool' && e.type === 'change') render();
      if (el.dataset.k === 'emoji') $$('.emoji-btn').forEach(b => b.classList.toggle('on', b.dataset.v === v));
      return;
    }
    if (el.dataset.tier != null) {
      const t = E.reward.tiers[+el.dataset.tier]; if (!t) return;
      t[el.dataset.tf] = el.dataset.tf === 'min' ? A.clamp(Number(el.value) || 0, 0, 100) : el.value;
      persist(); return;
    }
    const li = el.closest('[data-lid]');
    if (li && el.dataset.lf) {
      const m = lById(li.dataset.lid); if (!m) return;
      const f = el.dataset.lf, v = el.value;
      if (f === 'points') m.points = v.split('\n').map(x => x.trim()).filter(Boolean);
      else if (f.startsWith('ex.')) { m.example = m.example || { question: '', steps: [], answer: '' }; const k = f.slice(3); m.example[k] = k === 'steps' ? v.split('\n').map(x => x.trim()).filter(Boolean) : v; }
      else m[f] = v;
      persist();
      if (f === 'title') { const h = li.querySelector('.li-head b'); if (h) h.textContent = v || '(judul kosong)'; }
      return;
    }
    const fr = el.closest('[data-fid]');
    if (fr && el.dataset.ff) { const c = fById(fr.dataset.fid); if (c) { c[el.dataset.ff] = el.value; persist(); } return; }
    const qi = el.closest('[data-qid]');
    if (qi) {
      const q = qById(qi.dataset.qid); if (!q) return;
      if (el.dataset.opt != null) { q.options[+el.dataset.opt] = el.value; }
      else if (el.dataset.qf === 'answerText') { q.answer = el.value.split(';').map(s => s.trim()).filter(Boolean); }
      else if (el.dataset.qf === 'type') { if (e.type === 'change') { convertType(q, el.value); persist(); refreshQList(); } return; }
      else if (el.dataset.qf) { q[el.dataset.qf] = el.value; }
      persist();
      const p = qi.querySelector('.qi-q'); if (p && el.dataset.qf === 'question') p.innerHTML = el.value ? nl2br(el.value) : '<span class="muted">(pertanyaan kosong)</span>';
    }
  }

  async function onClick(e) {
    const tab = e.target.closest('[data-tab]');
    if (tab) return goTab(tab.dataset.tab);
    const setb = e.target.closest('[data-set]');
    if (setb) {
      let v = setb.dataset.v; if (/^\d+$/.test(v)) v = +v;
      setP(E, setb.dataset.set, v); persist(); render(); return;
    }
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act;
    const qi = el.closest('[data-qid]'); const q = qi ? qById(qi.dataset.qid) : null;
    switch (act) {
      case 'tab': goTab(el.dataset.v); break;
      case 'fb-setup-go': M.setup = true; goTab('monitor'); break;
      case 'copy-rules': case 'fb-save': case 'fb-setup': case 'fb-cancel': case 'ad-mode': case 'ad-logout': case 'kid-add': case 'kid-open': case 'kid-back': case 'sess-open': case 'sess-back': case 'pin-toggle': case 'kid-share': case 'kid-toggle': monAction(act, el); break;
      case 'tpl': {
        const t = TEMPLATES[+el.dataset.i];
        if (E.spec.prompt.trim() && !(await A.confirmSheet({ title: 'Ganti isi kisi-kisi?', text: 'Teks yang sudah ditulis akan diganti template.', ok: 'Ganti' }))) return;
        E.spec.prompt = t.text; persist(); render(); $('[data-k="spec.prompt"]')?.focus(); break;
      }
      case 'step': { const v = A.clamp((parseInt(E.spec.count, 10) || 0) + +el.dataset.d, 1, 50); E.spec.count = v; persist(); const inp = $('[data-k="spec.count"]'); if (inp) inp.value = v; const gl = $('#genLabel'); if (gl && !E.questions.length) gl.textContent = `Buat ${v} soal otomatis`; break; }
      case 'type': {
        const t = el.dataset.v, s = new Set(E.spec.types);
        if (s.has(t)) { if (s.size === 1) { toast('Minimal satu jenis jawaban'); return; } s.delete(t); } else s.add(t);
        E.spec.types = Object.keys(TYPES).filter(k => s.has(k)); persist(); render(); break;
      }
      case 'generate': {
        if (!E.questions.length) return generateAll('replace');
        const s = A.openSheet(`<div class="sheet-center">${mascot('think', 72)}<h3>Sudah ada ${E.questions.length} soal</h3><p class="muted small">Soal baru mau ditambahkan atau mengganti semua soal yang ada?</p>
          <div class="row gap"><button class="btn btn-soft grow" data-m="append">Tambahkan ${A.clamp(+E.spec.count || 10, 1, 50)} soal</button><button class="btn btn-primary grow" data-m="replace">Ganti semua</button></div></div>`);
        s.addEventListener('click', ev => { const b = ev.target.closest('[data-m]'); if (b) { A.closeSheet(); generateAll(b.dataset.m); } });
        break;
      }
      case 'gen-lesson': generateLesson(); break;
      case 'gen-cards': generateCards(); break;
      case 'l-add': { const m = { id: A.uid('m'), title: '', summary: '', points: [], example: null, tip: '', tool: '' }; E.lesson.push(m); U.editL = m.id; persist(); refreshStudy(); setTimeout(() => $(`[data-lid="${m.id}"] [data-lf="title"]`)?.focus(), 40); break; }
      case 'l-edit': { const id = el.closest('[data-lid]').dataset.lid; U.editL = U.editL === id ? null : id; refreshStudy(); break; }
      case 'l-regen': regenSection(el.closest('[data-lid]').dataset.lid); break;
      case 'l-up': { const id = el.closest('[data-lid]').dataset.lid, i = E.lesson.findIndex(x => x.id === id); if (i > 0) { [E.lesson[i - 1], E.lesson[i]] = [E.lesson[i], E.lesson[i - 1]]; persist(); refreshStudy(); } break; }
      case 'l-del': { const id = el.closest('[data-lid]').dataset.lid; E.lesson = E.lesson.filter(x => x.id !== id); persist(); refreshStudy(); toast('Bagian dihapus'); break; }
      case 'fc-add': { const c = { id: A.uid('f'), front: '', back: '', example: '', frontLang: '', backLang: '' }; E.cards.push(c); persist(); refreshStudy(); setTimeout(() => $(`[data-fid="${c.id}"] [data-ff="front"]`)?.focus(), 40); break; }
      case 'fc-del': { const id = el.closest('[data-fid]').dataset.fid; E.cards = E.cards.filter(x => x.id !== id); persist(); refreshStudy(); break; }
      case 'fc-clear': if (await A.confirmSheet({ title: 'Kosongkan semua flashcard?', ok: 'Kosongkan', danger: true, mood: 'sad' })) { E.cards = []; persist(); refreshStudy(); } break;
      case 'fc-step': { const v = A.clamp((parseInt(E.spec.cardCount, 10) || 15) + +el.dataset.d, 5, 40); E.spec.cardCount = v; persist(); const inp = $('[data-k="spec.cardCount"]'); if (inp) inp.value = v; break; }
      case 'q-edit': U.editQ = U.editQ === q.id ? null : q.id; refreshQList(); if (U.editQ) setTimeout(() => $(`[data-qid="${q.id}"] [data-qf="question"]`)?.focus(), 30); break;
      case 'q-regen': regenOne(q.id); break;
      case 'q-up': { const i = E.questions.indexOf(q); if (i > 0) { [E.questions[i - 1], E.questions[i]] = [E.questions[i], E.questions[i - 1]]; persist(); refreshQList(); } break; }
      case 'q-del': E.questions = E.questions.filter(x => x !== q); persist(); refreshQList(); toast('Soal dihapus'); break;
      case 'q-add': { const nq = { id: A.uid('s'), type: E.spec.types[0] || 'pg', question: '', explanation: '', difficulty: 'sedang' }; convertType(nq, nq.type); nq.type = nq.type; if (nq.type === 'pg' || nq.type === 'pgk') { nq.options = Array(+E.spec.optionCount || 4).fill(''); nq.answer = nq.type === 'pg' ? 0 : [0]; } if (nq.type === 'bs') nq.answer = true; if (nq.type === 'isian') nq.answer = []; E.questions.push(nq); U.editQ = nq.id; persist(); refreshQList(); setTimeout(() => { const t = $(`[data-qid="${nq.id}"] [data-qf="question"]`); t?.scrollIntoView({ block: 'center', behavior: 'smooth' }); t?.focus({ preventScroll: true }); }, 40); break; }
      case 'q-clear': if (await A.confirmSheet({ title: 'Kosongkan semua soal?', ok: 'Kosongkan', danger: true, mood: 'sad' })) { E.questions = []; persist(); render(); } break;
      case 'opt-mark': { const i = +el.dataset.i; if (q.type === 'pg') q.answer = i; else { const s = new Set(q.answer || []); s.has(i) ? s.delete(i) : s.add(i); q.answer = [...s].sort((a, b) => a - b); } persist(); refreshQList(); break; }
      case 'opt-add': q.options.push(''); persist(); refreshQList(); setTimeout(() => $(`[data-qid="${q.id}"] [data-opt="${q.options.length - 1}"]`)?.focus(), 30); break;
      case 'opt-del': {
        const i = +el.dataset.i; q.options.splice(i, 1);
        if (q.type === 'pg') q.answer = q.answer === i ? 0 : q.answer > i ? q.answer - 1 : q.answer;
        else q.answer = (q.answer || []).filter(a => a !== i).map(a => a > i ? a - 1 : a);
        persist(); refreshQList(); break;
      }
      case 'bs-set': q.answer = el.dataset.v === '1'; persist(); refreshQList(); break;
      case 'tier-add': E.reward.tiers.push({ min: 0, emoji: '⭐', title: 'Tingkat baru', message: '', code: '' }); persist(); render(); break;
      case 'tier-del': if (E.reward.tiers.length <= 1) return toast('Minimal satu tingkat'); E.reward.tiers.splice(+el.dataset.i, 1); persist(); render(); break;
      case 'emoji': E.emoji = el.dataset.v; persist(); render(); break;
      case 'theme': E.theme = el.dataset.v; persist(); render(); break;
      case 'new':
        if (hasContent(E) && !(await A.confirmSheet({ title: 'Buat latihan baru?', text: 'Latihan sekarang tetap tersimpan di “Kuis saya”.', ok: 'Buat baru' }))) return;
        E = blankQuiz(); U.editQ = null; U.editL = null; LS.del('ancha.cur'); U.tab = 'create'; render(); window.scrollTo({ top: 0 }); break;
      case 'publish': openPublish(); break;
      case 'reload-list': loadList(); break;
      case 'l-edit': case 'l-link': case 'l-toggle': case 'l-dup': case 'l-del': listAction(act, el.closest('[data-id]').dataset.id); break;
      case 'provider': ST.provider = el.dataset.v; saveSettings(); render(); break;
      case 'peek': { const i = $('#' + el.dataset.for); if (i) i.type = i.type === 'password' ? 'text' : 'password'; break; }
      case 'test-ai': testAI(); break;
      case 'test-gh': testGH(); break;
      case 'export-drafts': download('ancha-draf.json', JSON.stringify(drafts(), null, 2)); break;
      case 'wipe':
        if (await A.confirmSheet({ title: 'Hapus semua data lokal?', text: 'Draf, API key, dan token di browser ini akan dihapus. Latihan yang sudah terbit tidak terpengaruh.', ok: 'Hapus semua', danger: true, mood: 'sad' })) {
          ['ancha.drafts', 'ancha.cur', 'ancha.settings'].forEach(LS.del); ST = loadSettings(); E = blankQuiz(); U.list = null; render(); toast('Data lokal dihapus');
        }
        break;
    }
  }

  /* ================= mulai ================= */
  shell();
  root.addEventListener('input', onInput);
  root.addEventListener('change', onInput);
  root.addEventListener('click', onClick);
  root.addEventListener('toggle', e => { const d = e.target.closest && e.target.closest('[data-det]'); if (d && d === e.target) U.open[d.dataset.det] = d.open; }, true);
  window.addEventListener('scroll', () => { const tb = $('.topbar'); if (tb) tb.classList.toggle('scrolled', scrollY > 4); }, { passive: true });
  if (!ST.keys[ST.provider] && !Object.values(drafts()).length) U.tab = 'create';
  render();
})();
