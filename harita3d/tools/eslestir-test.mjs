#!/usr/bin/env node
// Harita eşleştirme dünya testi (7 Ara 2026, Serkan: "tüm dünyada hatasız olmalı").
// Her şehirde gerçek bir Valhalla rotası alınır, rota boyunca z14 karoları indirilir, rotaEslestir çalıştırılır ve ölçülür:
//  oran    : yola oturan örnek payı (≥ 0,90 beklenir)
//  sapma   : eşleşen çizginin özgün rotaya uzaklığı (ort / %95 / en çok) — büyükse yanlış yola oturmuş
//  boy     : eşleşen çizgi boyu / rota boyu (1,00 ± 0,03 beklenir; büyükse dolanma, küçükse kestirme)
//  geri    : 120°'den keskin geri dönüş sayısı (0 beklenir; zikzak işareti)
//  sicrama : 25 m'den uzun düz bağlantı (yol dışı atlama) sayısı
// Çalıştır: node tools/eslestir-test.mjs [ad]
import { mvtCoz } from '../src/mvt.js';
import { Yerel, karoSinir, karoNo } from '../src/koord.js';
import { temizle, cizgiKirp } from '../src/geom2d.js';
import { yolGenisligi, yolSinifi } from '../src/yolsinif.js';
import { rotaEslestir } from '../src/eslestir.js';

const ROTALAR = [
  ['istanbul-taksim-galata', 41.0369, 28.9850, 41.0256, 28.9741],
  ['istanbul-otoyol', 41.0680, 29.0100, 41.0450, 29.0340],
  ['dalaman', 36.7708, 28.8010, 36.7130, 28.7920],
  ['berlin', 52.5200, 13.4050, 52.5075, 13.3760],
  ['londra-sol-trafik', 51.5074, -0.1278, 51.5155, -0.0920],
  ['paris-etoile-doner', 48.8698, 2.3075, 48.8760, 2.2830],
  ['new-york', 40.7580, -73.9855, 40.7420, -74.0040],
  ['tokyo-sol-trafik', 35.6812, 139.7671, 35.6586, 139.7454],
  ['los-angeles-otoyol', 34.0522, -118.2437, 34.0900, -118.3300],
  ['amsterdam', 52.3730, 4.8930, 52.3580, 4.8810],
  ['moskova', 55.7558, 37.6173, 55.7440, 37.5660],
  ['milton-keynes-doner', 52.0406, -0.7594, 52.0250, -0.7300],
];
const Z = 14;
const sec = process.argv[2];

function polyline6(s) {
  const out = []; let i = 0, lat = 0, lng = 0;
  while (i < s.length) {
    for (const k of [0, 1]) { let b, sh = 0, r = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20); const d = (r & 1) ? ~(r >> 1) : (r >> 1); if (k === 0) lat += d; else lng += d; }
    out.push([lat / 1e6, lng / 1e6]);
  }
  return out;
}
const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const sablon = tj.tiles[0];

async function karoYollari(yerel, x, y) {
  const url = sablon.replace('{z}', Z).replace('{x}', x).replace('{y}', y);
  const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
  if (!buf.length) return [];
  const yol = mvtCoz(buf).katmanlar.get('transportation'); if (!yol) return [];
  const sinir = karoSinir(Z, x, y), o = sinir.boyut / (yol.extent || 4096);
  const d = (px, py) => yerel.mercYerel(sinir.x0 + px * o, sinir.yUst - py * o);
  const out = [];
  for (const oz of yol.ozellikler) {
    if (oz.tur !== 2) continue;
    const sinif = yolSinifi(oz.ozellikler); if (!sinif) continue;
    const yariGen = yolGenisligi(sinif, oz.ozellikler) / 2;
    for (const c of oz.geometri) for (const parca of cizgiKirp(c, yol.extent || 4096)) {
      const pts = temizle(parca.pts.map((q) => d(q[0], q[1]))); if (pts.length < 2) continue;
      out.push({ pts, yariGen, sinif, oneway: oz.ozellikler.oneway, ad: oz.ozellikler.name || oz.ozellikler.ref || null, tunel: oz.ozellikler.brunnel === 'tunnel', kopru: oz.ozellikler.brunnel === 'bridge' });
    }
  }
  return out;
}
const parcayaD = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9; let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); };

let kotu = 0;
for (const [ad, la0, lo0, la1, lo1] of ROTALAR) {
  if (sec && !ad.includes(sec)) continue;
  const yanit = await (await fetch('https://valhalla1.openstreetmap.de/route', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locations: [{ lat: la0, lon: lo0 }, { lat: la1, lon: lo1 }], costing: 'auto' }) })).json();
  const sekil = yanit.trip?.legs?.flatMap((l) => polyline6(l.shape));
  if (!sekil || sekil.length < 2) { console.log(ad, 'ROTA YOK'); kotu++; continue; }
  const yerel = new Yerel(la0, lo0);
  const ham = sekil.map(([la, lo]) => yerel.konum(la, lo));
  // 6 m'de bir örnekle (köşeler korunur)
  const sp = [ham[0]];
  for (let i = 1; i < ham.length; i++) { const a = ham[i - 1], b = ham[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.floor(d / 6); for (let j = 1; j <= m; j++) { const t = j / (m + 1); sp.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } sp.push(b); }
  const karolar = new Set(); for (const [la, lo] of sekil) { const [x, y] = karoNo(la, lo, Z); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) karolar.add((x + dx) + '/' + (y + dy)); }
  // yalnız rotanın geçtiği karolar + komşuları çok olabilir: rotanın geçtiği karolarla yetin
  const gecen = new Set(sekil.map(([la, lo]) => karoNo(la, lo, Z).slice(0, 2).join('/')));
  const dizin = [];
  for (const k of gecen) { const [x, y] = k.split('/').map(Number); dizin.push(...await karoYollari(yerel, x, y)); }
  const t0 = performance.now();
  const e = rotaEslestir(sp, dizin);
  const ms = performance.now() - t0;
  if (!e) { console.log(ad.padEnd(26), 'EŞLEŞMEDİ'); kotu++; continue; }
  const P = e.pts;
  const sapma = P.map((p) => { let en = Infinity; for (let i = 1; i < ham.length; i++) { const d = parcayaD(p, ham[i - 1], ham[i]); if (d < en) en = d; } return en; }).sort((a, b) => a - b);
  const boy = (q) => { let t = 0; for (let i = 1; i < q.length; i++) t += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); return t; };
  let geri = 0, sicrama = 0;
  for (let i = 1; i < P.length - 1; i++) {
    const ax = P[i][0] - P[i - 1][0], az = P[i][1] - P[i - 1][1], bx = P[i + 1][0] - P[i][0], bz = P[i + 1][1] - P[i][1];
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); if (la < 0.5 || lb < 0.5) continue;
    if ((ax * bx + az * bz) / (la * lb) < -0.5) geri++;
  }
  for (let i = 1; i < P.length; i++) if (!e.yol[i] && !e.yol[i - 1]) sicrama += 0; else if (Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) > 25) sicrama++;
  const oranBoy = boy(P) / boy(ham), ort = sapma.reduce((a, b) => a + b, 0) / sapma.length, p95 = sapma[Math.floor(sapma.length * 0.95)], enCok = sapma[sapma.length - 1];
  const iyi = e.oran >= 0.9 && Math.abs(oranBoy - 1) <= 0.03 && geri === 0 && sicrama === 0 && p95 <= 4 && enCok <= 12;
  if (!iyi) kotu++;
  console.log(ad.padEnd(26), iyi ? 'TAMAM' : 'HATA ', `oran ${e.oran.toFixed(3)}  sapma ort ${ort.toFixed(2)} p95 ${p95.toFixed(2)} max ${enCok.toFixed(1)} m  boy ${oranBoy.toFixed(3)}  geri ${geri}  sıçrama ${sicrama}  (${(boy(ham) / 1000).toFixed(1)} km, ${sp.length} örnek, ${dizin.length} yol, ${ms.toFixed(0)} ms)`);
  if (process.env.AYRINTI && !iyi) {
    for (let i = 1; i < P.length - 1; i++) {
      const ax = P[i][0] - P[i - 1][0], az = P[i][1] - P[i - 1][1], bx = P[i + 1][0] - P[i][0], bz = P[i + 1][1] - P[i][1], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la >= 0.5 && lb >= 0.5 && (ax * bx + az * bz) / (la * lb) < -0.5) { const g = yerel.geri(P[i][0], P[i][1]); console.log('   geri dönüş', g[0].toFixed(6), g[1].toFixed(6), e.yol[i]?.sinif, e.yol[i]?.ad, '→', e.yol[i + 1]?.sinif, e.yol[i + 1]?.ad); }
    }
    P.forEach((p, i) => { let en = Infinity; for (let k = 1; k < ham.length; k++) en = Math.min(en, parcayaD(p, ham[k - 1], ham[k])); if (en > 8) { const g = yerel.geri(p[0], p[1]); console.log('   sapma', en.toFixed(1), 'm', g[0].toFixed(6), g[1].toFixed(6), e.yol[i]?.sinif, e.yol[i]?.ad); } });
  }
}
console.log(kotu ? `\n${kotu} rota HATALI` : '\nTüm rotalar temiz');
process.exit(kotu ? 1 : 0);
