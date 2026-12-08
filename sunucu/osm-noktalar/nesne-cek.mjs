// Gerçek dünya nesneleri (Serkan 2 Ara 2026): Türkiye geneli, tek seferlik Overpass çıkarımı → ham/nesne-*.json
// lamba, direk, pilon, enerji hattı, durak, yol ver, trafik levhası, tek ağaç, minare, cami, yaya üst geçidi, yön tabelalı yol.
// Kullanım: node nesne-cek.mjs [ad ...]  (var olan dosya atlanır). Sonra: node nesne-gom.mjs
import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
const ALAN = 'area["ISO3166-1"="TR"][admin_level=2]->.a;';
const SORGU = {
  lamba: 'node["highway"="street_lamp"](area.a);out;',
  direk: 'node["power"~"^(pole|tower)$"](area.a);out;',
  hat: 'way["power"~"^(line|minor_line)$"](area.a);out tags geom;',
  durak: 'node["highway"="bus_stop"](area.a);out;',
  yolver: 'node["highway"="give_way"](area.a);out;',
  levha: 'node["traffic_sign"](area.a);out;',
  agac: 'node["natural"="tree"](area.a);out skel;',
  minare: 'nwr["man_made"="minaret"](area.a);out center;',
  cami: 'nwr["amenity"="place_of_worship"]["religion"="muslim"](area.a);out tags center;',
  ustgecit: 'way["highway"~"^(footway|steps|path|pedestrian)$"]["bridge"]["bridge"!="no"](area.a);out tags geom;',
  yon: 'way["highway"]["destination"](area.a);out tags geom;',
  serit: 'way["highway"]["lanes"](area.a);out tags geom;',
  akaryakit: 'nwr["amenity"="fuel"](area.a);out tags center;',
  tesis: 'nwr["highway"~"^(rest_area|services)$"](area.a);out tags center;',
  sera: 'way["building"="greenhouse"](area.a);out center;',
  agacsira: 'way["natural"="tree_row"](area.a);out geom;',   // gerçek şerit sayısı (OpenFreeMap karolarında yok)
};
const SUNUCU = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
if (!existsSync('ham')) mkdirSync('ham');
const istenen = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SORGU);
for (const ad of istenen) {
  const dosya = `ham/nesne-${ad}.json`;
  if (existsSync(dosya)) { console.log(ad, 'var'); continue; }
  let tamam = false;
  for (let tur = 0; tur < 3 && !tamam; tur++) for (const url of SUNUCU) {
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(`[out:json][timeout:600];${ALAN}${SORGU[ad]}`), headers: { 'User-Agent': 'osm-road-tiles-pilot/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(660000) });
      if (!r.ok) { console.warn(ad, url, r.status); continue; }
      const m = await r.text(); const j = JSON.parse(m);
      if (!j.elements || j.remark) { console.warn(ad, url, j.remark || 'boş'); if (!j.elements?.length) continue; }
      writeFileSync(dosya, m); console.log(ad, j.elements.length, Math.round(m.length / 1024) + ' KB', j.osm3s?.timestamp_osm_base); tamam = true; break;
    } catch (e) { console.warn(ad, url, e.message); }
  }
  if (!tamam) console.error(ad, 'ALINAMADI');
}
