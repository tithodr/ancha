# Ancha · Portal Latihan Soal

Portal belajar & latihan soal untuk HP & tablet. Dari satu kisi-kisi, AI di CMS membuat **ringkasan materi**, **flashcard**, dan **soal latihan**. Siswa belajar berurutan: baca ringkasan → hafalkan flashcard → kerjakan latihan. Ada juga **peraga interaktif** (sudut, luas & keliling, jam & durasi, bilangan prima) dan tombol **dengarkan** (suara browser) untuk materi, kartu, dan soal.

- **Portal siswa:** `https://tithodr.github.io/ancha/`
- **CMS (pembuat soal):** `https://tithodr.github.io/ancha/admin.html`

## Isi folder

```
index.html          ← portal siswa
admin.html          ← CMS
assets/core.js      ← fungsi bersama (penilaian, link, maskot)
assets/app.js       ← logika halaman siswa
assets/admin.js     ← logika CMS + generator AI + penerbitan GitHub
assets/style.css    ← tampilan
data/quizzes.json   ← daftar latihan yang terbit (diisi otomatis oleh CMS)
```

## Pasang di GitHub Pages (sekali saja)

1. Buat repo baru bernama **`ancha`** di akun `tithodr` (Public).
2. Unggah semua isi folder ini ke repo (Add file → Upload files), lalu Commit.
3. Buka **Settings → Pages** → Source: *Deploy from a branch* → Branch: `main` / `(root)` → Save.
4. Tunggu ±1 menit, lalu buka `https://tithodr.github.io/ancha/`.

## Siapkan CMS (sekali per perangkat)

Buka `admin.html` → tab **Pengaturan**.

**1. API key AI** — pilih salah satu: Claude (Anthropic), Gemini (Google), atau ChatGPT (OpenAI).
Tempel API key, lalu klik *Tes koneksi AI*. Nama model bisa diganti kalau layanan merilis model baru.

**2. Token GitHub** (supaya tombol *Terbitkan* langsung memperbarui portal)
1. Buka GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate new token.
2. Repository access: **Only select repositories** → pilih `ancha`.
3. Permissions → Repository → **Contents: Read and write**.
4. Salin token, tempel di CMS, klik *Tes koneksi GitHub*.

> API key dan token **hanya disimpan di browser perangkat itu**, tidak pernah ikut diterbitkan.
> Jangan isi di komputer umum. Kalau perangkat dipakai bersama, gunakan *Hapus semua data lokal* setelah selesai.

## Login siswa & pantauan orang tua (opsional, Firebase)

Tanpa langkah ini portal tetap jalan tanpa login, dan riwayat hanya tersimpan di perangkat masing-masing.
Dengan Firebase:
- anak login dengan **username + PIN** (akun dibuat admin di CMS),
- progres, flashcard, dan riwayat **tersinkron antar perangkat**,
- admin bisa **memantau secara langsung** (sedang mengerjakan soal ke berapa, benar/salah) dan melihat **riwayat lengkap** per anak di tab **Pantau**.

Cara mengaktifkan: buka CMS → **Pantau** (atau Pengaturan → *Login siswa & pantauan* → Aktifkan), lalu ikuti 6 langkah yang tertera
(membuat project Firebase, menyalakan Email/Password, menambah domain, membuat Firestore, menempel aturan keamanan, dan menempel `firebaseConfig`).
Setelah itu buat **akun admin**, lalu **Tambah anak**.

## Alur membuat latihan

1. **Topik & kisi-kisi**: isi mata pelajaran, jenjang, lalu poin kisi-kisi atau prompt bebas.
2. **Format soal**: jumlah soal (1–50), jenis jawaban (Pilihan Ganda, PG Kompleks, Benar/Salah, Isian Singkat; boleh campuran), jumlah pilihan, tingkat kesulitan, bahasa.
3. Klik **Buat soal otomatis**, lalu periksa hasilnya. Tiap soal bisa diedit, dibuat ulang, dipindah, atau dihapus.
4. *(Opsional)* **Skor & waktu**: poin benar/salah, timer per soal/total, bonus cepat, bonus streak, KKM, cek langsung/di akhir, acak soal & pilihan.
4b. *(Opsional)* **Materi & flashcard**: klik *Buat ringkasan otomatis* dan *Buat flashcard otomatis*. Tiap bagian materi bisa diedit, dibuat ulang, atau diberi peraga interaktif.
5. *(Opsional)* **Reward**: lencana per rentang nilai, pesan, kode hadiah, konfeti.
6. *(Opsional)* **Tampilan & masa aktif**: ikon, warna kartu, deskripsi, tanggal berakhir.
7. Klik **Terbitkan** dan pilih caranya:
   - **Terbitkan ke portal**: muncul di daftar + link pendek `?k=…`
   - **Salin link langsung**: tanpa terbit, soal tersimpan di dalam link (cocok untuk kuis sekali pakai)
   - **Coba sebagai siswa**: pratinjau
   - **Unduh quizzes.json**: untuk unggah manual ke folder `data/` kalau tidak memakai token

Draf tersimpan otomatis di perangkat. Tab **Kuis saya** dipakai untuk mengedit, menyalin link, menonaktifkan, menduplikat, atau menghapus latihan.

## Catatan

- Ini situs statis, jadi kunci jawaban ada di file data dan bisa diintip oleh siswa yang paham teknis. Cocok untuk **latihan**, belum untuk ujian resmi.
- Nilai & riwayat siswa disimpan di perangkat masing-masing. Siswa bisa membagikan hasil lewat WhatsApp.
- Biaya AI ditanggung akun API milikmu (dihitung per pemakaian).
