/**
 * Koneksi PostgreSQL Pool untuk WebGIS (mendukung Supabase, Neon, Render, dan PostgreSQL lokal).
 */
const { Pool } = require("pg");
require("dotenv").config();

let pool = null;

function hasDatabaseConfig() {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

function buildPoolConfig(rawUrl) {
  const connStr = rawUrl.trim();
  const isLocal = connStr.includes("localhost") || connStr.includes("127.0.0.1");
  let cleanConn = connStr;
  try {
    const u = new URL(connStr);
    u.searchParams.delete("sslmode");
    u.searchParams.delete("uselibpqcompat");
    cleanConn = u.toString();
  } catch (_err) {
    cleanConn = connStr;
  }
  return {
    connectionString: cleanConn,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 30000
  };
}

function createPool(rawUrl) {
  return new Pool(buildPoolConfig(rawUrl));
}

function getPool() {
  if (!hasDatabaseConfig()) {
    throw new Error(
      "DATABASE_URL belum dikonfigurasi. Isi variabel lingkungan DATABASE_URL (Supabase/Neon PostgreSQL) dan jalankan database/schema_and_data.sql."
    );
  }
  if (!pool) {
    pool = createPool(process.env.DATABASE_URL);
  }
  return pool;
}

async function query(text, params = []) {
  return getPool().query(text, params);
}

module.exports = { hasDatabaseConfig, buildPoolConfig, createPool, getPool, query };
