/**
 * Server Express Lokal & Render.com entrypoint.
 * Menyajikan frontend statis (/public) sekaligus API PostgreSQL (/api/*).
 */
const path = require("path");
const express = require("express");
const app = require("./api/index");

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`WebGIS Zonasi SMAN Bandar Lampung berjalan di http://localhost:${PORT}`);
});
