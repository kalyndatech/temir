// ham/nesne-*.json → app/assets/veri/tr-nesne.json.gz : {"z":12,"k":{"x/y":{"n":[[lat,lng,t,ek?]],"h":[[t,[lat,lng,...],ek?,kat?]]}}}
// n türleri: 0 lamba, 1 direk, 2 pilon, 3 ağaç, 4 durak, 5 yol ver, 6 levha (ek "tur:deger"), 7 minare, 8 cami (ek ad; minaresi kayıtlı değil → yanına çizilir), 9 cami (minaresi ayrı kayıtlı → yalnız kubbe)
// h türleri: 0 enerji hattı, 1 küçük hat, 2 yaya üst geçidi (ek ad, kat), 3 yön tabelası (ek "hedefler|kod|ayrılış|otoyol"; 2 nokta)
import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
const Z = 12, N = 1 << Z, k = {}, say = {};
const oku = (ad) => existsSync(`ham/nesne-${ad}.json`) ? JSON.parse(readFileSync(`ham/nesne-${ad}.json`, 'utf8')).elements : (console.warn('YOK:', ad), []);
const karo = (lat, lon) => { const r = lat * Math.PI / 180; return Math.floor((lon + 180) / 360 * N) + '/' + Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * N); };
const y5 = (v) => Math.round(v * 1e5) / 1e5;
const nokta = (lat, lon, t, ek) => { if (!Number.isFinite(lat)) return; const o = (k[karo(lat, lon)] ||= { n: [], h: [] }); o.n.push(ek != null ? [y5(lat), y5(lon), t, ek] : [y5(lat), y5(lon), t]); say['n' + t] = (say['n' + t] || 0) + 1; };
const cizgi = (t, g, ek, kat) => { // karo karo böl: her parça başladığı karoya (sınırda bir nokta taşar → tel/tabla kopmaz)
  let parca = [], a0 = null;
  const bitir = () => { if (parca.length >= 4) { const o = (k[a0] ||= { n: [], h: [] }); const e = [t, parca]; if (ek != null || kat != null) e.push(ek ?? ''); if (kat != null) e.push(kat); o.h.push(e); say['h' + t] = (say['h' + t] || 0) + 1; } };
  for (const p of g) { const a = karo(p.lat, p.lon); if (a0 == null) a0 = a; parca.push(y5(p.lat), y5(p.lon)); if (a !== a0) { bitir(); parca = [y5(p.lat), y5(p.lon)]; a0 = a; } }
  bitir();
};
for (const e of oku('lamba')) nokta(e.lat, e.lon, 0);
for (const e of oku('direk')) nokta(e.lat, e.lon, e.tags?.power === 'tower' ? 2 : 1);
for (const e of oku('agac')) nokta(e.lat, e.lon, 3);
// ağaç sırası (natural=tree_row): çizgi boyunca 8 m'de bir ağaç (sıranın gerçek hattı; tek tek ağaç konumu OSM'de yok)
for (const e of oku('agacsira')) { const g = e.geometry; if (!g) continue; let bir = 4;
  for (let i = 1; i < g.length; i++) { const a = g[i - 1], b = g[i], r = Math.PI / 180, l = Math.hypot((b.lon - a.lon) * r * Math.cos(a.lat * r), (b.lat - a.lat) * r) * 6371000; if (l < 0.5) continue;
    while (bir <= l) { const f = bir / l; nokta(a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f, 3); bir += 8; } bir -= l; } }
for (const e of oku('durak')) nokta(e.lat, e.lon, 4);
for (const e of oku('yolver')) nokta(e.lat, e.lon, 5);
// trafik levhası: OSM değerleri (ülke kodlu ya da insan-okur) → çizebildiğimiz türler; bilinmeyen levha ÇİZİLMEZ (uydurma yok)
const bilinmeyen = {};
function levha(t) {
  const v = String(t.traffic_sign || '').toLowerCase();
  const hiz = t.maxspeed && /^\d+$/.test(t.maxspeed) ? t.maxspeed : (v.match(/maxspeed[^\d]*(\d{2,3})/) || v.match(/\[(\d{2,3})\]/) || [])[1];
  if (/maxspeed|tt-29|hiz/.test(v) && hiz) return 'hiz:' + hiz;
  if (/city_limit/.test(v)) return t.name ? 'yer:' + t.name : null;
  if (/(^|[;:,])stop|tt-2\b/.test(v)) return 'dur';
  if (/give_way|yield|tt-1\b/.test(v)) return 'yolver';
  if (/no_u_turn|tt-13/.test(v)) return 'u_yasak';
  if (/no_left_turn|tt-12/.test(v)) return 'sol_yasak';
  if (/no_right_turn|tt-11/.test(v)) return 'sag_yasak';
  if (/no_entry|tt-4\b/.test(v)) return 'giris_yok';
  if (/no_parking|no_stopping|p-1\b|p-2\b/.test(v)) return 'park_yasak';
  if (/roundabout|tt-43/.test(v)) return 'donel';
  if (/straight_only|ahead_only/.test(v)) return 'zorunlu_duz';
  if (/turn_right|right_only|keep_right/.test(v)) return 'zorunlu_sag';
  if (/turn_left|left_only|keep_left/.test(v)) return 'zorunlu_sol';
  bilinmeyen[v] = (bilinmeyen[v] || 0) + 1; return null;
}
for (const e of oku('levha')) { const l = levha(e.tags || {}); if (l) nokta(e.lat, e.lon, 6, l); }
const minareler = oku('minare'); for (const e of minareler) nokta(e.lat ?? e.center?.lat, e.lon ?? e.center?.lon, 7);
// cami: yakınında (60 m) kayıtlı minare yoksa kubbe + minare yapı merkezinin yanına; varsa yalnız kubbe + ad (t 8, minare ayrı kayıt)
const mIzgara = new Set(); for (const e of minareler) { const la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon; if (Number.isFinite(la)) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) mIzgara.add((Math.round(la * 1500) + i) + ',' + (Math.round(lo * 1500) + j)); }
for (const e of oku('cami')) { const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon; if (!Number.isFinite(lat)) continue; nokta(lat, lon, mIzgara.has(Math.round(lat * 1500) + ',' + Math.round(lon * 1500)) ? 9 : 8, (e.tags?.name || '').slice(0, 40)); }
// 10 akaryakıt istasyonu (ek: marka/ad), 11 dinlenme tesisi (ek: ad)
for (const e of oku('akaryakit')) { const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon; if (Number.isFinite(lat)) nokta(lat, lon, 10, (e.tags?.brand || e.tags?.name || e.tags?.operator || '').slice(0, 24)); }
for (const e of oku('tesis')) { const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon; if (Number.isFinite(lat)) nokta(lat, lon, 11, (e.tags?.name || '').slice(0, 30)); }
for (const e of oku('hat')) if (e.geometry) cizgi(e.tags?.power === 'line' ? 0 : 1, e.geometry);
for (const e of oku('ustgecit')) if (e.geometry) cizgi(2, e.geometry, (e.tags?.name || e.tags?.['bridge:name'] || '').slice(0, 40), Number.isFinite(+e.tags?.layer) ? Math.max(1, +e.tags.layer) : 1);
for (const e of oku('yon')) {
  const t = e.tags || {}, g = e.geometry; if (!g || g.length < 2) continue;
  const ters = t.oneway === '-1'; const a = ters ? g[g.length - 1] : g[0], b = ters ? g[g.length - 2] : g[1];
  const kod = (t['destination:ref'] || t.ref || '').split(';')[0].trim();
  const h = String(t.highway || ''), ayril = h.endsWith('_link') ? 1 : 0, oto = h.startsWith('motorway') ? 1 : 0;
  cizgi(3, [a, b], `${t.destination}|${kod}|${ayril}|${oto}`);
}
const gz = gzipSync(JSON.stringify({ z: Z, k }), { level: 9 });
writeFileSync('../../app/assets/veri/tr-nesne.json.gz', gz);
console.log(say, 'karo', Object.keys(k).length, 'boyut KB', Math.round(gz.length / 1024));
console.log('çizilmeyen levha türleri (ilk 25):', Object.entries(bilinmeyen).sort((a, b) => b[1] - a[1]).slice(0, 25));
