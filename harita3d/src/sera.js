// Sera ayak izleri (Serkan 2 Ara 2026: "seraları bina gibi çizmişsin"): OpenFreeMap bina katmanında tür yok; OSM'de
// building=greenhouse olan yapıların merkezleri pakete gömülü (veri/sera.bin.gz, sunucu/osm-noktalar/sera-paket.mjs).
// Bina merkezi bir sera merkezine yeterince yakınsa o yapı sera olarak çizilir (alçak, yarı saydam, kat/pencere yok).
import paket from '../veri/sera.bin.gz';

let _hazir = null, _lat = null, _lng = null, _izgara = null;
const H = 1000;   // hücre 0,001° ≈ 110 m
export function seraHazirla() {
  if (!_hazir) _hazir = (async () => {
    try {
      const akis = new Blob([paket]).stream().pipeThrough(new DecompressionStream('gzip'));
      const b = new Uint8Array(await new Response(akis).arrayBuffer()), v = new DataView(b.buffer);
      if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'SER1') return;
      const karoSay = v.getUint32(4, true), N = 1 << 13;
      let toplam = 0; for (let o = 8, k = 0; k < karoSay; k++) { const a = v.getUint32(o + 4, true); toplam += a; o += 8 + a * 4; }
      _lat = new Float32Array(toplam); _lng = new Float32Array(toplam); _izgara = new Map();
      let i = 0;
      for (let o = 8, k = 0; k < karoSay; k++) {
        const tx = v.getUint16(o, true), ty = v.getUint16(o + 2, true), adet = v.getUint32(o + 4, true); o += 8;
        for (let j = 0; j < adet; j++, o += 4, i++) {
          const fx = (tx + v.getUint16(o, true) / 65536) / N, fy = (ty + v.getUint16(o + 2, true) / 65536) / N;
          const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180 / Math.PI, lng = fx * 360 - 180;
          _lat[i] = lat; _lng[i] = lng;
          const a = Math.floor(lat * H) * 100003 + Math.floor(lng * H);
          let l = _izgara.get(a); if (!l) _izgara.set(a, l = []); l.push(i);
        }
      }
      console.log('[perf] ' + JSON.stringify({ sera: toplam }));
    } catch (e) { console.warn('sera paketi açılamadı', e); }
  })();
  return _hazir;
}
/** (lat,lng) merkezli yapı sera mı: enCokM içinde kayıtlı sera merkezi var mı */
export function seraBul(lat, lng, enCokM = 14) {
  if (!_izgara) return false;
  const cx = Math.floor(lat * H), cy = Math.floor(lng * H), kLng = Math.cos(lat * Math.PI / 180), r2 = enCokM * enCokM;
  const yay = Math.max(1, Math.ceil(enCokM / 100));
  for (let dx = -yay; dx <= yay; dx++) for (let dy = -yay; dy <= yay; dy++) {
    const l = _izgara.get((cx + dx) * 100003 + (cy + dy)); if (!l) continue;
    for (const i of l) { const my = (_lat[i] - lat) * 111320, mx = (_lng[i] - lng) * 111320 * kLng; if (mx * mx + my * my < r2) return true; }
  }
  return false;
}
