/**
 * Generator database/schema_and_data.sql dari hasil olah QGIS (../data_siap_pakai/*.geojson).
 * Jalankan: npm run build:sql
 */
const fs = require("fs");
const path = require("path");

const dataDir = path.resolve(__dirname, "../../data_siap_pakai");
const outPath = path.resolve(__dirname, "schema_and_data.sql");

function roundCoords(coords) {
  if (typeof coords[0] === "number") {
    return [Number(coords[0].toFixed(6)), Number(coords[1].toFixed(6))];
  }
  return coords.map(roundCoords);
}

function slimGeom(geom) {
  return {
    type: geom.type,
    coordinates: roundCoords(geom.coordinates)
  };
}

function esc(str) {
  return String(str ?? "").replace(/'/g, "''");
}

const kecGeo = JSON.parse(fs.readFileSync(path.join(dataDir, "kecamatan_20_analisis.geojson"), "utf8"));
const centGeo = JSON.parse(fs.readFileSync(path.join(dataDir, "centroid_kecamatan_p3.geojson"), "utf8"));
const smanGeo = JSON.parse(fs.readFileSync(path.join(dataDir, "titik_17_sman.geojson"), "utf8"));
const jalanGeo = JSON.parse(fs.readFileSync(path.join(dataDir, "jalan_utama_bandarlampung.geojson"), "utf8"));

const centMap = {};
centGeo.features.forEach((f) => {
  centMap[f.properties.NAMOBJ] = f.geometry.coordinates;
});

const lines = [];
lines.push("-- =============================================================================");
lines.push("-- SKEMA & DATA POSTGRESQL: WebGIS Zonasi & Prioritas USB SMAN Bandar Lampung");
lines.push("-- CRS Geometri: EPSG:4326 (WGS 84) | Sumber: RBI BIG 1:50K, Kemendikdasmen, BPS");
lines.push("-- Kompatibel langsung dengan Supabase SQL Editor, Neon PostgreSQL, & PostgreSQL");
lines.push("-- =============================================================================");
lines.push("");
lines.push("DROP TABLE IF EXISTS penduduk_tahunan CASCADE;");
lines.push("DROP TABLE IF EXISTS sekolah_sman CASCADE;");
lines.push("DROP TABLE IF EXISTS jalan_utama CASCADE;");
lines.push("DROP TABLE IF EXISTS kecamatan CASCADE;");
lines.push("");
lines.push("CREATE TABLE kecamatan (");
lines.push("  id SERIAL PRIMARY KEY,");
lines.push("  namobj VARCHAR(64) UNIQUE NOT NULL,");
lines.push("  nama_kecamatan VARCHAR(80) NOT NULL,");
lines.push("  luas_km2 DOUBLE PRECISION NOT NULL,");
lines.push("  smp_total INTEGER NOT NULL DEFAULT 0,");
lines.push("  centroid_lat DOUBLE PRECISION NOT NULL,");
lines.push("  centroid_lng DOUBLE PRECISION NOT NULL,");
lines.push("  geom_geojson JSONB NOT NULL,");
lines.push("  sumber VARCHAR(180) NOT NULL DEFAULT 'RBI BIG 1:50.000 & BPS Kota Bandar Lampung'");
lines.push(");");
lines.push("");
lines.push("CREATE TABLE penduduk_tahunan (");
lines.push("  id SERIAL PRIMARY KEY,");
lines.push("  kecamatan_id INTEGER NOT NULL REFERENCES kecamatan(id) ON DELETE CASCADE,");
lines.push("  tahun INTEGER NOT NULL,");
lines.push("  jumlah_penduduk INTEGER NOT NULL CHECK (jumlah_penduduk > 0),");
lines.push("  kepadatan_jiwa_km2 DOUBLE PRECISION NOT NULL,");
lines.push("  is_simulasi BOOLEAN NOT NULL DEFAULT FALSE,");
lines.push("  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),");
lines.push("  UNIQUE (kecamatan_id, tahun)");
lines.push(");");
lines.push("");
lines.push("CREATE TABLE sekolah_sman (");
lines.push("  id SERIAL PRIMARY KEY,");
lines.push("  nama_sman VARCHAR(120) NOT NULL,");
lines.push("  npsn VARCHAR(20) NOT NULL DEFAULT 'USULAN',");
lines.push("  alamat VARCHAR(255) NOT NULL DEFAULT '',");
lines.push("  kec_poligon VARCHAR(64) REFERENCES kecamatan(namobj) ON UPDATE CASCADE ON DELETE SET NULL,");
lines.push("  kec_resmi VARCHAR(80) NOT NULL,");
lines.push("  status_sekolah VARCHAR(30) NOT NULL DEFAULT 'Eksisting' CHECK (status_sekolah IN ('Eksisting', 'Rencana USB')),");
lines.push("  latitude DOUBLE PRECISION NOT NULL,");
lines.push("  longitude DOUBLE PRECISION NOT NULL,");
lines.push("  radius_zonasi_m INTEGER NOT NULL DEFAULT 2000 CHECK (radius_zonasi_m BETWEEN 500 AND 10000),");
lines.push("  is_bawaan BOOLEAN NOT NULL DEFAULT FALSE,");
lines.push("  sumber VARCHAR(180) NOT NULL DEFAULT 'Input WebGIS SIG',");
lines.push("  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),");
lines.push("  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()");
lines.push(");");
lines.push("");
lines.push("CREATE TABLE jalan_utama (");
lines.push("  id SERIAL PRIMARY KEY,");
lines.push("  namrjl VARCHAR(120) NOT NULL DEFAULT '',");
lines.push("  remark VARCHAR(80) NOT NULL,");
lines.push("  geom_geojson JSONB NOT NULL");
lines.push(");");
lines.push("");
lines.push("-- Fungsi Query Spasial SQL Haversine untuk menghitung jarak antar titik (satuan: meter)");
lines.push("CREATE OR REPLACE FUNCTION hitung_jarak_meter(");
lines.push("  lat1 DOUBLE PRECISION, lon1 DOUBLE PRECISION,");
lines.push("  lat2 DOUBLE PRECISION, lon2 DOUBLE PRECISION");
lines.push(") RETURNS DOUBLE PRECISION AS $$");
lines.push("  SELECT 6371000.0 * 2.0 * ASIN(SQRT(");
lines.push("    POWER(SIN(RADIANS(lat2 - lat1) / 2.0), 2) +");
lines.push("    COS(RADIANS(lat1)) * COS(RADIANS(lat2)) *");
lines.push("    POWER(SIN(RADIANS(lon2 - lon1) / 2.0), 2)");
lines.push("  ));");
lines.push("$$ LANGUAGE SQL IMMUTABLE;");
lines.push("");
lines.push("-- 1. Insert 20 Kecamatan Bandar Lampung (EPSG:4326)");
kecGeo.features.forEach((f, idx) => {
  const p = f.properties;
  const c = centMap[p.NAMOBJ] || [105.26, -5.41];
  const gStr = esc(JSON.stringify(slimGeom(f.geometry)));
  lines.push(
    `INSERT INTO kecamatan (id, namobj, nama_kecamatan, luas_km2, smp_total, centroid_lat, centroid_lng, geom_geojson) VALUES (` +
      `${idx + 1}, '${esc(p.NAMOBJ)}', '${esc(p.kecamatan)}', ${p.luas_km2}, ${p.smp_total}, ${Number(c[1].toFixed(6))}, ${Number(c[0].toFixed(6))}, '${gStr}'::jsonb);`
  );
});
lines.push("SELECT setval('kecamatan_id_seq', (SELECT MAX(id) FROM kecamatan));");
lines.push("");
lines.push("-- 2. Insert Data Runtun Waktu Penduduk 2020-2024 (100 baris)");
const years = [2020, 2021, 2022, 2023, 2024];
kecGeo.features.forEach((f, idx) => {
  const p = f.properties;
  const kecId = idx + 1;
  years.forEach((y) => {
    const pop = p[`pddk_${y}`];
    const kpdt = p[`kpdt_${y}`];
    lines.push(
      `INSERT INTO penduduk_tahunan (kecamatan_id, tahun, jumlah_penduduk, kepadatan_jiwa_km2, is_simulasi) VALUES (${kecId}, ${y}, ${pop}, ${kpdt}, FALSE);`
    );
  });
});
lines.push("");
lines.push("-- 3. Insert 17 Titik SMAN Eksisting (Hasil Digitasi & Data Kemendikdasmen)");
smanGeo.features.forEach((f) => {
  const p = f.properties;
  const [lon, lat] = f.geometry.coordinates;
  lines.push(
    `INSERT INTO sekolah_sman (id, nama_sman, npsn, alamat, kec_poligon, kec_resmi, status_sekolah, latitude, longitude, radius_zonasi_m, is_bawaan, sumber) VALUES (` +
      `${p.id}, '${esc(p.nama_sman)}', '${esc(p.npsn)}', '${esc(p.alamat)}', '${esc(p.kec_poligon)}', '${esc(p.kec_resmi)}', 'Eksisting', ${Number(lat.toFixed(6))}, ${Number(lon.toFixed(6))}, 2000, TRUE, '${esc(p.sumber)}');`
  );
});
lines.push("SELECT setval('sekolah_sman_id_seq', (SELECT MAX(id) FROM sekolah_sman));");
lines.push("");
lines.push("-- 4. Insert Jaringan Jalan Utama (Arteri, Kolektor, Lokal RBI 50K)");
jalanGeo.features.forEach((f) => {
  const p = f.properties;
  if (p.REMARK === "Jalan Arteri" || p.REMARK === "Jalan Kolektor") {
    const gStr = esc(JSON.stringify(slimGeom(f.geometry)));
    lines.push(
      `INSERT INTO jalan_utama (namrjl, remark, geom_geojson) VALUES ('${esc(p.NAMRJL)}', '${esc(p.REMARK)}', '${gStr}'::jsonb);`
    );
  }
});
lines.push("");

fs.writeFileSync(outPath, lines.join("\n"), "utf8");
const kb = Math.round(fs.statSync(outPath).size / 1024);
console.log(`Generated ${outPath} (${kb} KB)`);
