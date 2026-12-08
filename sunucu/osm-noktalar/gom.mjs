// ham/tr-nokta.json (Overpass, tek seferlik) → app/assets/veri/tr-nokta.json.gz : {"z":12,"k":{"x/y":[[lat,lng,t],...]}}
// t: 0 ışık, 1 yaya geçidi, 2 dur, 3 hız kamerası. Uygulamaya gömülür; canlı sorgu ve sunucu gerekmez.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
const j = JSON.parse(readFileSync('ham/tr-nokta.json', 'utf8')); const Z = 12, n = 1 << Z, k = {}; const say = [0, 0, 0, 0];
const T = { traffic_signals: 0, crossing: 1, stop: 2, speed_camera: 3 };
for (const e of j.elements) { const t = T[e.tags?.highway]; if (t == null) continue; say[t]++;
  const x = Math.floor((e.lon + 180) / 360 * n), r = e.lat * Math.PI / 180, y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
  (k[x + '/' + y] ||= []).push([Math.round(e.lat * 1e5) / 1e5, Math.round(e.lon * 1e5) / 1e5, t]); }
mkdirSync('../../app/assets/veri', { recursive: true });
const gz = gzipSync(JSON.stringify({ z: Z, tarih: j.osm3s?.timestamp_osm_base, k }), { level: 9 });
writeFileSync('../../app/assets/veri/tr-nokta.json.gz', gz);
console.log('ışık', say[0], 'yaya', say[1], 'dur', say[2], 'kamera', say[3], 'karo', Object.keys(k).length, 'boyut KB', Math.round(gz.length / 1024), 'veri tarihi', j.osm3s?.timestamp_osm_base);
