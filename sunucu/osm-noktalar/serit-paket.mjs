// ham/nesne-serit.json (OSM lanes etiketli yollar, Türkiye) → harita3d/veri/serit.bin.gz
// Her yol boyunca ~90 m'de bir örnek nokta (z13 karo grupları, kayıt 6 bayt)
// Motor (src/serit.js) yol parçasının orta noktasına yakın örneği (yanal ≤7 m, boyuna ≤55 m, yön uyumlu) bulur → gerçek şerit sayısı.
import { readFileSync, writeFileSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
const el = JSON.parse(readFileSync('ham/nesne-serit.json', 'utf8')).elements;
const R = 6371000, rad = Math.PI / 180;
const uz = (a, b) => { const x = (b.lon - a.lon) * rad * Math.cos((a.lat + b.lat) / 2 * rad), y = (b.lat - a.lat) * rad; return Math.hypot(x, y) * R; };
const yon = (a, b) => { const x = (b.lon - a.lon) * Math.cos((a.lat + b.lat) / 2 * rad), y = b.lat - a.lat; let d = Math.atan2(x, y) / rad; d = ((d % 360) + 360) % 360; return Math.min(179, Math.floor(d / 2)); };   // SRT3: tam yön (çizim yönü)
const kayit = []; let yolSay = 0;
for (const e of el) {
  const t = e.tags || {}, g = e.geometry; if (!g || g.length < 2) continue;
  const n = parseInt(t.lanes, 10); if (!Number.isFinite(n) || n < 1 || n > 12) continue;
  const h = String(t.highway || ''); if (/^(footway|path|cycleway|steps|pedestrian|construction|proposed)$/.test(h)) continue;
  const tekYon = t.oneway === 'yes' || t.oneway === '1' || t.oneway === '-1' || t.junction === 'roundabout' || h === 'motorway' ? 1 : 0;
  // ileri/geri (OSM çizim yönüne göre): lanes:forward / lanes:backward; tek yönde oneway=-1 ise tüm şeritler 'geri'
  const fw = parseInt(t['lanes:forward'], 10), bw = parseInt(t['lanes:backward'], 10);
  let ib = 0;
  if (tekYon) ib = t.oneway === '-1' ? (Math.min(15, n) << 4) : Math.min(15, n);
  else if (Number.isFinite(fw) && Number.isFinite(bw) && fw >= 0 && bw >= 0) ib = Math.min(15, fw) | (Math.min(15, bw) << 4);
  else if (Number.isFinite(fw) && fw >= 0 && fw < n) ib = Math.min(15, fw) | (Math.min(15, n - fw) << 4);
  else if (Number.isFinite(bw) && bw >= 0 && bw < n) ib = Math.min(15, n - bw) | (Math.min(15, bw) << 4);
  yolSay++;
  let birikim = 30;   // ilk örnek 30 m içeride
  for (let i = 1; i < g.length; i++) {
    const l = uz(g[i - 1], g[i]); if (l < 0.5) continue;
    const y = yon(g[i - 1], g[i]);
    while (birikim <= l) { const f = birikim / l; kayit.push([Math.round((g[i - 1].lat + (g[i].lat - g[i - 1].lat) * f) * 1e6), Math.round((g[i - 1].lon + (g[i].lon - g[i - 1].lon) * f) * 1e6), n, tekYon, y, ib]); birikim += 60; }
    birikim -= l;
  }
  // kısa yol (hiç örnek düşmediyse): orta nokta
  let top = 0; for (let i = 1; i < g.length; i++) top += uz(g[i - 1], g[i]);
  if (top < 30) { const i = Math.max(1, g.length >> 1); kayit.push([Math.round((g[i - 1].lat + g[i].lat) / 2 * 1e6), Math.round((g[i - 1].lon + g[i].lon) / 2 * 1e6), n, tekYon, yon(g[i - 1], g[i]), ib]); }
}
// Sıkı paket: z13 karo başına grup; karo içi konum 2×u16 → kayıt 6 bayt. Başlık 'SRT2', karo sayısı u32;
// karo: tx u16, ty u16, adet u32; kayıt: px u16, py u16, (şerit | tekYön<<7) u8, yön/2 u8 (0–359°, çizim yönü), (ileri | geri<<4) u8
// SRT3 (8 Ara 2026): örnek aralığı 90 → 60 m; ileri/geri şerit ayrı (asimetrik yol: 2 gidiş + 1 geliş)
const Z = 13, N = 1 << Z, grup = new Map();
for (const k of kayit) {
  const lat = k[0] / 1e6, lon = k[1] / 1e6, r = lat * Math.PI / 180;
  const fx = (lon + 180) / 360 * N, fy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * N;
  const tx = Math.floor(fx), ty = Math.floor(fy), a = tx * 65536 + ty;
  let l = grup.get(a); if (!l) grup.set(a, l = []);
  l.push([Math.min(65535, Math.round((fx - tx) * 65536)), Math.min(65535, Math.round((fy - ty) * 65536)), Math.min(127, k[2]) | (k[3] << 7), k[4], k[5]]);
}
let boyut = 8; for (const l of grup.values()) boyut += 8 + l.length * 7;
const buf = Buffer.alloc(boyut); buf.write('SRT3', 0, 'latin1'); buf.writeUInt32LE(grup.size, 4);
let o = 8;
for (const [a, l] of [...grup.entries()].sort((p, q) => p[0] - q[0])) {
  l.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  buf.writeUInt16LE(Math.floor(a / 65536), o); buf.writeUInt16LE(a % 65536, o + 2); buf.writeUInt32LE(l.length, o + 4); o += 8;
  for (const k of l) { buf.writeUInt16LE(k[0], o); buf.writeUInt16LE(k[1], o + 2); buf.writeUInt8(k[2], o + 4); buf.writeUInt8(k[3], o + 5); buf.writeUInt8(k[4], o + 6); o += 7; }
}
const gz = gzipSync(buf, { level: 9 });
writeFileSync('../../harita3d/veri/serit.bin.gz', gz);
console.log('yol', yolSay, 'örnek', kayit.length, 'karo', grup.size, 'ham KB', Math.round(buf.length / 1024), 'gz KB', Math.round(gz.length / 1024));
