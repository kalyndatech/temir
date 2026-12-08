// Kendi yol karolarımız — pilot (1 Ara 2026, Serkan onayı): OSM'den gerçek şerit, dönüş şeridi, genişlik, köprü/tünel/kat,
// yaya geçidi ve trafik ışığı. Çıktı: z14 karo → OpenMapTiles "transportation" biçiminde özellikler (motorun yol inşası doğrudan kullanır)
// + "gecit" katmanı (yaya geçidi çizgileri ve noktaları). Piksel: karo içi 0..4096 (MVT extent); geometri karo dışına taşabilir (motor kırpar).
// Kullanım: node pilot.mjs → ../../harita3d/veri/pilot-yol.json.gz
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BURASI = dirname(fileURLToPath(import.meta.url));
const BOLGELER = {
  mugla: [37.17, 28.30, 37.26, 28.42],          // Muğla merkez
  izmir_bornova: [38.43, 27.17, 38.47, 27.23],  // İzmir çevre yolu / Ankara Cd. katlı kavşakları
};
const Z = 14, EXT = 4096;
const ham = join(BURASI, 'ham'); if (!existsSync(ham)) mkdirSync(ham);

async function overpass(bbox) {
  const [s, w, n, e] = bbox;
  const q = `[out:json][timeout:180];(way[highway](${s},${w},${n},${e});node[highway~"^(crossing|traffic_signals|stop|give_way)$"](${s},${w},${n},${e}););out tags geom;`;
  const sunucular = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  for (let tur = 0; tur < 4; tur++) {
    for (const url of sunucular) {
      try {
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'User-Agent': 'osm-road-tiles-pilot/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(240000) });
        if (r.ok) return await r.json();
        console.warn(url, r.status);
      } catch (err) { console.warn(url, err.message); }
    }
    await new Promise(r => setTimeout(r, 20000 * (tur + 1)));
  }
  throw new Error('overpass');
}

const SINIF = { motorway: 'motorway', trunk: 'trunk', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary',
  residential: 'minor', unclassified: 'minor', living_street: 'minor', road: 'minor', service: 'service', track: 'track',
  footway: 'path', path: 'path', cycleway: 'path', steps: 'path', bridleway: 'path', corridor: 'path', pedestrian: 'pedestrian', busway: 'busway' };

function ozellik(t) {
  let h = t.highway || '';
  const link = h.endsWith('_link'); if (link) h = h.slice(0, -5);
  const cls = SINIF[h]; if (!cls) return null;
  const ow = t.oneway;
  const oneway = ow === 'yes' || ow === '1' || ow === 'true' ? 1 : ow === '-1' || ow === 'reverse' ? -1
    : (ow !== 'no' && (h === 'motorway' || t.junction === 'roundabout' || t.junction === 'circular' || link)) ? 1 : 0;
  const p = { class: cls, subclass: t.highway, oneway, osm: true };
  if (link) p.ramp = 1;
  if (t.bridge && t.bridge !== 'no') p.brunnel = 'bridge'; else if (t.tunnel && t.tunnel !== 'no') p.brunnel = 'tunnel';
  if (t.layer && Number.isFinite(+t.layer)) p.layer = +t.layer;
  for (const [k, a] of [['name', 'name'], ['ref', 'ref'], ['service', 'service'], ['lanes', 'lanes'], ['lanes:forward', 'lanes_fw'], ['lanes:backward', 'lanes_bw'],
    ['turn:lanes', 'turn_lanes'], ['turn:lanes:forward', 'turn_lanes_fw'], ['turn:lanes:backward', 'turn_lanes_bw'], ['width', 'width'], ['maxspeed', 'maxspeed'],
    ['junction', 'junction'], ['surface', 'surface'], ['footway', 'footway'], ['crossing', 'crossing'], ['placement', 'placement'], ['lane_markings', 'lane_markings']]) if (t[k] != null) p[a] = t[k];
  return p;
}

const karoXY = (lat, lon) => {
  const n = 2 ** Z, x = (lon + 180) / 360 * n, r = lat * Math.PI / 180;
  const y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
  return [x, y];
};

const karolar = new Map();   // "x/y" → { yol: [], gecit: [] }
function ekle(kx, ky, katman, f) { const a = `${kx}/${ky}`; let k = karolar.get(a); if (!k) karolar.set(a, k = { yol: [], gecit: [] }); k[katman].push(f); }

for (const [ad, bbox] of Object.entries(BOLGELER)) {
  const dosya = join(ham, ad + '.json');
  const j = existsSync(dosya) ? JSON.parse(readFileSync(dosya, 'utf8')) : await overpass(bbox);
  writeFileSync(dosya, JSON.stringify(j));
  let yol = 0, nokta = 0;
  for (const el of j.elements) {
    if (el.type === 'way' && el.geometry) {
      const p = ozellik(el.tags || {}); if (!p) continue;
      p.osm_id = el.id;
      const xy = el.geometry.map(g => karoXY(g.lat, g.lon));
      // değdiği karoların her birine o karonun pikseliyle (motor karo sınırında kırpar)
      const xs = xy.map(q => Math.floor(q[0])), ys = xy.map(q => Math.floor(q[1]));
      for (let kx = Math.min(...xs); kx <= Math.max(...xs); kx++) for (let ky = Math.min(...ys); ky <= Math.max(...ys); ky++) {
        const geo = [xy.map(q => [Math.round((q[0] - kx) * EXT), Math.round((q[1] - ky) * EXT)])];
        const gecitMi = p.class === 'path' && (p.footway === 'crossing' || p.subclass === 'footway' && p.crossing);
        ekle(kx, ky, 'yol', { tur: 2, ozellikler: p, geometri: geo });
        if (gecitMi) ekle(kx, ky, 'gecit', { tur: 2, ozellikler: { crossing: p.crossing || 'yes', osm_id: el.id }, geometri: geo });
      }
      yol++;
    } else if (el.type === 'node') {
      const [x, y] = karoXY(el.lat, el.lon), kx = Math.floor(x), ky = Math.floor(y);
      ekle(kx, ky, 'gecit', { tur: 1, ozellikler: { highway: el.tags.highway, crossing: el.tags.crossing || null, osm_id: el.id }, geometri: [[[Math.round((x - kx) * EXT), Math.round((y - ky) * EXT)]]] });
      nokta++;
    }
  }
  console.log(ad, { yol, nokta });
}
const cikti = { surum: 1, z: Z, extent: EXT, uretim: new Date().toISOString(), lisans: '© OpenStreetMap katkıcıları, ODbL', karolar: Object.fromEntries(karolar) };
const hedef = join(BURASI, '../../harita3d/veri'); if (!existsSync(hedef)) mkdirSync(hedef, { recursive: true });
const gz = gzipSync(Buffer.from(JSON.stringify(cikti)), { level: 9 });
writeFileSync(join(hedef, 'pilot-yol.json.gz'), gz);
console.log('karo', karolar.size, 'boyut', (gz.length / 1024).toFixed(0) + ' KB');
