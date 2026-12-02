/**
 * REST API Backend WebGIS Zonasi & Prioritas USB SMAN Kota Bandar Lampung.
 * Berjalan di Node.js Express (server.js) maupun Vercel Serverless (/api/*).
 */
const express = require("express");
const cors = require("cors");
const db = require("./db");
const spatial = require("./spatial");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

async function buildBootstrapPayload() {
  const [kecRes, pddkRes, smanRes, jlnRes] = await Promise.all([
    db.query("SELECT * FROM kecamatan ORDER BY nama_kecamatan ASC"),
    db.query("SELECT * FROM penduduk_tahunan ORDER BY tahun ASC, kecamatan_id ASC"),
    db.query("SELECT * FROM sekolah_sman ORDER BY id ASC"),
    db.query("SELECT id, namrjl, remark, geom_geojson FROM jalan_utama ORDER BY id ASC")
  ]);

  const computed = spatial.computeDynamicDataset(kecRes.rows, pddkRes.rows, smanRes.rows);

  const smanGeoJSON = {
    type: "FeatureCollection",
    features: smanRes.rows.map((s) => ({
      type: "Feature",
      properties: {
        id: s.id,
        nama_sman: s.nama_sman,
        npsn: s.npsn,
        alamat: s.alamat,
        kec_resmi: s.kec_resmi,
        kec_poligon: s.kec_poligon,
        status_sekolah: s.status_sekolah,
        radius_zonasi_m: Number(s.radius_zonasi_m),
        is_bawaan: Boolean(s.is_bawaan),
        sumber: s.sumber,
        lat: Number(s.latitude),
        lon: Number(s.longitude)
      },
      geometry: {
        type: "Point",
        coordinates: [Number(s.longitude), Number(s.latitude)]
      }
    }))
  };

  const jalanGeoJSON = {
    type: "FeatureCollection",
    features: jlnRes.rows.map((j) => ({
      type: "Feature",
      properties: { id: j.id, NAMRJL: j.namrjl, REMARK: j.remark },
      geometry: j.geom_geojson
    }))
  };

  return {
    source: "PostgreSQL Database",
    years: computed.years,
    kecamatan: computed.kecamatanGeoJSON,
    centroids: computed.centroidGeoJSON,
    buffers: computed.bufferGeoJSON,
    mergedBuffer: computed.mergedBufferGeoJSON,
    schools: smanGeoJSON,
    roads: jalanGeoJSON
  };
}

function handleDbError(res, err) {
  console.error("[API ERROR]", err.message);
  if (!db.hasDatabaseConfig()) {
    return res.status(503).json({
      error: "DATABASE_NOT_CONFIGURED",
      message:
        "DATABASE_URL belum diset. Salin .env.example menjadi .env (atau atur Environment Variable di Vercel/Render) lalu jalankan database/schema_and_data.sql di PostgreSQL/Supabase."
    });
  }
  return res.status(500).json({ error: "SERVER_ERROR", message: err.message });
}

app.get("/api/health", async (_req, res) => {
  if (!db.hasDatabaseConfig()) {
    return res.status(503).json({ ok: false, configured: false, message: "DATABASE_URL belum dikonfigurasi." });
  }
  try {
    const r = await db.query(
      "SELECT NOW() AS server_time, (SELECT COUNT(*) FROM kecamatan) AS kecamatan_count, (SELECT COUNT(*) FROM sekolah_sman) AS sekolah_count, (SELECT COUNT(DISTINCT tahun) FROM penduduk_tahunan) AS tahun_count"
    );
    return res.json({ ok: true, configured: true, db: r.rows[0] });
  } catch (err) {
    return handleDbError(res, err);
  }
});

app.get("/api/bootstrap", async (_req, res) => {
  try {
    const payload = await buildBootstrapPayload();
    return res.json(payload);
  } catch (err) {
    return handleDbError(res, err);
  }
});

// ==================== CRUD TITIK SEKOLAH (SMAN) ====================
app.post("/api/schools", async (req, res) => {
  try {
    const {
      nama_sman,
      npsn = "USULAN",
      alamat = "",
      status_sekolah = "Rencana USB",
      latitude,
      longitude,
      radius_zonasi_m = 2000
    } = req.body || {};

    const lat = Number(latitude);
    const lon = Number(longitude);
    const rad = Math.min(10000, Math.max(500, Number(radius_zonasi_m) || 2000));
    if (!nama_sman || Number.isNaN(lat) || Number.isNaN(lon)) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Nama sekolah dan koordinat wajib diisi." });
    }

    const kecRes = await db.query("SELECT id, namobj, nama_kecamatan, geom_geojson FROM kecamatan");
    const hit = spatial.findContainingKecamatan(lon, lat, kecRes.rows);
    if (!hit) {
      return res.status(400).json({
        error: "OUT_OF_BOUNDS",
        message: "Koordinat berada di luar batas 20 Kecamatan Kota Bandar Lampung."
      });
    }

    const cleanStatus = status_sekolah === "Eksisting" ? "Eksisting" : "Rencana USB";
    const inserted = await db.query(
      `INSERT INTO sekolah_sman
       (nama_sman, npsn, alamat, kec_poligon, kec_resmi, status_sekolah, latitude, longitude, radius_zonasi_m, is_bawaan, sumber)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, 'Input WebGIS SIG (CRUD)')
       RETURNING *`,
      [nama_sman.trim(), String(npsn).trim() || "USULAN", alamat.trim(), hit.namobj, hit.nama_kecamatan, cleanStatus, lat, lon, rad]
    );

    const payload = await buildBootstrapPayload();
    return res.status(201).json({ created: inserted.rows[0], bootstrap: payload });
  } catch (err) {
    return handleDbError(res, err);
  }
});

app.put("/api/schools/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: "INVALID_ID", message: "ID sekolah tidak valid." });

    const existing = await db.query("SELECT * FROM sekolah_sman WHERE id = $1", [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Data sekolah tidak ditemukan." });
    }
    const cur = existing.rows[0];

    const nama = req.body.nama_sman !== undefined ? String(req.body.nama_sman).trim() : cur.nama_sman;
    const npsn = req.body.npsn !== undefined ? String(req.body.npsn).trim() : cur.npsn;
    const alamat = req.body.alamat !== undefined ? String(req.body.alamat).trim() : cur.alamat;
    const status = req.body.status_sekolah === "Eksisting" || req.body.status_sekolah === "Rencana USB"
      ? req.body.status_sekolah
      : cur.status_sekolah;
    const lat = req.body.latitude !== undefined ? Number(req.body.latitude) : Number(cur.latitude);
    const lon = req.body.longitude !== undefined ? Number(req.body.longitude) : Number(cur.longitude);
    const rad = req.body.radius_zonasi_m !== undefined
      ? Math.min(10000, Math.max(500, Number(req.body.radius_zonasi_m) || 2000))
      : Number(cur.radius_zonasi_m);

    const kecRes = await db.query("SELECT id, namobj, nama_kecamatan, geom_geojson FROM kecamatan");
    const hit = spatial.findContainingKecamatan(lon, lat, kecRes.rows);
    if (!hit) {
      return res.status(400).json({
        error: "OUT_OF_BOUNDS",
        message: "Koordinat baru berada di luar batas 20 Kecamatan Kota Bandar Lampung."
      });
    }

    const updated = await db.query(
      `UPDATE sekolah_sman
       SET nama_sman = $1, npsn = $2, alamat = $3, kec_poligon = $4, kec_resmi = $5,
           status_sekolah = $6, latitude = $7, longitude = $8, radius_zonasi_m = $9, updated_at = NOW()
       WHERE id = $10 RETURNING *`,
      [nama, npsn, alamat, hit.namobj, hit.nama_kecamatan, status, lat, lon, rad, id]
    );

    const payload = await buildBootstrapPayload();
    return res.json({ updated: updated.rows[0], bootstrap: payload });
  } catch (err) {
    return handleDbError(res, err);
  }
});

app.delete("/api/schools/simulasi", async (_req, res) => {
  try {
    const del = await db.query("DELETE FROM sekolah_sman WHERE is_bawaan = FALSE RETURNING id");
    const payload = await buildBootstrapPayload();
    return res.json({ deletedCount: del.rowCount, bootstrap: payload });
  } catch (err) {
    return handleDbError(res, err);
  }
});

app.delete("/api/schools/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: "INVALID_ID", message: "ID sekolah tidak valid." });

    const del = await db.query("DELETE FROM sekolah_sman WHERE id = $1 RETURNING id, nama_sman", [id]);
    if (del.rows.length === 0) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Data sekolah tidak ditemukan." });
    }

    const payload = await buildBootstrapPayload();
    return res.json({ deleted: del.rows[0], bootstrap: payload });
  } catch (err) {
    return handleDbError(res, err);
  }
});

// ==================== CRUD DATA DINAMIS PENDUDUK (P5) ====================
app.post("/api/periods", async (req, res) => {
  try {
    const tahun = parseInt(req.body.tahun, 10);
    const targetNam = String(req.body.namobj || "").trim();
    const targetPop = parseInt(req.body.jumlah_penduduk, 10);

    if (!tahun || tahun < 2015 || tahun > 2050 || !targetNam || !targetPop || targetPop <= 0) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Tahun (2015–2050), kecamatan, dan jumlah penduduk wajib valid." });
    }

    const kecRes = await db.query("SELECT id, namobj, luas_km2 FROM kecamatan ORDER BY id ASC");
    const lastRes = await db.query(
      "SELECT kecamatan_id, jumlah_penduduk FROM penduduk_tahunan WHERE tahun = (SELECT MAX(tahun) FROM penduduk_tahunan)"
    );
    const prevPopMap = {};
    lastRes.rows.forEach((r) => {
      prevPopMap[r.kecamatan_id] = Number(r.jumlah_penduduk);
    });

    for (const k of kecRes.rows) {
      const prev = prevPopMap[k.id] || 50000;
      const popVal = k.namobj === targetNam ? targetPop : Math.round(prev * 1.015);
      const kpdt = Math.round((popVal / Number(k.luas_km2)) * 10) / 10;
      await db.query(
        `INSERT INTO penduduk_tahunan (kecamatan_id, tahun, jumlah_penduduk, kepadatan_jiwa_km2, is_simulasi, updated_at)
         VALUES ($1, $2, $3, $4, TRUE, NOW())
         ON CONFLICT (kecamatan_id, tahun)
         DO UPDATE SET jumlah_penduduk = EXCLUDED.jumlah_penduduk, kepadatan_jiwa_km2 = EXCLUDED.kepadatan_jiwa_km2, is_simulasi = TRUE, updated_at = NOW()`,
        [k.id, tahun, popVal, kpdt]
      );
    }

    const payload = await buildBootstrapPayload();
    return res.status(201).json({ tahun, bootstrap: payload });
  } catch (err) {
    return handleDbError(res, err);
  }
});

app.put("/api/periods", async (req, res) => {
  try {
    const tahun = parseInt(req.body.tahun, 10);
    const namobj = String(req.body.namobj || "").trim();
    const jumlahPenduduk = parseInt(req.body.jumlah_penduduk, 10);

    if (!tahun || !namobj || !jumlahPenduduk || jumlahPenduduk <= 0) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Tahun, kecamatan, dan jumlah penduduk valid wajib diisi." });
    }

    const kecRes = await db.query("SELECT id, luas_km2 FROM kecamatan WHERE namobj = $1", [namobj]);
    if (kecRes.rows.length === 0) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Kecamatan tidak ditemukan." });
    }
    const k = kecRes.rows[0];
    const kpdt = Math.round((jumlahPenduduk / Number(k.luas_km2)) * 10) / 10;

    await db.query(
      `INSERT INTO penduduk_tahunan (kecamatan_id, tahun, jumlah_penduduk, kepadatan_jiwa_km2, is_simulasi, updated_at)
       VALUES ($1, $2, $3, $4, TRUE, NOW())
       ON CONFLICT (kecamatan_id, tahun)
       DO UPDATE SET jumlah_penduduk = EXCLUDED.jumlah_penduduk, kepadatan_jiwa_km2 = EXCLUDED.kepadatan_jiwa_km2, updated_at = NOW()`,
      [k.id, tahun, jumlahPenduduk, kpdt]
    );

    const payload = await buildBootstrapPayload();
    return res.json({ tahun, namobj, jumlah_penduduk: jumlahPenduduk, kepadatan_jiwa_km2: kpdt, bootstrap: payload });
  } catch (err) {
    return handleDbError(res, err);
  }
});

app.delete("/api/periods/:tahun", async (req, res) => {
  try {
    const tahun = parseInt(req.params.tahun, 10);
    if (!tahun) return res.status(400).json({ error: "INVALID_YEAR", message: "Tahun tidak valid." });

    const cntRes = await db.query("SELECT COUNT(DISTINCT tahun) AS cnt FROM penduduk_tahunan");
    if (Number(cntRes.rows[0].cnt) <= 1) {
      return res.status(400).json({ error: "CANNOT_DELETE_LAST", message: "Minimal harus menyisakan 1 periode tahun pada database." });
    }

    const del = await db.query("DELETE FROM penduduk_tahunan WHERE tahun = $1", [tahun]);
    if (del.rowCount === 0) {
      return res.status(404).json({ error: "NOT_FOUND", message: `Data tahun ${tahun} tidak ditemukan.` });
    }

    const payload = await buildBootstrapPayload();
    return res.json({ deletedYear: tahun, bootstrap: payload });
  } catch (err) {
    return handleDbError(res, err);
  }
});

// ==================== QUERY SPASIAL RADIUS & TITIK DALAM WILAYAH ====================
app.get("/api/spatial/radius", async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radius = Math.min(10000, Math.max(500, Number(req.query.radius) || 2000));

    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      return res.status(400).json({ error: "VALIDATION_ERROR", message: "Parameter lat dan lng harus angka valid." });
    }

    const [kecRes, distRes] = await Promise.all([
      db.query("SELECT id, namobj, nama_kecamatan, geom_geojson FROM kecamatan"),
      db.query(
        `SELECT id, nama_sman, npsn, kecamatan, status_sekolah, latitude, longitude, radius_zonasi_m, jarak_m
         FROM (
           SELECT id, nama_sman, npsn, kec_resmi AS kecamatan, status_sekolah, latitude, longitude, radius_zonasi_m,
                  ROUND(hitung_jarak_meter($1, $2, latitude, longitude)::numeric, 1) AS jarak_m
           FROM sekolah_sman
         ) sub
         ORDER BY jarak_m ASC`,
        [lat, lng]
      )
    ]);

    const hitKec = spatial.findContainingKecamatan(lng, lat, kecRes.rows);
    const inRadius = distRes.rows.filter((r) => Number(r.jarak_m) <= radius);
    const nearest = distRes.rows[0] || null;

    return res.json({
      queryPoint: { lat, lng, radius_m: radius },
      kecamatan: hitKec,
      statusZonasi: inRadius.length > 0 ? "Terjangkau Zonasi" : "Blank Spot (Di Luar Radius)",
      countInRadius: inRadius.length,
      schoolsInRadius: inRadius,
      nearestSchool: nearest
    });
  } catch (err) {
    return handleDbError(res, err);
  }
});

module.exports = app;
