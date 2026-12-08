// geojsonseq → z12 karo JSON: {"n":[[lat,lng,tur,ek]...],"y":[[lat,lng,maxspeed]...]}  (tur: isik|yaya|durak|dur|tren)
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { gzipSync } from 'node:zlib';
const [,, noktaDosya, hizDosya, cikti] = process.argv;
const Z = 12, karolar = new Map();
const xy = (lat, lng) => { const n = 1 << Z; const x = Math.floor((lng + 180) / 360 * n); const r = lat * Math.PI / 180; const y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); return `${x}/${y}`; };
const ekle = (lat, lng, alan, kayit) => { const k = xy(lat, lng); const t = karolar.get(k) || { n: [], y: [] }; t[alan].push(kayit); karolar.set(k, t); };
const r5 = v => Math.round(v * 1e5) / 1e5;
async function oku(dosya, isle) { const rl = createInterface({ input: createReadStream(dosya) }); for await (const satir of rl) { const s = satir.replace(/^\x1e/, '').trim(); if (!s) continue; try { isle(JSON.parse(s)); } catch {} } }
await oku(noktaDosya, f => {
  const p = f.properties || {};
  let lng, lat;
  if (f.geometry?.type === 'Point') { [lng, lat] = f.geometry.coordinates; }
  else if (f.geometry?.type === 'Polygon' && p.amenity === 'school') { const h = f.geometry.coordinates[0]; lng = h.reduce((a, c) => a + c[0], 0) / h.length; lat = h.reduce((a, c) => a + c[1], 0) / h.length; }
  else return;
  const tur = p.highway === 'traffic_signals' ? 'isik' : p.highway === 'crossing' ? 'yaya' : p.highway === 'stop' ? 'dur' : p.railway === 'level_crossing' ? 'tren'
    : p.highway === 'speed_camera' ? 'kamera' : p.amenity === 'school' ? 'okul' : 'durak';
  const ek = tur === 'yaya' ? (p.crossing || '') : tur === 'kamera' ? String(p.maxspeed || '').replace(/\D/g, '') : (tur === 'durak' || tur === 'okul') ? (p.name || '') : '';
  ekle(lat, lng, 'n', ek ? [r5(lat), r5(lng), tur, ek] : [r5(lat), r5(lng), tur]);
});
await oku(hizDosya, f => {
  if (f.geometry?.type !== 'LineString') return; const c = f.geometry.coordinates; const p = f.properties || {};
  const m = String(p.maxspeed || '').match(/\d+/); if (!m) return; const [lng, lat] = c[Math.floor(c.length / 2)];
  ekle(lat, lng, 'y', [r5(lat), r5(lng), +m[0]]);
});
let say = 0;
for (const [k, v] of karolar) { const [x, y] = k.split('/'); mkdirSync(`${cikti}/${Z}/${x}`, { recursive: true }); writeFileSync(`${cikti}/${Z}/${x}/${y}.json.gz`, gzipSync(JSON.stringify(v))); say++; }
writeFileSync(`${cikti}/surum.json`, JSON.stringify({ z: Z, karo: say, tarih: new Date().toISOString() }));
console.log('karo', say);
