/**
 * Menjalankan database/schema_and_data.sql ke PostgreSQL (DATABASE_URL).
 * Jalankan: npm run db:seed
 */
const fs = require("fs");
const path = require("path");
require("dotenv").config();
const { createPool } = require("../api/db");

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("ERROR: DATABASE_URL belum diset di file .env");
    process.exit(1);
  }
  const pool = createPool(url);
  const sql = fs.readFileSync(path.join(__dirname, "schema_and_data.sql"), "utf8");
  console.log("Menjalankan schema_and_data.sql ke PostgreSQL...");
  await pool.query(sql);
  const res = await pool.query(
    "SELECT (SELECT COUNT(*) FROM kecamatan) AS kec, (SELECT COUNT(*) FROM sekolah_sman) AS sman, (SELECT COUNT(*) FROM penduduk_tahunan) AS pddk, (SELECT COUNT(*) FROM jalan_utama) AS jln"
  );
  console.log("Sukses seed PostgreSQL:", res.rows[0]);
  await pool.end();
}

main().catch((err) => {
  console.error("Gagal seed database:", err);
  process.exit(1);
});
