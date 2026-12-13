/* Ancha — lapisan Firebase (login, sinkron, pantauan realtime).
   Dipakai portal siswa & CMS. Aktif hanya jika konfigurasi Firebase tersedia. */
(function () {
  'use strict';
  const SDK = 'https://www.gstatic.com/firebasejs/12.19.0/';
  const STUDENT_DOMAIN = 'siswa.ancha.app';
  let F = null;          // fungsi-fungsi SDK
  let app = null, auth = null, db = null, cfg = null;

  const cleanUser = u => String(u || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const studentEmail = u => `${cleanUser(u)}@${STUDENT_DOMAIN}`;
  const isStudentEmail = e => String(e || '').endsWith('@' + STUDENT_DOMAIN);

  function parseConfig(text) {
    if (!text) return null;
    if (typeof text === 'object') return text.apiKey ? text : (text.firebase && text.firebase.apiKey ? text.firebase : null);
    let t = String(text).trim();
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < a) return null;
    t = t.slice(a, b + 1);
    try { const o = JSON.parse(t); return o.apiKey ? o : (o.firebase || null); } catch (e) { }
    // potongan kode dari Firebase console: { apiKey: "…", authDomain: "…" }
    try {
      const json = t.replace(/\/\/.*$/gm, '').replace(/([{,]\s*)([A-Za-z_][\w]*)\s*:/g, '$1"$2":').replace(/'/g, '"').replace(/,\s*}/g, '}');
      const o = JSON.parse(json); return o.apiKey ? o : null;
    } catch (e) { return null; }
  }

  function friendly(e) {
    const c = (e && (e.code || e.name)) || '';
    const map = {
      'auth/invalid-credential': 'Username/email atau PIN/kata sandi salah.',
      'auth/wrong-password': 'Username/email atau PIN/kata sandi salah.',
      'auth/user-not-found': 'Akun tidak ditemukan.',
      'auth/invalid-email': 'Format username/email tidak valid.',
      'auth/email-already-in-use': 'Username/email ini sudah dipakai.',
      'auth/weak-password': 'PIN/kata sandi minimal 6 karakter.',
      'auth/too-many-requests': 'Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.',
      'auth/network-request-failed': 'Tidak ada koneksi internet.',
      'auth/operation-not-allowed': 'Login Email/Password belum diaktifkan di Firebase (Authentication → Sign-in method).',
      'auth/unauthorized-domain': 'Domain situs ini belum diizinkan. Tambahkan di Firebase → Authentication → Settings → Authorized domains.',
      'auth/configuration-not-found': 'Firebase Authentication belum diaktifkan di project ini.',
      'auth/invalid-api-key': 'Konfigurasi Firebase tidak valid (apiKey salah).',
      'permission-denied': 'Akses ditolak. Pastikan aturan keamanan Firestore sudah dipasang dan akun ini punya izin.',
      'unavailable': 'Server Firebase tidak bisa dihubungi. Cek koneksi internet.',
      'failed-precondition': 'Database Firestore belum dibuat di project ini.',
      'not-found': 'Database Firestore belum dibuat di project ini.'
    };
    return map[c] || (e && e.message ? e.message.replace(/^Firebase:\s*/, '') : 'Terjadi kesalahan.');
  }
  const fail = e => { const err = new Error(friendly(e)); err.code = e && e.code; throw err; };

  // nama aplikasi berbeda untuk portal siswa & CMS supaya sesi login keduanya
  // tidak saling menimpa di browser yang sama
  async function init(config, appName) {
    cfg = parseConfig(config);
    if (!cfg) return false;
    if (F && app) return true;
    const [fa, fu, fs] = await Promise.all([
      import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')
    ]);
    F = { ...fa, ...fu, ...fs };
    app = F.initializeApp(cfg, appName || 'ancha');
    auth = F.getAuth(app);
    db = F.getFirestore(app);
    return true;
  }
  const ready = () => !!db;
  const d = (...p) => F.doc(db, ...p);
  const c = (...p) => F.collection(db, ...p);
  const snapList = s => s.docs.map(x => ({ id: x.id, ...x.data() }));

  /* ---------- auth ---------- */
  function onAuth(cb) { return F.onAuthStateChanged(auth, cb); }
  async function signInStudent(username, pin) {
    try { return (await F.signInWithEmailAndPassword(auth, studentEmail(username), String(pin).trim())).user; } catch (e) { fail(e); }
  }
  async function signInAdmin(email, pw) {
    try { return (await F.signInWithEmailAndPassword(auth, String(email).trim(), pw)).user; } catch (e) { fail(e); }
  }
  const signOut = () => F.signOut(auth);
  const currentUser = () => auth && auth.currentUser;

  async function ownerInfo() {
    try { const s = await F.getDoc(d('meta', 'owner')); return s.exists() ? s.data() : null; } catch (e) { fail(e); }
  }
  async function createOwner(email, pw, name) {
    let user;
    try { user = (await F.createUserWithEmailAndPassword(auth, String(email).trim(), pw)).user; } catch (e) { fail(e); }
    try { await F.setDoc(d('meta', 'owner'), { uid: user.uid, email: user.email, name: name || '', createdMs: Date.now() }); }
    catch (e) { await F.signOut(auth); fail(e); }
    return user;
  }

  /* ---------- siswa ---------- */
  async function getStudent(uid) {
    try { const s = await F.getDoc(d('students', uid)); return s.exists() ? { id: s.id, ...s.data() } : null; } catch (e) { fail(e); }
  }
  let lastTouch = 0;
  async function touch(uid, now, force) {
    const t = Date.now();
    if (!force && t - lastTouch < 8000) return;
    lastTouch = t;
    try { await F.updateDoc(d('students', uid), { lastSeen: t, now: now || null }); } catch (e) { /* abaikan */ }
  }
  async function loadState(uid) {
    try { const s = await F.getDoc(d('students', uid, 'state', 'main')); return s.exists() ? s.data() : {}; } catch (e) { return {}; }
  }
  async function saveState(uid, part) {
    try { await F.setDoc(d('students', uid, 'state', 'main'), { ...part, updatedMs: Date.now() }, { merge: true }); } catch (e) { /* offline: disimpan lokal */ }
  }
  async function startSession(data) {
    try { const r = await F.addDoc(c('sessions'), { ...data, startedMs: Date.now(), updatedMs: Date.now() }); return r.id; } catch (e) { return null; }
  }
  async function updateSession(id, data) {
    if (!id) return;
    try { await F.updateDoc(d('sessions', id), { ...data, updatedMs: Date.now() }); } catch (e) { }
  }
  async function logActivity(data) {
    try { await F.addDoc(c('activity'), { ...data, atMs: Date.now() }); } catch (e) { }
  }
  async function sessionsOf(uid) {
    try { return snapList(await F.getDocs(F.query(c('sessions'), F.where('uid', '==', uid)))).sort((a, b) => (b.updatedMs || 0) - (a.updatedMs || 0)); }
    catch (e) { return []; }
  }

  /* ---------- admin ---------- */
  async function createStudent({ name, username, pin }) {
    const u = cleanUser(username);
    if (u.length < 3) throw new Error('Username minimal 3 huruf/angka.');
    if (!/^\d{6}$/.test(String(pin))) throw new Error('PIN harus 6 angka.');
    // akun dibuat lewat aplikasi kedua supaya admin tetap login
    const sec = F.initializeApp(cfg, 'pembuat-' + Date.now());
    let uid;
    try {
      const a2 = F.getAuth(sec);
      uid = (await F.createUserWithEmailAndPassword(a2, studentEmail(u), String(pin))).user.uid;
      await F.signOut(a2);
    } catch (e) { fail(e); }
    finally { try { await F.deleteApp(sec); } catch (e) { } }
    const data = { name: String(name).trim(), username: u, pin: String(pin), active: true, createdMs: Date.now(), lastSeen: 0, now: null };
    try { await F.setDoc(d('students', uid), data); } catch (e) { fail(e); }
    return { id: uid, ...data };
  }
  async function updateStudent(uid, data) { try { await F.updateDoc(d('students', uid), data); } catch (e) { fail(e); } }
  async function deleteSession(id) { try { await F.deleteDoc(d('sessions', id)); } catch (e) { fail(e); } }
  function watchStudents(cb, onErr) {
    return F.onSnapshot(c('students'), s => cb(snapList(s)), e => onErr && onErr(new Error(friendly(e))));
  }
  function watchSessions(cb, n = 150, onErr) {
    return F.onSnapshot(F.query(c('sessions'), F.orderBy('updatedMs', 'desc'), F.limit(n)), s => cb(snapList(s)), e => onErr && onErr(new Error(friendly(e))));
  }
  function watchActivity(cb, n = 150, onErr) {
    return F.onSnapshot(F.query(c('activity'), F.orderBy('atMs', 'desc'), F.limit(n)), s => cb(snapList(s)), e => onErr && onErr(new Error(friendly(e))));
  }
  const stateOf = uid => loadState(uid);

  /* ---------- aturan keamanan (ditempel di Firebase console) ---------- */
  const RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {
    function signedIn() { return request.auth != null; }
    function ownerDoc() { return /databases/$(db)/documents/meta/owner; }
    function isOwner() { return signedIn() && exists(ownerDoc()) && get(ownerDoc()).data.uid == request.auth.uid; }
    function studentDoc() { return /databases/$(db)/documents/students/$(request.auth.uid); }
    function isStudent() { return signedIn() && exists(studentDoc()) && get(studentDoc()).data.active == true; }

    match /meta/owner {
      allow read: if signedIn();
      allow create: if signedIn() && !exists(ownerDoc()) && request.resource.data.uid == request.auth.uid;
      allow update, delete: if false;
    }
    match /students/{uid} {
      allow read: if isOwner() || (signedIn() && request.auth.uid == uid);
      allow create, delete: if isOwner();
      allow update: if isOwner() || (isStudent() && request.auth.uid == uid
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['lastSeen', 'now']));
      match /state/{docId} {
        allow read: if isOwner() || (signedIn() && request.auth.uid == uid);
        allow write: if isStudent() && request.auth.uid == uid;
      }
    }
    match /sessions/{sid} {
      allow read: if isOwner() || (signedIn() && resource.data.uid == request.auth.uid);
      allow create: if isStudent() && request.resource.data.uid == request.auth.uid;
      allow update: if isStudent() && resource.data.uid == request.auth.uid && request.resource.data.uid == request.auth.uid;
      allow delete: if isOwner();
    }
    match /activity/{aid} {
      allow read: if isOwner() || (signedIn() && resource.data.uid == request.auth.uid);
      allow create: if isStudent() && request.resource.data.uid == request.auth.uid;
      allow delete: if isOwner();
    }
  }
}`;

  async function loadSiteConfig() {
    try {
      const r = await fetch('data/config.json?v=' + Date.now(), { cache: 'no-store' });
      if (r.ok) { const j = await r.json(); const f = parseConfig(j); if (f) return f; }
    } catch (e) { }
    return null;
  }

  window.AnchaCloud = {
    init, ready, parseConfig, loadSiteConfig, friendly, cleanUser, isStudentEmail, RULES,
    onAuth, signInStudent, signInAdmin, signOut, currentUser, ownerInfo, createOwner,
    getStudent, touch, loadState, saveState, startSession, updateSession, logActivity, sessionsOf,
    createStudent, updateStudent, deleteSession, watchStudents, watchSessions, watchActivity, stateOf,
    get config() { return cfg; }
  };
})();
