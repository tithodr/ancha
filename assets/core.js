/* Ancha — shared helpers (dipakai halaman siswa & CMS) */
(function () {
  'use strict';

  /* ---------- util dasar ---------- */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage penuh / mode privat */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } }
  };
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nl2br = s => esc(s).replace(/\n/g, '<br>');
  const uid = (p = '') => p + Math.random().toString(36).slice(2, 7) + Date.now().toString(36).slice(-3);
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const clone = o => JSON.parse(JSON.stringify(o));
  const shuffle = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const LETTERS = 'ABCDEFGH';

  /* ---------- konstanta ---------- */
  const TYPES = {
    pg: { label: 'Pilihan Ganda', short: 'PG', hint: 'Pilih satu jawaban' },
    pgk: { label: 'PG Kompleks', short: 'PGK', hint: 'Pilih semua jawaban yang benar' },
    bs: { label: 'Benar / Salah', short: 'B/S', hint: 'Benar atau salah?' },
    isian: { label: 'Isian Singkat', short: 'Isian', hint: 'Ketik jawabanmu' }
  };
  const THEMES = ['lavender', 'peach', 'mint', 'sky', 'lemon', 'rose'];
  const LEVELS = ['SD Kelas 1–3', 'SD Kelas 4–6', 'SMP', 'SMA/SMK', 'Perguruan Tinggi', 'Umum / Karyawan'];
  const DIFFS = { mudah: 'Mudah', sedang: 'Sedang', sulit: 'Sulit', campuran: 'Campuran' };

  const DEFAULT_SCORING = {
    pointsCorrect: 10, pointsWrong: 0,
    timerMode: 'none', timerPerQuestion: 30, timerTotal: 10,
    speedBonus: false, speedBonusMax: 5,
    streakBonus: false, streakBonusPoints: 2,
    passingScore: 70, feedback: 'instant',
    shuffleQuestions: true, shuffleOptions: true, showExplanation: true
  };
  const DEFAULT_REWARD = {
    enabled: true, confetti: true,
    tiers: [
      { min: 90, emoji: '🏆', title: 'Luar biasa!', message: 'Kamu benar-benar menguasai materi ini.', code: '' },
      { min: 75, emoji: '🌟', title: 'Hebat!', message: 'Sedikit lagi menuju sempurna.', code: '' },
      { min: 50, emoji: '🌱', title: 'Terus tumbuh', message: 'Pelajari lagi soal yang masih salah, ya.', code: '' },
      { min: 0, emoji: '💪', title: 'Ayo coba lagi', message: 'Setiap latihan bikin kamu makin kuat.', code: '' }
    ]
  };

  /* ---------- normalisasi data ---------- */
  const stripPrefix = s => String(s ?? '').replace(/^\s*(?:[A-Ha-h]|\d{1,2})[.)]\s+/, '').trim();
  function toIndex(v, opts) {
    if (typeof v === 'number' && Number.isInteger(v)) return v;
    if (typeof v === 'string') {
      const t = v.trim();
      if (/^\d+$/.test(t)) return parseInt(t, 10);
      if (/^[A-Ha-h]$/.test(t)) return LETTERS.indexOf(t.toUpperCase());
      const i = opts.findIndex(o => o.trim().toLowerCase() === stripPrefix(t).toLowerCase());
      if (i >= 0) return i;
    }
    return -1;
  }
  const TYPE_ALIAS = {
    pg: 'pg', multiple_choice: 'pg', mc: 'pg', pilihan_ganda: 'pg',
    pgk: 'pgk', multiple_select: 'pgk', multiple_answer: 'pgk', checkbox: 'pgk', pg_kompleks: 'pgk',
    bs: 'bs', true_false: 'bs', tf: 'bs', benar_salah: 'bs',
    isian: 'isian', short_answer: 'isian', short: 'isian', isian_singkat: 'isian', fill: 'isian'
  };

  function normalizeQuestion(raw) {
    if (!raw || typeof raw !== 'object') return null;
    let type = TYPE_ALIAS[String(raw.type || '').toLowerCase().trim().replace(/[\s/-]+/g, '_')] || '';
    const question = String(raw.question ?? raw.soal ?? raw.text ?? '').trim();
    if (!question) return null;
    const options = Array.isArray(raw.options) ? raw.options.map(stripPrefix).filter(o => o !== '') : [];
    if (!type) type = options.length ? (Array.isArray(raw.answer) ? 'pgk' : 'pg') : (typeof raw.answer === 'boolean' ? 'bs' : 'isian');
    const base = {
      id: raw.id || uid('s'), type, question,
      explanation: String(raw.explanation ?? raw.pembahasan ?? '').trim(),
      difficulty: ['mudah', 'sedang', 'sulit'].includes(raw.difficulty) ? raw.difficulty : 'sedang'
    };
    if (type === 'pg') {
      if (options.length < 2) return null;
      const a = toIndex(raw.answer, options);
      if (a < 0 || a >= options.length) return null;
      return { ...base, options, answer: a };
    }
    if (type === 'pgk') {
      if (options.length < 2) return null;
      const arr = Array.isArray(raw.answer) ? raw.answer : String(raw.answer ?? '').split(/[,;]/);
      const idx = [...new Set(arr.map(v => toIndex(typeof v === 'string' ? v.trim() : v, options)))].filter(i => i >= 0 && i < options.length).sort((a, b) => a - b);
      if (!idx.length) return null;
      return { ...base, options, answer: idx };
    }
    if (type === 'bs') {
      let a = raw.answer;
      if (typeof a === 'string') {
        const t = a.trim().toLowerCase();
        a = ['true', 'benar', 'b', 'ya', 'betul', '1'].includes(t) ? true : ['false', 'salah', 's', 'tidak', '0'].includes(t) ? false : null;
      } else if (typeof a === 'number') a = a !== 0;
      if (typeof a !== 'boolean') return null;
      return { ...base, answer: a };
    }
    if (type === 'isian') {
      const arr0 = Array.isArray(raw.answer) ? raw.answer : String(raw.answer ?? '').split(/[;|]/);
      const arr = [...new Set(arr0.map(x => String(x).trim()).filter(Boolean))];
      if (!arr.length) return null;
      return { ...base, answer: arr };
    }
    return null;
  }

  function normalizeReward(r) {
    const out = { ...clone(DEFAULT_REWARD), ...(r || {}) };
    if (!Array.isArray(out.tiers) || !out.tiers.length) out.tiers = clone(DEFAULT_REWARD.tiers);
    out.tiers = out.tiers.map(t => ({ min: clamp(Number(t.min) || 0, 0, 100), emoji: t.emoji || '⭐', title: t.title || '', message: t.message || '', code: t.code || '' }))
      .sort((a, b) => b.min - a.min);
    return out;
  }

  /* ---------- materi & flashcard ---------- */
  const TOOLS = {
    sudut: { name: 'Sudut', emoji: '📐', desc: 'Putar garis dan lihat jenis sudutnya' },
    luas: { name: 'Luas & keliling', emoji: '🟨', desc: 'Ubah panjang & lebar persegi panjang' },
    jam: { name: 'Jam & durasi', emoji: '⏰', desc: 'Hitung lama waktu dari jam ke jam' },
    prima: { name: 'Bilangan prima', emoji: '🔢', desc: 'Cari prima, komposit, dan faktor' }
  };
  const TOOL_ALIAS = { sudut: 'sudut', angle: 'sudut', angles: 'sudut', luas: 'luas', area: 'luas', keliling: 'luas', perimeter: 'luas', jam: 'jam', time: 'jam', waktu: 'jam', clock: 'jam', durasi: 'jam', prima: 'prima', prime: 'prima', faktor: 'prima', factors: 'prima' };
  const strList = v => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map(x => String(x ?? '').replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);
  function normalizeSection(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title ?? raw.judul ?? '').trim();
    const points = strList(raw.points ?? raw.poin ?? raw.key_points);
    const summary = String(raw.summary ?? raw.ringkasan ?? '').trim();
    if (!title || (!points.length && !summary)) return null;
    const ex = raw.example ?? raw.contoh;
    let example = null;
    if (ex && typeof ex === 'object') {
      const q = String(ex.question ?? ex.soal ?? '').trim();
      if (q) example = { question: q, steps: strList(ex.steps ?? ex.langkah), answer: String(ex.answer ?? ex.jawaban ?? '').trim() };
    }
    const tool = TOOL_ALIAS[String(raw.tool ?? raw.peraga ?? '').toLowerCase().trim()] || '';
    return { id: raw.id || uid('m'), title, summary, points, example, tip: String(raw.tip ?? raw.jebakan ?? '').trim(), tool };
  }
  function normalizeCard(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const front = String(raw.front ?? raw.depan ?? raw.term ?? '').trim();
    const back = String(raw.back ?? raw.belakang ?? raw.definition ?? '').trim();
    if (!front || !back) return null;
    const lg = v => (String(v || '').toLowerCase().startsWith('en') ? 'en' : String(v || '').toLowerCase().startsWith('id') ? 'id' : '');
    return { id: raw.id || uid('f'), front, back, example: String(raw.example ?? raw.contoh ?? '').trim(), frontLang: lg(raw.frontLang ?? raw.lang_front), backLang: lg(raw.backLang ?? raw.lang_back) };
  }
  const normalizeLesson = arr => (Array.isArray(arr) ? arr : (arr && arr.sections) || []).map(normalizeSection).filter(Boolean);
  const normalizeCards = arr => (Array.isArray(arr) ? arr : []).map(normalizeCard).filter(Boolean);

  function normalizeQuiz(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const questions = (raw.questions || []).map(normalizeQuestion).filter(Boolean);
    return {
      ...raw,
      id: raw.id || uid('k'),
      title: String(raw.title || 'Kuis tanpa judul'),
      subject: raw.subject || '', level: raw.level || '', description: raw.description || '',
      emoji: raw.emoji || '📘', theme: THEMES.includes(raw.theme) ? raw.theme : 'lavender',
      active: raw.active !== false, expiresAt: raw.expiresAt || '',
      scoring: { ...DEFAULT_SCORING, ...(raw.scoring || {}) },
      reward: normalizeReward(raw.reward),
      lesson: normalizeLesson(raw.lesson),
      cards: normalizeCards(raw.cards),
      questions
    };
  }

  const isExpired = q => !!q.expiresAt && new Date(q.expiresAt + 'T23:59:59') < new Date();
  const hasContentQ = q => q.questions.length > 0 || (q.lesson || []).length > 0 || (q.cards || []).length > 0;
  const isActive = q => q.active !== false && hasContentQ(q) && !isExpired(q);

  /* ---------- suara (Web Speech, gratis di browser) ---------- */
  const canSpeak = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  let speakingBtn = null;
  function speak(text, lang, btn) {
    if (!canSpeak()) { toast('Perangkat ini belum mendukung suara'); return; }
    const synth = window.speechSynthesis;
    const wasMe = speakingBtn && speakingBtn === btn && synth.speaking;
    synth.cancel();
    if (speakingBtn) speakingBtn.classList.remove('talking');
    speakingBtn = null;
    if (wasMe) return;
    const u = new SpeechSynthesisUtterance(String(text).replace(/_{2,}/g, ' blank ').replace(/\s+/g, ' ').trim());
    u.lang = lang === 'en' ? 'en-US' : 'id-ID';
    const pre = u.lang.slice(0, 2);
    const voices = synth.getVoices();
    const v = voices.find(x => x.lang && x.lang.replace('_', '-') === u.lang) || voices.find(x => x.lang && x.lang.toLowerCase().startsWith(pre));
    if (v) u.voice = v;
    u.rate = lang === 'en' ? .9 : 1;
    if (btn) { btn.classList.add('talking'); speakingBtn = btn; u.onend = u.onerror = () => { btn.classList.remove('talking'); if (speakingBtn === btn) speakingBtn = null; }; }
    synth.speak(u);
  }
  const stopSpeak = () => { if (canSpeak()) window.speechSynthesis.cancel(); if (speakingBtn) speakingBtn.classList.remove('talking'); speakingBtn = null; };

  /* ---------- pemeriksaan jawaban ---------- */
  function parseNum(s) {
    let t = String(s).trim().replace(/\s/g, '');
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else t = t.replace(',', '.');
    return /^-?\d+(\.\d+)?$/.test(t) ? parseFloat(t) : null;
  }
  const normText = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  function matchText(given, accepted) {
    const gn = parseNum(given);
    const g = normText(given);
    if (!g) return false;
    return accepted.some(acc => {
      const an = parseNum(acc);
      if (gn !== null && an !== null) return Math.abs(gn - an) < 1e-9;
      const a = normText(acc);
      if (g === a) return true;
      const tol = a.length >= 10 ? 2 : a.length >= 5 ? 1 : 0;
      return tol > 0 && lev(g, a) <= tol;
    });
  }
  function checkAnswer(q, resp) {
    if (resp == null) return false;
    if (q.type === 'pg') return resp === q.answer;
    if (q.type === 'bs') return resp === q.answer;
    if (q.type === 'pgk') { const r = [...resp].sort((a, b) => a - b); return r.length === q.answer.length && r.every((v, i) => v === q.answer[i]); }
    if (q.type === 'isian') return matchText(resp, q.answer);
    return false;
  }
  function describe(q, val) {
    if (val == null || (Array.isArray(val) && !val.length) || val === '') return '—';
    if (q.type === 'pg') return `${LETTERS[val]}. ${q.options[val] ?? ''}`;
    if (q.type === 'pgk') return [...val].sort((a, b) => a - b).map(i => `${LETTERS[i]}. ${q.options[i]}`).join(' · ');
    if (q.type === 'bs') return val ? 'Benar' : 'Salah';
    if (q.type === 'isian') return Array.isArray(val) ? val[0] : String(val);
    return String(val);
  }

  /* ---------- base64 & link langsung ---------- */
  function bytesToB64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
  function b64ToBytes(b64) { const bin = atob(b64); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  const utf8ToB64 = str => bytesToB64(new TextEncoder().encode(str));
  const b64ToUtf8 = b64 => new TextDecoder().decode(b64ToBytes(b64.replace(/\s/g, '')));
  const toUrl = b64 => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromUrl = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return s; };

  async function packQuiz(quiz) {
    const data = new TextEncoder().encode(JSON.stringify(quiz));
    if (window.CompressionStream) {
      try {
        const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        const buf = new Uint8Array(await new Response(stream).arrayBuffer());
        return 'z' + toUrl(bytesToB64(buf));
      } catch (e) { /* fallback di bawah */ }
    }
    return 'j' + toUrl(bytesToB64(data));
  }
  async function unpackQuiz(s) {
    let bytes = b64ToBytes(fromUrl(s.slice(1)));
    if (s[0] === 'z') {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  /* ---------- format ---------- */
  const fmtClock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const fmtDur = sec => { sec = Math.round(sec); const m = Math.floor(sec / 60), s = sec % 60; return m ? `${m} mnt ${s} dtk` : `${s} dtk`; };
  const fmtDate = d => { try { return new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return d; } };
  function timerLabel(sc) {
    if (sc.timerMode === 'perQuestion') return `${sc.timerPerQuestion} dtk/soal`;
    if (sc.timerMode === 'total') return `${sc.timerTotal} menit`;
    return 'Tanpa batas waktu';
  }

  /* ---------- maskot (karakter orisinal "Ancha") ---------- */
  let mid = 0;
  function mascot(mood = 'happy', size = 80) {
    const id = 'mg' + (++mid);
    const ink = '#2A2440';
    let eyes, mouth, extra = '';
    switch (mood) {
      case 'cheer':
        eyes = `<path d="M33 55 q5 -6 10 0" stroke="${ink}" stroke-width="3.2" fill="none" stroke-linecap="round"/><path d="M57 55 q5 -6 10 0" stroke="${ink}" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
        mouth = `<path d="M42 64 q8 11 16 0 z" fill="${ink}"/><path d="M46 68 q4 3 8 0" fill="#FF8A8A"/>`;
        extra = `<path d="M14 30 l3 -7 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3z" fill="#F5B93A"/><path d="M82 22 l2 -5 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2z" fill="#6E5BEF"/>`;
        break;
      case 'think':
        eyes = `<circle cx="39" cy="55" r="4.6" fill="${ink}"/><circle cx="63" cy="55" r="4.6" fill="${ink}"/><circle cx="40.6" cy="53.2" r="1.6" fill="#fff"/><circle cx="64.6" cy="53.2" r="1.6" fill="#fff"/>`;
        mouth = `<path d="M46 68 q5 -3 9 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
        extra = `<circle cx="84" cy="30" r="3" fill="#C9C1EE"/><circle cx="90" cy="20" r="4.5" fill="#C9C1EE"/>`;
        break;
      case 'sad':
        eyes = `<circle cx="38" cy="57" r="4.4" fill="${ink}"/><circle cx="62" cy="57" r="4.4" fill="${ink}"/><path d="M33 49 l9 2" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/><path d="M67 49 l-9 2" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/>`;
        mouth = `<path d="M45 70 q5 -5 10 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
        break;
      case 'wow':
        eyes = `<circle cx="38" cy="55" r="5.2" fill="${ink}"/><circle cx="62" cy="55" r="5.2" fill="${ink}"/><circle cx="39.8" cy="53" r="1.8" fill="#fff"/><circle cx="63.8" cy="53" r="1.8" fill="#fff"/>`;
        mouth = `<ellipse cx="50" cy="68" rx="4.2" ry="5" fill="${ink}"/>`;
        break;
      default:
        eyes = `<circle cx="38" cy="56" r="4.6" fill="${ink}"/><circle cx="62" cy="56" r="4.6" fill="${ink}"/><circle cx="39.6" cy="54.2" r="1.6" fill="#fff"/><circle cx="63.6" cy="54.2" r="1.6" fill="#fff"/>`;
        mouth = `<path d="M44 65 q6 7 12 0" stroke="${ink}" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
    }
    return `<svg class="mascot" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
      <defs><radialGradient id="${id}" cx="36%" cy="30%" r="80%"><stop offset="0" stop-color="#FFE1D3"/><stop offset=".6" stop-color="#FFB79F"/><stop offset="1" stop-color="#FF9A82"/></radialGradient></defs>
      <ellipse cx="50" cy="93" rx="27" ry="4" fill="${ink}" opacity=".07"/>
      <path d="M50 25 C50 18 47 13 41 11 C40 18 44 23 50 25Z" fill="#46C89A"/>
      <path d="M50 25 C51 16 56 10 64 9 C64 17 58 23 50 25Z" fill="#2FB384"/>
      <path d="M50 24 C77 24 89 43 89 61 C89 79 73 89 50 89 C27 89 11 79 11 61 C11 43 23 24 50 24Z" fill="url(#${id})"/>
      <ellipse cx="34" cy="38" rx="9" ry="5" fill="#fff" opacity=".35" transform="rotate(-25 34 38)"/>
      <ellipse cx="28" cy="66" rx="6.5" ry="3.8" fill="#FF6F86" opacity=".35"/>
      <ellipse cx="72" cy="66" rx="6.5" ry="3.8" fill="#FF6F86" opacity=".35"/>
      ${eyes}${mouth}${extra}
    </svg>`;
  }

  /* ---------- UI kecil: toast, sheet, confetti, clipboard ---------- */
  let toastTimer;
  function toast(msg, kind = '') {
    let el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.className = 'toast show ' + kind;
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast ' + kind; }, 2800);
  }

  function openSheet(html, opts = {}) {
    closeSheet();
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet-backdrop" data-close></div><div class="sheet ${opts.cls || ''}" role="dialog" aria-modal="true"><div class="sheet-handle"></div>${html}</div>`;
    document.body.appendChild(wrap);
    document.body.classList.add('no-scroll');
    requestAnimationFrame(() => wrap.classList.add('open'));
    wrap.addEventListener('click', e => { if (e.target.closest('[data-close]')) { closeSheet(); opts.onClose && opts.onClose(); } });
    return wrap.querySelector('.sheet');
  }
  function closeSheet() {
    $$('.sheet-wrap').forEach(w => { w.classList.remove('open'); setTimeout(() => w.remove(), 220); });
    document.body.classList.remove('no-scroll');
  }
  function confirmSheet({ title, text, ok = 'Ya', cancel = 'Batal', danger = false, mood = 'think' }) {
    return new Promise(res => {
      const s = openSheet(`<div class="sheet-center">${mascot(mood, 72)}<h3>${esc(title)}</h3>${text ? `<p class="muted">${esc(text)}</p>` : ''}
        <div class="row gap"><button class="btn btn-soft grow" data-v="0">${esc(cancel)}</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'} grow" data-v="1">${esc(ok)}</button></div></div>`, { onClose: () => res(false) });
      s.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { closeSheet(); res(b.dataset.v === '1'); } });
    });
  }

  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (er) { }
      ta.remove(); return ok;
    }
  }

  function confetti(duration = 2600) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.createElement('canvas');
    c.className = 'confetti';
    document.body.appendChild(c);
    const ctx = c.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = innerWidth, H = innerHeight;
    c.width = W * dpr; c.height = H * dpr; ctx.scale(dpr, dpr);
    const colors = ['#6E5BEF', '#FF9A82', '#22B07D', '#F5B93A', '#4BA3E8', '#E8546A'];
    const parts = Array.from({ length: Math.min(160, Math.round(W / 4)) }, () => ({
      x: W / 2 + (Math.random() - .5) * W * .3, y: H * .35,
      vx: (Math.random() - .5) * 12, vy: -Math.random() * 13 - 4,
      w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - .5) * .3,
      c: colors[Math.floor(Math.random() * colors.length)], round: Math.random() < .3
    }));
    const t0 = performance.now();
    (function frame(t) {
      const el = t - t0;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = el > duration - 600 ? Math.max(0, (duration - el) / 600) : 1;
      parts.forEach(p => {
        p.vy += .32; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c;
        if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2.4, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * .6);
        ctx.restore();
      });
      if (el < duration) requestAnimationFrame(frame); else c.remove();
    })(t0);
  }

  /* ---------- ikon garis ---------- */
  const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="M16 6l-4-4-4 4M12 2v14"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
    home: '<path d="M3 11 12 3l9 8"/><path d="M5 10v10h14V10"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    up: '<path d="m18 15-6-6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
    power: '<path d="M18.4 6.6a9 9 0 1 1-12.8 0"/><path d="M12 2v10"/>',
    dup: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11"/>',
    shapes: '<path d="M8.5 3 3 12h11z"/><rect x="13" y="13" width="8" height="8" rx="1.5"/><circle cx="7.5" cy="17.5" r="3.5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    menu: '<path d="M4 7h16M8 12h12M4 17h16"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5Z"/>',
    cards: '<rect x="3" y="6" width="13" height="15" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v13"/>',
    pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z"/>',
    flame: '<path d="M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-5 5-5 8-1-1-2-2-2-4-2 2-3 5-3 8 0 4 4 7 8 7Z"/>'
  };
  const icon = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

  window.Ancha = {
    icon, LS, $, $$, esc, nl2br, uid, clamp, clone, shuffle, LETTERS,
    TYPES, THEMES, LEVELS, DIFFS, DEFAULT_SCORING, DEFAULT_REWARD,
    normalizeQuestion, normalizeQuiz, normalizeReward, isActive, isExpired,
    checkAnswer, describe, matchText,
    TOOLS, normalizeLesson, normalizeCards, normalizeSection, normalizeCard, hasContentQ, speak, stopSpeak, canSpeak,
    utf8ToB64, b64ToUtf8, packQuiz, unpackQuiz,
    fmtClock, fmtDur, fmtDate, timerLabel,
    mascot, toast, openSheet, closeSheet, confirmSheet, copyText, confetti
  };
})();
