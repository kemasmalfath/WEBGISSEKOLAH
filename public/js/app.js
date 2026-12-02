/**
 * Frontend WebGIS Zonasi & Prioritas USB SMAN Kota Bandar Lampung
 * Arsitektur floating glass inspector + REST API PostgreSQL (/api/*) + Leaflet + Turf backend.
 */

document.addEventListener("DOMContentLoaded", function () {
  var map = L.map("map", { zoomControl: true }).setView([-5.41, 105.26], 12);

  var basemaps = {
    esri_gray: L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 18, attribution: "Tiles &copy; Esri | Data: BIG, BPS, Kemendikdasmen" }
    ),
    osm: L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors | Data: BIG, BPS, Kemendikdasmen"
    }),
    esri_sat: L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 18, attribution: "Tiles &copy; Esri Imagery | Data: BIG, BPS, Kemendikdasmen" }
    )
  };
  var currentBasemap = basemaps.esri_gray.addTo(map);

  var state = {
    mode: "p4",
    years: [],
    currentYearIdx: 0,
    kecData: null,
    centData: null,
    smanData: null,
    bufData: null,
    jalanData: null,
    selectedNamobj: null,
    interactionMode: null,
    playTimer: null,
    initialFitted: false
  };

  var kecamatanLayer = null;
  var p3Layer = L.featureGroup().addTo(map);
  var bufferLayer = L.featureGroup().addTo(map);
  var jalanLayer = L.featureGroup();
  var smanLayer = L.featureGroup().addTo(map);
  var queryLayer = L.featureGroup().addTo(map);

  // ==================== UI FEEDBACK & DOCK ====================
  function showToast(msg, isError) {
    var stack = document.getElementById("toastStack");
    var el = document.createElement("div");
    el.className = "toast" + (isError ? " err" : "");
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3400);
  }

  function setStatus(msg, isError) {
    var el = document.getElementById("simStatus");
    if (el) {
      el.textContent = msg || "";
      el.classList.toggle("error", Boolean(isError));
    }
    if (msg) showToast(msg, isError);
  }

  function showDbBanner(msg) {
    var el = document.getElementById("dbBanner");
    if (!msg) {
      el.classList.add("hidden");
      el.innerHTML = "";
    } else {
      el.innerHTML =
        "<strong>Database PostgreSQL Belum Terhubung</strong><br>" +
        msg +
        "<br><small>Isi <code>DATABASE_URL</code> di <code>.env</code> atau Vercel Env, lalu jalankan <code>database/schema_and_data.sql</code>.</small>";
      el.classList.remove("hidden");
    }
  }

  // Tab switcher
  document.querySelectorAll(".tab-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll(".tab-btn").forEach(function (b) { b.classList.remove("active"); });
      document.querySelectorAll(".tab-pane").forEach(function (p) { p.classList.remove("active"); });
      btn.classList.add("active");
      document.getElementById(btn.getAttribute("data-tab")).classList.add("active");
    });
  });

  // Left dock collapse/expand
  var mapStage = document.querySelector(".map-stage");
  var leftDock = document.getElementById("leftDock");
  var btnExpandDock = document.getElementById("btnExpandDock");
  document.getElementById("btnToggleDock").addEventListener("click", function () {
    leftDock.classList.add("collapsed");
    mapStage.classList.add("dock-collapsed");
    btnExpandDock.classList.remove("hidden");
  });
  btnExpandDock.addEventListener("click", function () {
    leftDock.classList.remove("collapsed");
    mapStage.classList.remove("dock-collapsed");
    btnExpandDock.classList.add("hidden");
  });

  document.getElementById("btnCloseRightDock").addEventListener("click", function () {
    document.getElementById("rightDock").classList.add("hidden");
    state.selectedNamobj = null;
    if (kecamatanLayer) kecamatanLayer.setStyle(stylePolygon);
  });

  // ==================== API HELPERS ====================
  function apiFetch(url, options) {
    return fetch(url, options).then(function (r) {
      var ct = (r.headers.get("content-type") || "").toLowerCase();
      if (ct.indexOf("application/json") === -1) {
        throw new Error(
          "Server API tidak aktif di alamat ini (menerima HTML). Jalankan lewat Node.js (klik start_webgis.bat -> http://localhost:3000 atau URL Vercel), bukan VS Code Live Server."
        );
      }
      return r.json().then(function (data) {
        if (!r.ok) throw new Error(data.message || "Permintaan gagal (" + r.status + ")");
        return data;
      });
    });
  }

  function applyBootstrap(payload) {
    showDbBanner(null);
    var badge = document.getElementById("dbBadge");
    badge.className = "status-chip ok";
    badge.innerHTML = "<span class='status-dot'></span><span>PostgreSQL Live</span>";

    var prevYear = state.years[state.currentYearIdx];
    state.kecData = payload.kecamatan;
    state.centData = payload.centroids;
    state.smanData = payload.schools;
    state.bufData = payload.buffers;
    state.jalanData = payload.roads;
    state.years = payload.years || [2024];

    if (prevYear && state.years.indexOf(prevYear) !== -1) {
      state.currentYearIdx = state.years.indexOf(prevYear);
    } else {
      state.currentYearIdx = state.years.length - 1;
    }

    if (!state.selectedNamobj && state.kecData && state.kecData.features.length) {
      var topKec = state.kecData.features
        .slice()
        .sort(function (a, b) { return b.properties.skor_akhir - a.properties.skor_akhir; })[0];
      state.selectedNamobj = topKec.properties.NAMOBJ;
    }

    updateTopCounters();
    populateDemoDropdown();
    renderStaticOverlays();
    renderPriorityList();
    updateTimeTicks();
    renderActiveMode();
    renderSchoolTable();

    if (!state.initialFitted && kecamatanLayer) {
      var isWide = window.innerWidth > 900;
      map.fitBounds(kecamatanLayer.getBounds(), {
        paddingTopLeft: isWide ? [365, 24] : [20, 20],
        paddingBottomRight: isWide ? [345, 24] : [20, 20]
      });
      state.initialFitted = true;
    }
  }

  function loadBootstrap() {
    renderLegend();
    return apiFetch("/api/bootstrap")
      .then(applyBootstrap)
      .catch(function (err) {
        var badge = document.getElementById("dbBadge");
        badge.className = "status-chip err";
        badge.innerHTML = "<span class='status-dot'></span><span>DB Offline</span>";
        showDbBanner(err.message);
      });
  }

  function updateTopCounters() {
    var kecFeatures = (state.kecData && state.kecData.features) || [];
    var smanFeatures = (state.smanData && state.smanData.features) || [];
    var blankCount = kecFeatures.filter(function (f) { return Number(f.properties.jml_sman) === 0; }).length;
    document.getElementById("statKec").textContent = String(kecFeatures.length);
    document.getElementById("statSman").textContent = String(smanFeatures.length);
    document.getElementById("statBlank").textContent = String(blankCount);
  }

  // ==================== WARNA & SIMBOLOGI ====================
  function getColorP4(prioritas) {
    if (prioritas === "Prioritas Tinggi") return "#b30000";
    if (prioritas === "Prioritas Sedang") return "#fd8d3c";
    return "#fef0d9";
  }

  function getColorP5(kpdt) {
    if (kpdt > 12000) return "#08306b";
    if (kpdt > 9000) return "#2171b5";
    if (kpdt > 6000) return "#4292c6";
    if (kpdt > 4000) return "#9ecae1";
    return "#deebf7";
  }

  function getColorP2(status) {
    return status && status.indexOf("Blank Spot") !== -1 ? "#fdba74" : "#93c5fd";
  }

  function stylePolygon(feature) {
    var p = feature.properties;
    var fill = "#f8fafc";
    var fillOp = 0.78;

    if (state.mode === "p1") {
      fill = "#f1f5f9";
      fillOp = 0.45;
    } else if (state.mode === "p4") fill = getColorP4(p.prioritas);
    else if (state.mode === "p5") {
      var yr = state.years[state.currentYearIdx];
      var rec = (p._series && p._series[yr]) || { kpdt: p.kpdt_terbaru };
      fill = getColorP5(rec.kpdt);
    } else if (state.mode === "p2") fill = getColorP2(p.status_sman);
    else if (state.mode === "p3") {
      fill = "#f8fafc";
      fillOp = 0.55;
    }

    var isSelected = state.selectedNamobj === p.NAMOBJ;
    return {
      fillColor: fill,
      fillOpacity: fillOp,
      color: isSelected ? "#0f172a" : "#475569",
      weight: isSelected ? 2.8 : 1.1
    };
  }

  function formatNum(n) {
    return Number(n || 0).toLocaleString("id-ID");
  }

  // ==================== RENDER LAYERS ====================
  function renderMainPolygons() {
    if (!state.kecData) return;
    if (kecamatanLayer) map.removeLayer(kecamatanLayer);

    kecamatanLayer = L.geoJSON(state.kecData, {
      style: stylePolygon,
      onEachFeature: function (feature, layer) {
        var p = feature.properties;
        layer.bindTooltip(
          "<b>" + p.kecamatan + "</b><br>Skor: " + p.skor_akhir.toFixed(2) + " &middot; " + p.prioritas,
          { sticky: true }
        );
        layer.on("click", function (ev) {
          if (state.interactionMode) {
            handleMapInteractionClick(ev.latlng);
            return;
          }
          state.selectedNamobj = p.NAMOBJ;
          kecamatanLayer.setStyle(stylePolygon);
          showKecDetail(p);
        });
      }
    }).addTo(map);

    bufferLayer.bringToFront();
    if (map.hasLayer(jalanLayer)) jalanLayer.bringToFront();
    smanLayer.bringToFront();
    p3Layer.bringToFront();
    queryLayer.bringToFront();
  }

  function renderP3Circles() {
    p3Layer.clearLayers();
    if (state.mode !== "p3" || !state.centData) return;

    L.geoJSON(state.centData, {
      pointToLayer: function (feature, latlng) {
        var pop = feature.properties.pddk_terbaru;
        var rad = pop > 72500 ? 20 : pop > 60000 ? 16 : pop > 49500 ? 13 : pop > 35000 ? 10 : 7;
        return L.circleMarker(latlng, {
          radius: rad,
          fillColor: "#1d4ed8",
          color: "#ffffff",
          weight: 1.5,
          fillOpacity: 0.78
        });
      },
      onEachFeature: function (feature, layer) {
        var p = feature.properties;
        layer.bindPopup(
          "<b>Kec. " + p.kecamatan + "</b><br>" +
          "Penduduk (" + p.tahun_terbaru + "): <b>" + formatNum(p.pddk_terbaru) + " jiwa</b><br>" +
          "Murid SMP: <b>" + formatNum(p.smp_total) + " siswa</b>"
        );
      }
    }).addTo(p3Layer);
  }

  function renderStaticOverlays() {
    bufferLayer.clearLayers();
    if (state.bufData) {
      L.geoJSON(state.bufData, {
        style: function (f) {
          var isUsulan = f.properties && f.properties.status_sekolah === "Rencana USB";
          return {
            color: isUsulan ? "#047857" : "#1d4ed8",
            weight: 1.6,
            dashArray: "5,5",
            fillColor: isUsulan ? "#10b981" : "#3b82f6",
            fillOpacity: isUsulan ? 0.14 : 0.05
          };
        },
        interactive: false
      }).addTo(bufferLayer);
    }

    jalanLayer.clearLayers();
    if (state.jalanData) {
      L.geoJSON(state.jalanData, {
        style: function (f) {
          var r = f.properties.REMARK;
          return {
            color: r === "Jalan Arteri" ? "#b91c1c" : "#ea580c",
            weight: r === "Jalan Arteri" ? 2.5 : 1.6,
            opacity: 0.8
          };
        },
        interactive: false
      }).addTo(jalanLayer);
    }

    smanLayer.clearLayers();
    if (state.smanData) {
      L.geoJSON(state.smanData, {
        pointToLayer: function (f, latlng) {
          var isUsulan = f.properties.status_sekolah === "Rencana USB";
          return L.circleMarker(latlng, {
            radius: isUsulan ? 7.5 : 6,
            fillColor: isUsulan ? "#047857" : "#dc2626",
            color: "#ffffff",
            weight: 2,
            fillOpacity: 1
          });
        },
        onEachFeature: function (f, layer) {
          var p = f.properties;
          var container = document.createElement("div");
          container.innerHTML =
            "<b>" + p.nama_sman + "</b><br>" +
            "Status: <b>" + p.status_sekolah + "</b> (" + formatNum(p.radius_zonasi_m) + " m)<br>" +
            "NPSN: " + p.npsn + "<br>" +
            "Kecamatan (PiP): " + p.kec_resmi + "<br>" +
            "<small>" + (p.alamat || "-") + "</small>";

          var actions = document.createElement("div");
          actions.className = "popup-actions";

          var btnEdit = document.createElement("button");
          btnEdit.className = "btn-pop-edit";
          btnEdit.textContent = "Edit";
          btnEdit.addEventListener("click", function () {
            map.closePopup();
            openSchoolModal(p);
          });

          var btnDel = document.createElement("button");
          btnDel.className = "btn-pop-del";
          btnDel.textContent = "Hapus";
          btnDel.addEventListener("click", function () {
            map.closePopup();
            deleteSchoolById(p.id, p.nama_sman);
          });

          actions.appendChild(btnEdit);
          actions.appendChild(btnDel);
          container.appendChild(actions);
          layer.bindPopup(container);
        }
      }).addTo(smanLayer);
    }
  }

  function renderActiveMode() {
    var tb = document.getElementById("timeBar");
    if (state.mode === "p5") tb.classList.add("visible");
    else {
      tb.classList.remove("visible");
      stopPlay();
    }
    var chkJalan = document.getElementById("chkJalan");
    if (state.mode === "p1") {
      if (!map.hasLayer(jalanLayer)) map.addLayer(jalanLayer);
      if (chkJalan) chkJalan.checked = true;
    }
    renderMainPolygons();
    renderP3Circles();
    renderLegend();
    if (state.selectedNamobj && state.kecData) {
      var found = state.kecData.features.find(function (f) { return f.properties.NAMOBJ === state.selectedNamobj; });
      if (found) showKecDetail(found.properties);
    }
  }

  function renderLegend() {
    var box = document.getElementById("legendBox");
    var html = "";
    if (state.mode === "p1") {
      html += "<h4>Lokasi &amp; Jaringan Jalan (P1)</h4>";
      html += "<div class='leg-item'><span style='width:16px;height:3px;background:#b91c1c;display:inline-block;'></span> Jalan Arteri</div>";
      html += "<div class='leg-item'><span style='width:16px;height:2px;background:#ea580c;display:inline-block;'></span> Jalan Kolektor</div>";
      html += itemSwatch("#f1f5f9", "Batas 20 Kecamatan");
    } else if (state.mode === "p4") {
      html += "<h4>Prioritas USB SMAN (P4)</h4>";
      html += itemSwatch("#b30000", "Tinggi (Skor &ge; 2,30)");
      html += itemSwatch("#fd8d3c", "Sedang (1,70 &ndash; 2,29)");
      html += itemSwatch("#fef0d9", "Rendah (&lt; 1,70)");
    } else if (state.mode === "p5") {
      var yr = state.years[state.currentYearIdx] || 2024;
      html += "<h4>Kepadatan " + yr + " (P5)</h4>";
      html += itemSwatch("#08306b", "&gt; 12.000 jiwa/km&sup2;");
      html += itemSwatch("#2171b5", "9.001 &ndash; 12.000");
      html += itemSwatch("#4292c6", "6.001 &ndash; 9.000");
      html += itemSwatch("#9ecae1", "4.001 &ndash; 6.000");
      html += itemSwatch("#deebf7", "&le; 4.000 jiwa/km&sup2;");
    } else if (state.mode === "p2") {
      html += "<h4>Ketersediaan SMAN (P2)</h4>";
      html += itemSwatch("#93c5fd", "Memiliki SMAN");
      html += itemSwatch("#fdba74", "Blank Spot (0 SMAN)");
    } else if (state.mode === "p3") {
      html += "<h4>Penduduk (P3 Proporsional)</h4>";
      html += "<div class='leg-item'><span class='leg-circle' style='width:18px;height:18px'></span> &gt; 72.500 jiwa</div>";
      html += "<div class='leg-item'><span class='leg-circle' style='width:14px;height:14px'></span> 49.501 &ndash; 72.500</div>";
      html += "<div class='leg-item'><span class='leg-circle' style='width:9px;height:9px'></span> &le; 49.500 jiwa</div>";
    }
    html += "<div style='height:1px;background:rgba(15,23,42,0.1);margin:7px 0;'></div>";
    html += "<div class='leg-item'><span class='leg-circle' style='width:10px;height:10px;background:#dc2626;'></span> SMAN Eksisting</div>";
    html += "<div class='leg-item'><span class='leg-circle' style='width:10px;height:10px;background:#047857;'></span> Rencana USB</div>";
    html += "<div class='leg-item'><span class='leg-swatch' style='background:rgba(59,130,246,0.12);border:1.5px dashed #1d4ed8;'></span> Buffer 2 km</div>";
    box.innerHTML = html;
  }

  function itemSwatch(color, label) {
    return "<div class='leg-item'><span class='leg-swatch' style='background:" + color + ";'></span> " + label + "</div>";
  }

  // ==================== RIGHT INSPECTOR & UPGRADED CHART ====================
  function showKecDetail(p) {
    var rightDock = document.getElementById("rightDock");
    rightDock.classList.remove("hidden");

    var yr = state.years[state.currentYearIdx] || p.tahun_terbaru;
    var rec = (p._series && p._series[yr]) || { pop: p.pddk_terbaru, kpdt: p.kpdt_terbaru };
    var pCls = p.prioritas === "Prioritas Tinggi" ? "prio-tinggi" : p.prioritas === "Prioritas Sedang" ? "prio-sedang" : "prio-rendah";

    document.getElementById("inspKecName").textContent = "Kec. " + p.kecamatan;
    var badge = document.getElementById("inspPrioBadge");
    badge.className = "prio-pill " + pCls;
    badge.textContent = p.skor_akhir.toFixed(2) + " / 3.00";

    document.getElementById("kecDetail").innerHTML =
      "<div class='kpi-cell'><small>Penduduk (" + yr + ")</small><strong>" + formatNum(rec.pop) + "</strong></div>" +
      "<div class='kpi-cell'><small>Kepadatan (" + yr + ")</small><strong>" + formatNum(rec.kpdt) + "/km&sup2;</strong></div>" +
      "<div class='kpi-cell'><small>Titik SMAN (PiP)</small><strong>" + p.jml_sman + " unit</strong></div>" +
      "<div class='kpi-cell'><small>Blank Spot &gt;2 km</small><strong>" + p.pct_blankspot + "%</strong></div>" +
      "<div class='kpi-cell'><small>Murid SMP Suplai</small><strong>" + formatNum(p.smp_total) + "</strong></div>" +
      "<div class='kpi-cell'><small>Status Prioritas</small><strong>" + p.prioritas.replace("Prioritas ", "") + "</strong></div>";

    drawTrendChart(p);
  }

  function drawTrendChart(p) {
    var canvas = document.getElementById("trendChart");
    var ctx = canvas.getContext("2d");
    var w = canvas.width;
    var h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    var yrs = state.years;
    if (!yrs.length) return;
    var vals = yrs.map(function (y) {
      return ((p._series && p._series[y]) || { kpdt: p.kpdt_terbaru }).kpdt;
    });

    var minV = Math.min.apply(null, vals) * 0.92;
    var maxV = Math.max.apply(null, vals) * 1.07;
    if (maxV === minV) maxV = minV + 100;

    var padL = 44, padR = 20, padT = 16, padB = 24;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    // Horizontal dashed gridlines
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    [0, 0.5, 1].forEach(function (ratio) {
      var gy = padT + plotH * ratio;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();

      var tickVal = Math.round(maxV - (maxV - minV) * ratio);
      ctx.fillStyle = "#64748b";
      ctx.font = "10px JetBrains Mono, monospace";
      ctx.textAlign = "right";
      ctx.fillText(tickVal.toLocaleString("id-ID"), padL - 6, gy + 3);
    });
    ctx.setLineDash([]);

    var pts = vals.map(function (v, idx) {
      return {
        x: padL + (yrs.length === 1 ? plotW / 2 : (idx / (yrs.length - 1)) * plotW),
        y: padT + plotH - ((v - minV) / (maxV - minV)) * plotH,
        v: v,
        yr: yrs[idx]
      };
    });

    // Soft area fill gradient
    var grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, "rgba(29, 78, 216, 0.20)");
    grad.addColorStop(1, "rgba(29, 78, 216, 0.0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, padT + plotH);
    pts.forEach(function (pt) { ctx.lineTo(pt.x, pt.y); });
    ctx.lineTo(pts[pts.length - 1].x, padT + plotH);
    ctx.closePath();
    ctx.fill();

    // Crisp trend line
    ctx.strokeStyle = "#1d4ed8";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    pts.forEach(function (pt, idx) {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();

    // Points & X-axis labels
    pts.forEach(function (pt, idx) {
      var isActive = idx === state.currentYearIdx && state.mode === "p5";
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = isActive ? "#b91c1c" : "#1d4ed8";
      ctx.lineWidth = isActive ? 2.5 : 2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isActive ? 4.2 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isActive ? "#0f172a" : "#64748b";
      ctx.font = (isActive ? "600 " : "") + "10px JetBrains Mono, monospace";
      ctx.textAlign = "center";
      ctx.fillText(String(pt.yr), pt.x, padT + plotH + 15);
    });
    ctx.textAlign = "left";
  }

  function renderPriorityList() {
    if (!state.kecData) return;
    var sorted = state.kecData.features.slice().sort(function (a, b) {
      return b.properties.skor_akhir - a.properties.skor_akhir || b.properties.pddk_terbaru - a.properties.pddk_terbaru;
    });
    var container = document.getElementById("topPriorityList");
    container.innerHTML = "";
    sorted.slice(0, 6).forEach(function (f, idx) {
      var p = f.properties;
      var row = document.createElement("div");
      row.className = "prio-row";
      var cls = p.prioritas === "Prioritas Tinggi" ? "prio-tinggi" : p.prioritas === "Prioritas Sedang" ? "prio-sedang" : "prio-rendah";
      row.innerHTML =
        "<span><b>" + (idx + 1) + ". " + p.kecamatan + "</b> <small>&middot; " + p.jml_sman + " SMAN &middot; " + p.pct_blankspot + "% blank</small></span>" +
        "<span class='prio-pill " + cls + "'>" + p.skor_akhir.toFixed(2) + "</span>";
      row.addEventListener("click", function () {
        state.selectedNamobj = p.NAMOBJ;
        renderMainPolygons();
        showKecDetail(p);
        var bounds = L.geoJSON(f).getBounds();
        map.flyToBounds(bounds, { padding: [70, 70], duration: 0.65 });
      });
      container.appendChild(row);
    });
  }

  function populateDemoDropdown() {
    if (!state.kecData) return;
    var sel = document.getElementById("selDemoKec");
    var prevVal = sel.value;
    sel.innerHTML = "";
    state.kecData.features
      .slice()
      .sort(function (a, b) { return b.properties.skor_akhir - a.properties.skor_akhir; })
      .forEach(function (f) {
        var p = f.properties;
        var opt = document.createElement("option");
        opt.value = p.NAMOBJ;
        opt.textContent = p.kecamatan + " (" + p.skor_akhir.toFixed(2) + ")";
        sel.appendChild(opt);
      });
    if (prevVal) sel.value = prevVal;
  }

  function updateTimeTicks() {
    var slider = document.getElementById("yearSlider");
    slider.max = String(Math.max(0, state.years.length - 1));
    slider.value = String(state.currentYearIdx);
    document.getElementById("lblYear").textContent = String(state.years[state.currentYearIdx] || 2024);

    var ticks = document.getElementById("yearTicks");
    ticks.innerHTML = state.years.map(function (y) { return "<span>" + y + "</span>"; }).join("");
  }

  function stopPlay() {
    if (state.playTimer) {
      clearInterval(state.playTimer);
      state.playTimer = null;
      document.getElementById("btnPlay").innerHTML =
        "<svg viewBox='0 0 24 24' fill='currentColor' width='12' height='12'><polygon points='5 3 19 12 5 21 5 3'/></svg><span>Putar Tren</span>";
    }
  }

  // ==================== INTERAKSI PETA ====================
  function setInteractionMode(mode) {
    state.interactionMode = mode;
    var btnAdd = document.getElementById("btnAddSchoolMode");
    var btnQuery = document.getElementById("btnQueryRadius");

    btnAdd.classList.toggle("active-mode", mode === "add_school");
    btnAdd.querySelector("span").textContent = mode === "add_school" ? "Klik Lokasi di Peta..." : "+ Tambah di Peta";

    btnQuery.classList.toggle("active-mode", mode === "query_radius");
    btnQuery.querySelector("span").textContent = mode === "query_radius" ? "Klik Titik Uji..." : "Cek Titik di Peta";

    map.getContainer().style.cursor = mode ? "crosshair" : "";
  }

  function handleMapInteractionClick(latlng) {
    var currentMode = state.interactionMode;
    setInteractionMode(null);

    if (currentMode === "add_school") {
      var nextNum = ((state.smanData && state.smanData.features.length) || 17) + 1;
      openSchoolModal({
        id: "",
        nama_sman: "SMAN " + nextNum + " Bandar Lampung (Usulan)",
        npsn: "USULAN-" + nextNum,
        alamat: "Lokasi Rencana USB Hasil Analisis WebGIS",
        status_sekolah: "Rencana USB",
        lat: Number(latlng.lat.toFixed(6)),
        lon: Number(latlng.lng.toFixed(6)),
        radius_zonasi_m: 2000
      });
    } else if (currentMode === "query_radius") {
      runSpatialRadiusQuery(latlng.lat, latlng.lng);
    }
  }

  map.on("click", function (e) {
    if (state.interactionMode) handleMapInteractionClick(e.latlng);
  });

  function runSpatialRadiusQuery(lat, lng) {
    var rad = Number(document.getElementById("selQueryRadius").value) || 2000;
    queryLayer.clearLayers();
    L.circle([lat, lng], {
      radius: rad,
      color: "#1d4ed8",
      weight: 2,
      dashArray: "5,4",
      fillColor: "#3b82f6",
      fillOpacity: 0.14
    }).addTo(queryLayer);
    L.circleMarker([lat, lng], {
      radius: 6,
      fillColor: "#1d4ed8",
      color: "#fff",
      weight: 2,
      fillOpacity: 1
    }).addTo(queryLayer);

    var box = document.getElementById("radiusResult");
    box.classList.remove("hidden");
    box.innerHTML = "Menjalankan query spasial PostgreSQL...";

    apiFetch("/api/spatial/radius?lat=" + lat + "&lng=" + lng + "&radius=" + rad)
      .then(function (res) {
        var kecText = res.kecamatan ? res.kecamatan.nama_kecamatan : "Di Luar Wilayah Studi";
        var nearestText = res.nearestSchool
          ? res.nearestSchool.nama_sman + " (" + formatNum(res.nearestSchool.jarak_m) + " m)"
          : "-";
        var listHtml = res.schoolsInRadius.length
          ? res.schoolsInRadius
              .map(function (s) { return "<li>" + s.nama_sman + " &mdash; <b>" + formatNum(s.jarak_m) + " m</b></li>"; })
              .join("")
          : "<li><i>Tidak ada SMAN dalam radius " + formatNum(rad) + " m</i></li>";

        box.innerHTML =
          "<b>Kecamatan (PiP):</b> " + kecText + "<br>" +
          "<b>Status Zonasi:</b> " + res.statusZonasi + "<br>" +
          "<b>SMAN Terdekat:</b> " + nearestText + "<br>" +
          "<b>Dalam Radius " + formatNum(rad) + " m (" + res.countInRadius + "):</b>" +
          "<ul style='padding-left:16px;margin-top:3px;'>" + listHtml + "</ul>";
      })
      .catch(function (err) {
        box.innerHTML = "<span style='color:#b91c1c;'>Error: " + err.message + "</span>";
      });
  }

  // ==================== MODAL & CRUD SEKOLAH ====================
  function openModal(id) { document.getElementById(id).classList.remove("hidden"); }
  function closeModal(id) { document.getElementById(id).classList.add("hidden"); }
  document.querySelectorAll("[data-close]").forEach(function (btn) {
    btn.addEventListener("click", function () { closeModal(btn.getAttribute("data-close")); });
  });
  document.querySelectorAll(".modal").forEach(function (overlay) {
    overlay.addEventListener("click", function (ev) {
      if (ev.target === overlay) overlay.classList.add("hidden");
    });
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") {
      document.querySelectorAll(".modal").forEach(function (m) { m.classList.add("hidden"); });
    }
  });

  function openSchoolModal(school) {
    var isEdit = Boolean(school && school.id);
    document.getElementById("schoolModalTitle").textContent = isEdit
      ? "Edit Data SMAN #" + school.id
      : "Tambah Titik SMAN ke PostgreSQL";
    document.getElementById("frmSchoolId").value = isEdit ? String(school.id) : "";
    document.getElementById("frmSchoolName").value = (school && school.nama_sman) || "";
    document.getElementById("frmSchoolNpsn").value = (school && school.npsn) || "USULAN";
    document.getElementById("frmSchoolStatus").value = (school && school.status_sekolah) || "Rencana USB";
    document.getElementById("frmSchoolAlamat").value = (school && school.alamat) || "";
    document.getElementById("frmSchoolLat").value = school && school.lat ? school.lat : "-5.410000";
    document.getElementById("frmSchoolLng").value = school && school.lon ? school.lon : "105.280000";
    document.getElementById("frmSchoolRadius").value = (school && school.radius_zonasi_m) || 2000;
    openModal("schoolModal");
  }

  document.getElementById("schoolForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var id = document.getElementById("frmSchoolId").value;
    var body = {
      nama_sman: document.getElementById("frmSchoolName").value,
      npsn: document.getElementById("frmSchoolNpsn").value,
      status_sekolah: document.getElementById("frmSchoolStatus").value,
      alamat: document.getElementById("frmSchoolAlamat").value,
      latitude: Number(document.getElementById("frmSchoolLat").value),
      longitude: Number(document.getElementById("frmSchoolLng").value),
      radius_zonasi_m: Number(document.getElementById("frmSchoolRadius").value)
    };

    var url = id ? "/api/schools/" + id : "/api/schools";
    var method = id ? "PUT" : "POST";

    apiFetch(url, {
      method: method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    })
      .then(function (res) {
        closeModal("schoolModal");
        applyBootstrap(res.bootstrap);
        setStatus((id ? "Diperbarui: " : "Ditambahkan: ") + body.nama_sman + " (DB terupdate).", false);
      })
      .catch(function (err) {
        setStatus(err.message, true);
      });
  });

  function deleteSchoolById(id, name) {
    if (!confirm("Hapus '" + name + "' dari database PostgreSQL? Skor prioritas kecamatan akan dihitung ulang.")) return;
    apiFetch("/api/schools/" + id, { method: "DELETE" })
      .then(function (res) {
        applyBootstrap(res.bootstrap);
        setStatus("Dihapus: " + name + " (zonasi diperbarui).", false);
      })
      .catch(function (err) { setStatus(err.message, true); });
  }

  function renderSchoolTable() {
    var tbody = document.getElementById("schoolTableBody");
    if (!tbody || !state.smanData) return;
    var q = (document.getElementById("txtSearchSchool").value || "").toLowerCase();
    var rows = state.smanData.features.filter(function (f) {
      var p = f.properties;
      return !q || p.nama_sman.toLowerCase().indexOf(q) !== -1 || p.kec_resmi.toLowerCase().indexOf(q) !== -1;
    });

    tbody.innerHTML = "";
    rows.forEach(function (f) {
      var p = f.properties;
      var tr = document.createElement("tr");
      tr.innerHTML =
        "<td><b>" + p.nama_sman + "</b><br><small style='color:#64748b'>NPSN: " + p.npsn + "</small></td>" +
        "<td>" + p.status_sekolah + "</td>" +
        "<td>" + p.kec_resmi + "</td>" +
        "<td>" + formatNum(p.radius_zonasi_m) + " m</td>" +
        "<td style='text-align:right;white-space:nowrap;'></td>";

      var tdAct = tr.lastElementChild;
      var btnE = document.createElement("button");
      btnE.className = "btn btn-outline";
      btnE.style.padding = "4px 9px";
      btnE.style.fontSize = "11px";
      btnE.style.marginRight = "4px";
      btnE.textContent = "Edit";
      btnE.addEventListener("click", function () {
        closeModal("schoolListModal");
        openSchoolModal(p);
      });

      var btnD = document.createElement("button");
      btnD.className = "btn btn-danger-soft";
      btnD.style.padding = "4px 9px";
      btnD.style.fontSize = "11px";
      btnD.textContent = "Hapus";
      btnD.addEventListener("click", function () {
        deleteSchoolById(p.id, p.nama_sman);
      });

      tdAct.appendChild(btnE);
      tdAct.appendChild(btnD);
      tbody.appendChild(tr);
    });
  }

  // ==================== EVENT LISTENERS ====================
  document.querySelectorAll("input[name='mapMode']").forEach(function (radio) {
    radio.addEventListener("change", function () {
      document.querySelectorAll(".mode-option").forEach(function (el) { el.classList.remove("active"); });
      radio.closest(".mode-option").classList.add("active");
      state.mode = radio.value;
      renderActiveMode();
    });
  });

  document.querySelectorAll("#basemapGroup .seg-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll("#basemapGroup .seg-btn").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      var key = btn.getAttribute("data-basemap");
      if (currentBasemap) map.removeLayer(currentBasemap);
      currentBasemap = basemaps[key].addTo(map);
    });
  });

  document.getElementById("chkSman").addEventListener("change", function (e) {
    if (e.target.checked) map.addLayer(smanLayer);
    else map.removeLayer(smanLayer);
  });
  document.getElementById("chkBuffer").addEventListener("change", function (e) {
    if (e.target.checked) map.addLayer(bufferLayer);
    else map.removeLayer(bufferLayer);
  });
  document.getElementById("chkJalan").addEventListener("change", function (e) {
    if (e.target.checked) { map.addLayer(jalanLayer); jalanLayer.bringToFront(); }
    else map.removeLayer(jalanLayer);
  });

  document.getElementById("yearSlider").addEventListener("input", function (e) {
    state.currentYearIdx = parseInt(e.target.value, 10);
    document.getElementById("lblYear").textContent = String(state.years[state.currentYearIdx]);
    renderActiveMode();
  });

  document.getElementById("btnPlay").addEventListener("click", function () {
    if (state.playTimer) {
      stopPlay();
      return;
    }
    document.getElementById("btnPlay").innerHTML =
      "<svg viewBox='0 0 24 24' fill='currentColor' width='12' height='12'><rect x='6' y='4' width='4' height='16'/><rect x='14' y='4' width='4' height='16'/></svg><span>Jeda</span>";
    state.playTimer = setInterval(function () {
      state.currentYearIdx = (state.currentYearIdx + 1) % state.years.length;
      updateTimeTicks();
      renderActiveMode();
    }, 1100);
  });

  document.getElementById("btnAddSchoolMode").addEventListener("click", function () {
    setInteractionMode(state.interactionMode === "add_school" ? null : "add_school");
  });

  document.getElementById("btnQueryRadius").addEventListener("click", function () {
    setInteractionMode(state.interactionMode === "query_radius" ? null : "query_radius");
  });

  document.getElementById("btnResetSimSchools").addEventListener("click", function () {
    apiFetch("/api/schools/simulasi", { method: "DELETE" })
      .then(function (res) {
        applyBootstrap(res.bootstrap);
        queryLayer.clearLayers();
        document.getElementById("radiusResult").classList.add("hidden");
        setStatus("Dibersihkan " + res.deletedCount + " titik usulan simulasi.", false);
      })
      .catch(function (err) { setStatus(err.message, true); });
  });

  function switchToP5(year, targetNam) {
    state.mode = "p5";
    document.querySelectorAll("input[name='mapMode']").forEach(function (r) {
      r.checked = r.value === "p5";
      r.closest(".mode-option").classList.toggle("active", r.checked);
    });
    if (year && state.years.indexOf(year) !== -1) state.currentYearIdx = state.years.indexOf(year);
    if (targetNam) state.selectedNamobj = targetNam;
    updateTimeTicks();
    renderActiveMode();
  }

  document.getElementById("btnAddPeriod").addEventListener("click", function () {
    var tahun = parseInt(document.getElementById("inpNewYear").value, 10);
    var namobj = document.getElementById("selDemoKec").value;
    var jumlah_penduduk = parseInt(document.getElementById("inpNewPop").value, 10);
    apiFetch("/api/periods", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tahun: tahun, namobj: namobj, jumlah_penduduk: jumlah_penduduk })
    })
      .then(function (res) {
        applyBootstrap(res.bootstrap);
        switchToP5(tahun, namobj);
        document.getElementById("inpNewYear").value = tahun + 1;
        setStatus("Periode " + tahun + " tersimpan di PostgreSQL.", false);
      })
      .catch(function (err) { setStatus(err.message, true); });
  });

  document.getElementById("btnEditPeriod").addEventListener("click", function () {
    var tahun = parseInt(document.getElementById("inpNewYear").value, 10);
    var namobj = document.getElementById("selDemoKec").value;
    var jumlah_penduduk = parseInt(document.getElementById("inpNewPop").value, 10);
    apiFetch("/api/periods", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tahun: tahun, namobj: namobj, jumlah_penduduk: jumlah_penduduk })
    })
      .then(function (res) {
        applyBootstrap(res.bootstrap);
        switchToP5(tahun, namobj);
        setStatus("Penduduk " + namobj + " (" + tahun + ") diperbarui di DB.", false);
      })
      .catch(function (err) { setStatus(err.message, true); });
  });

  document.getElementById("btnDeletePeriod").addEventListener("click", function () {
    var tahun = parseInt(document.getElementById("inpNewYear").value, 10);
    if (!confirm("Hapus seluruh data penduduk tahun " + tahun + " dari database PostgreSQL?")) return;
    apiFetch("/api/periods/" + tahun, { method: "DELETE" })
      .then(function (res) {
        applyBootstrap(res.bootstrap);
        switchToP5(state.years[state.years.length - 1]);
        setStatus("Periode tahun " + tahun + " dihapus dari PostgreSQL.", false);
      })
      .catch(function (err) { setStatus(err.message, true); });
  });

  document.getElementById("btnManageSchools").addEventListener("click", function () {
    renderSchoolTable();
    openModal("schoolListModal");
  });
  document.getElementById("txtSearchSchool").addEventListener("input", renderSchoolTable);
  document.getElementById("btnNewSchoolFromModal").addEventListener("click", function () {
    closeModal("schoolListModal");
    openSchoolModal(null);
  });
  document.getElementById("btnInfoSource").addEventListener("click", function () { openModal("infoModal"); });

  loadBootstrap();
});
