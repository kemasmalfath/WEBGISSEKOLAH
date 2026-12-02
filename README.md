# WebGIS Analisis Keterjangkauan Zonasi & Prioritas Pembangunan USB SMA Negeri Kota Bandar Lampung

Aplikasi **WebGIS Full-Stack** berbasis **Node.js + Express + PostgreSQL + Leaflet.js + Turf.js** untuk menganalisis keterjangkauan zonasi (`radius 2.000 meter`) 17 SMA Negeri eksisting di Kota Bandar Lampung serta menentukan kecamatan prioritas pembangunan **Unit Sekolah Baru (USB) SMA Negeri**.

Seluruh data spasial (20 poligon kecamatan, 17 titik SMAN, jaringan jalan utama, dan data runtun waktu penduduk 2020–2024) disimpan di **PostgreSQL**, diakses melalui REST API (`/api/*`), dan mendukung operasi **CRUD (Tambah, Ubah, Hapus)** serta **analisis/query spasial real-time** langsung dari antarmuka web.

---

## 🌐 Link Hosting Publik
- **Live Demo (Vercel / Render):** `https://<isi-domain-vercel-atau-render-anda>.vercel.app` *(Isi setelah deploy dari GitHub)*
- **Status Database:** PostgreSQL (`Supabase` / `Neon`)

---

## ✨ Fitur Utama (Sesuai Aspek Penilaian SIG)

### 1. Fungsi SIG & Visualisasi Kartografi (P2–P5)
- **Peta Dasar & Layer Interaktif:** Pilihan basemap (*Esri World Light Gray*, *OpenStreetMap*, *Esri World Imagery*), toggle layer titik SMAN, buffer zonasi 2 km dinamis, dan jaringan jalan utama, lengkap dengan legenda adaptif dan popup detail.
- **Mode P2 (Nominal — Korokromatik):** Status ketersediaan sekolah (`Memiliki SMAN` vs `Blank Spot 0 SMAN`).
- **Mode P3 (Rasio Absolut — Simbol Proporsional):** Jumlah penduduk per kecamatan dengan ukuran lingkaran bergradasi.
- **Mode P4 (Ordinal — Koroplet Sequential):** Peringkat prioritas pembangunan USB SMAN hasil skor berbobot (`40% Blank Spot + 30% Kepadatan + 30% Ketiadaan SMAN`) yang otomatis menghitung ulang saat titik SMAN diubah di database.
- **Mode P5 (Rasio Relatif — Peta Dinamis Runtun Waktu):** Kepadatan penduduk (`jiwa/km²`) dengan **Time Slider** interaktif (2020–2024+), tombol *Putar Tren*, dan grafik tren per kecamatan.

### 2. Data Dinamis PostgreSQL (CRUD Lengkap via Web)
- **CRUD Titik SMA Negeri (`/api/schools`):**
  - **Tambah:** Klik langsung di peta atau form manual untuk menambah SMAN eksisting maupun rencana USB baru.
  - **Ubah:** Edit nama sekolah, NPSN, alamat, status, radius zonasi, dan koordinat melalui popup marker atau tabel manajemen data.
  - **Hapus:** Hapus titik sekolah dari database dan lihat cakupan zonasi serta skor prioritas kecamatan ikut berubah secara instan.
- **CRUD Data Penduduk Dinamis P5 (`/api/periods`):**
  - Tambah periode tahun baru (misal `2025`), ubah angka penduduk kecamatan pada tahun tertentu, dan hapus periode uji coba langsung ke tabel `penduduk_tahunan`.

### 3. Analisis & Query Spasial Real-Time (`/api/spatial/radius` & `api/spatial.js`)
- **Query Spasial SQL Haversine (`hitung_jarak_meter`):** Klik tombol **Cek Radius di Peta** lalu klik lokasi mana saja untuk menghitung jarak meter ke semua SMAN, menentukan SMAN terdekat, status `Terjangkau Zonasi` vs `Blank Spot`, dan daftar SMAN di dalam radius `1.000 / 2.000 / 3.000 m`.
- **Point-in-Polygon Otomatis (`turf.booleanPointInPolygon`):** Setiap titik SMAN baru/edit otomatis dideteksi berada di poligon kecamatan mana dan memperbarui jumlah SMAN kecamatan terkait.
- **Dynamic Buffer Union & Intersection (`turf.buffer`, `turf.union`, `turf.intersect`):** Menghitung ulang luas cakupan 2 km (`luas_zon_km2`) dan `% blank spot` di setiap kecamatan secara langsung dari data PostgreSQL.

---

## 🗺️ Data Spasial & Sumber Resmi
- **Sistem Koordinat WebGIS:** WGS 84 Geografis (`EPSG:4326`), pemrosesan jarak/luas awal pada `EPSG:32748` (UTM Zone 48S).
- **Sumber Data:**
  1. Batas Administrasi 20 Kecamatan & Jaringan Jalan Utama: Peta RBI Skala 1:50.000 — **Badan Informasi Geospasial (BIG)**.
  2. Data 17 SMA Negeri Eksisting & NPSN: **Pusdatin Kemendikdasmen** + digitasi mandiri koordinat sekolah pada citra satelit.
  3. Data Penduduk Runtun Waktu 2020–2024 & Murid SMP: **BPS Kota Bandar Lampung** (*Bandar Lampung Dalam Angka*).

---

## 📁 Struktur Folder Proyek

```text
webgis_zonasi_sman/
├── api/
│   ├── db.js                  # Pool koneksi PostgreSQL (Supabase / Neon / Lokal)
│   ├── spatial.js             # Point-in-Polygon, Buffer Union, Intersection, & Skor Prioritas
│   └── index.js               # REST API Express (GET/POST/PUT/DELETE + spatial radius)
├── database/
│   ├── schema_and_data.sql    # File SQL lengkap (DDL tabel + fungsi Haversine + data awal)
│   ├── build_sql.js           # Generator SQL dari GeoJSON hasil olah QGIS
│   └── seed.js                # Runner Node.js untuk mengimpor schema_and_data.sql
├── public/
│   ├── index.html             # Antarmuka WebGIS & modal form CRUD
│   ├── css/style.css          # Layout 3 kolom responsif & komponen UI
│   ├── js/app.js              # Logika Leaflet.js, mode P2-P5, & komunikasi REST API
│   ├── lib/leaflet/           # Pustaka Leaflet.js lokal
│   └── assets/                # Preview gambar peta hasil layout QGIS
├── .env.example               # Template konfigurasi DATABASE_URL
├── package.json               # Daftar dependensi Node.js
├── server.js                  # Entrypoint server lokal / Render.com
├── vercel.json                # Konfigurasi routing Vercel Serverless
└── README.md                  # Dokumentasi proyek
```

---

## 🚀 Cara Instalasi & Deploy

### A. Menyiapkan Database PostgreSQL (Supabase / Neon Gratis)
1. Buat project gratis di [Supabase](https://supabase.com) atau [Neon](https://neon.tech).
2. Buka menu **SQL Editor**, salin seluruh isi file [`database/schema_and_data.sql`](database/schema_and_data.sql), lalu klik **Run**.
3. Pastikan terbentuk 4 tabel (`kecamatan` = 20 baris, `penduduk_tahunan` = 100 baris, `sekolah_sman` = 17 baris, `jalan_utama`) dan fungsi `hitung_jarak_meter`.
4. Salin **PostgreSQL Connection String** (`postgresql://...`) untuk variabel `DATABASE_URL`.

### B. Menjalankan Secara Lokal
```bash
# 1. Masuk ke folder proyek
cd webgis_zonasi_sman

# 2. Install dependensi
npm install

# 3. Salin .env.example menjadi .env lalu isi DATABASE_URL Anda
copy .env.example .env

# 4. (Opsional jika belum menjalankan SQL di SQL Editor) Seed database via CLI
npm run db:seed

# 5. Jalankan server
npm start
```
Buka browser di **`http://localhost:3000`**.

### C. Deploy Publik Gratis ke Vercel (Direkomendasikan)
1. Push folder `webgis_zonasi_sman` ke **GitHub Repository Publik**.
2. Login ke [Vercel](https://vercel.com) $\rightarrow$ **Add New Project** $\rightarrow$ pilih repo GitHub Anda.
3. Pada bagian **Environment Variables**, tambahkan:
   - `DATABASE_URL` = connection string PostgreSQL dari Supabase / Neon.
4. Klik **Deploy**. Vercel otomatis menyajikan `public/` dan menjalankan endpoint `/api/*` via `api/index.js`.

---

## 🖼️ Preview Hasil Peta

![Preview Peta Prioritas USB SMAN Kota Bandar Lampung](public/assets/p4_preview.png)

*(Tambahkan screenshot tampilan WebGIS setelah terdeploy di sini sebelum pengumpulan final)*

---

## 👥 Panduan Penjelasan Kode Saat Presentasi
1. **Basis Data & Skema SQL (`database/schema_and_data.sql` & `api/db.js`):** Relasi `kecamatan`, `penduduk_tahunan`, `sekolah_sman`, `jalan_utama`, serta fungsi SQL `hitung_jarak_meter`.
2. **Backend & Analisis Spasial (`api/index.js` & `api/spatial.js`):** Endpoint CRUD REST API, Point-in-Polygon saat menyimpan koordinat sekolah baru, serta kalkulasi ulang buffer 2 km dan skor prioritas.
3. **Frontend Interaktif (`public/index.html` & `public/js/app.js`):** Render peta tematik P2–P5 dari JSON API database, time slider, form CRUD modal, dan visualisasi query radius.
