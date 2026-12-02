/**
 * Modul Analisis Spasial Dinamis (Point-in-Polygon, Buffer Zonasi, Intersection,
 * Persentase Blank Spot, dan Skor Berbobot DSS) berbasis data PostgreSQL & Turf.js.
 */
const turf = require("@turf/turf");

/**
 * Mencari poligon kecamatan yang memuat koordinat titik (lon, lat).
 */
function findContainingKecamatan(lon, lat, kecamatanRows) {
  const pt = turf.point([Number(lon), Number(lat)]);
  for (const row of kecamatanRows) {
    const poly = turf.feature(row.geom_geojson);
    if (turf.booleanPointInPolygon(pt, poly)) {
      return {
        id: row.id,
        namobj: row.namobj,
        nama_kecamatan: row.nama_kecamatan
      };
    }
  }
  return null;
}

/**
 * Membentuk gabungan (union) poligon buffer zonasi dari seluruh titik sekolah aktif.
 */
function buildBufferCollection(smanRows) {
  const circles = [];
  let merged = null;

  for (const s of smanRows) {
    const radKm = (Number(s.radius_zonasi_m) || 2000) / 1000.0;
    const pt = turf.point([Number(s.longitude), Number(s.latitude)]);
    const buf = turf.buffer(pt, radKm, { units: "kilometers", steps: 24 });
    buf.properties = {
      id: s.id,
      nama_sman: s.nama_sman,
      status_sekolah: s.status_sekolah,
      radius_zonasi_m: Number(s.radius_zonasi_m) || 2000
    };
    circles.push(buf);

    if (!merged) {
      merged = turf.feature(buf.geometry);
    } else {
      try {
        merged = turf.union(merged, turf.feature(buf.geometry)) || merged;
      } catch (_err) {
        // Lewati jika terjadi error topologi union minor
      }
    }
  }

  return {
    mergedPolygon: merged,
    circlesFeatureCollection: turf.featureCollection(circles)
  };
}

/**
 * Menghitung skor prioritas USB SMAN secara real-time berdasarkan:
 * - 40% Persentase Blank Spot (di luar buffer zonasi)
 * - 30% Kepadatan Penduduk tahun terbaru (jiwa/km2)
 * - 30% Ketiadaan SMAN di kecamatan (Point-in-Polygon count)
 */
function computePriorityScore(pctBlankSpot, kpdtTerbaru, jmlSman) {
  const sBlank = pctBlankSpot > 40.0 ? 3 : pctBlankSpot >= 15.0 ? 2 : 1;
  const sKpdt = kpdtTerbaru > 8000.0 ? 3 : kpdtTerbaru >= 4500.0 ? 2 : 1;
  const sSman = jmlSman === 0 ? 3 : jmlSman === 1 ? 2 : 1;
  const skorAkhir = Math.round((0.4 * sBlank + 0.3 * sKpdt + 0.3 * sSman) * 100) / 100;
  const prioritas =
    skorAkhir >= 2.3 ? "Prioritas Tinggi" : skorAkhir >= 1.7 ? "Prioritas Sedang" : "Prioritas Rendah";
  return { sBlank, sKpdt, sSman, skorAkhir, prioritas };
}

/**
 * Menggabungkan tabel kecamatan, penduduk_tahunan, dan sekolah_sman menjadi GeoJSON siap render WebGIS.
 */
function computeDynamicDataset(kecamatanRows, pendudukRows, smanRows) {
  const yearsSet = new Set();
  const seriesByKec = {};

  for (const row of pendudukRows) {
    yearsSet.add(Number(row.tahun));
    if (!seriesByKec[row.kecamatan_id]) seriesByKec[row.kecamatan_id] = {};
    seriesByKec[row.kecamatan_id][row.tahun] = {
      pop: Number(row.jumlah_penduduk),
      kpdt: Number(row.kepadatan_jiwa_km2),
      is_simulasi: Boolean(row.is_simulasi)
    };
  }

  const years = Array.from(yearsSet).sort((a, b) => a - b);
  const latestYear = years.length > 0 ? years[years.length - 1] : 2024;

  // Hitung titik dalam wilayah (Point-in-Polygon) per kecamatan
  const smanCountByNamobj = {};
  for (const s of smanRows) {
    let targetNam = s.kec_poligon;
    if (!targetNam) {
      const hit = findContainingKecamatan(s.longitude, s.latitude, kecamatanRows);
      targetNam = hit ? hit.namobj : null;
    }
    if (targetNam) {
      smanCountByNamobj[targetNam] = (smanCountByNamobj[targetNam] || 0) + 1;
    }
  }

  const { mergedPolygon, circlesFeatureCollection } = buildBufferCollection(smanRows);

  const kecFeatures = [];
  const centFeatures = [];

  for (const k of kecamatanRows) {
    const series = seriesByKec[k.id] || {};
    const latestRec = series[latestYear] || { pop: 0, kpdt: 0 };
    const jmlSman = smanCountByNamobj[k.namobj] || 0;
    const statusSman = jmlSman > 0 ? "Memiliki SMAN" : "Blank Spot (0 SMAN)";

    // Hitung intersection luas terlayani oleh buffer union 2 km
    let luasZonKm2 = 0;
    if (mergedPolygon) {
      try {
        const kecFeat = turf.feature(k.geom_geojson);
        const inter = turf.intersect(kecFeat, mergedPolygon);
        if (inter) {
          luasZonKm2 = Math.round((turf.area(inter) / 1000000.0) * 1000) / 1000;
        }
      } catch (_err) {
        luasZonKm2 = 0;
      }
    }

    const luasKm2 = Number(k.luas_km2);
    const pctTerlayani = Math.min(100, Math.round((luasZonKm2 / luasKm2) * 1000) / 10);
    const pctBlankspot = Math.max(0, Math.round((100 - pctTerlayani) * 10) / 10);

    const scoreObj = computePriorityScore(pctBlankspot, latestRec.kpdt, jmlSman);

    const props = {
      id: k.id,
      NAMOBJ: k.namobj,
      kecamatan: k.nama_kecamatan,
      luas_km2: luasKm2,
      smp_total: Number(k.smp_total),
      jml_sman: jmlSman,
      status_sman: statusSman,
      luas_zon_km2: luasZonKm2,
      pct_terlayani: pctTerlayani,
      pct_blankspot: pctBlankspot,
      skor_blank: scoreObj.sBlank,
      skor_kpdt: scoreObj.sKpdt,
      skor_sman: scoreObj.sSman,
      skor_akhir: scoreObj.skorAkhir,
      prioritas: scoreObj.prioritas,
      pddk_terbaru: latestRec.pop,
      kpdt_terbaru: latestRec.kpdt,
      tahun_terbaru: latestYear,
      _series: series,
      sumber: k.sumber
    };

    kecFeatures.push({
      type: "Feature",
      properties: props,
      geometry: k.geom_geojson
    });

    centFeatures.push({
      type: "Feature",
      properties: props,
      geometry: {
        type: "Point",
        coordinates: [Number(k.centroid_lng), Number(k.centroid_lat)]
      }
    });
  }

  return {
    kecamatanGeoJSON: turf.featureCollection(kecFeatures),
    centroidGeoJSON: turf.featureCollection(centFeatures),
    bufferGeoJSON: circlesFeatureCollection,
    mergedBufferGeoJSON: mergedPolygon ? turf.featureCollection([mergedPolygon]) : turf.featureCollection([]),
    years
  };
}

module.exports = {
  findContainingKecamatan,
  computeDynamicDataset
};
