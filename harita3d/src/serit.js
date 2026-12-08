// Gerçek şerit sayısı (Serkan 2 Ara 2026: "çift şeridi tek şerit gösteriyorsun, yolda neyse onu çiz"): OpenFreeMap karolarında
// şerit sayısı yok; OSM'de `lanes` etiketi olan yolların örnek noktaları pakete gömülü (veri/serit.bin.gz, sunucu/osm-noktalar/
// serit-paket.mjs). Yol parçasının orta noktasına en yakın örnek (≤14 m, yön uyumlu) o yolun şerit sayısını verir.
// Kayıt olmayan yolda sınıf varsayılanı kullanılır (yolsinif.js).
import paket from '../veri/serit.bin.gz';

let _hazir = null, _lat = null, _lng = null, _ser = null, _yon = null, _ib = null, _izgara = null;
const H = 500;   // hücre 0,002° ≈ 220 m
export function seritHazirla() {
  if (!_hazir) _hazir = (async () => {
    try {
      const akis = new Blob([paket]).stream().pipeThrough(new DecompressionStream('gzip'));
      const b = new Uint8Array(await new Response(akis).arrayBuffer()), v = new DataView(b.buffer);
      if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'SRT3') return;
      const karoSay = v.getUint32(4, true), N = 1 << 13;
      let toplam = 0; for (let o = 8, k = 0; k < karoSay; k++) { const a = v.getUint32(o + 4, true); toplam += a; o += 8 + a * 7; }
      _lat = new Float32Array(toplam); _lng = new Float32Array(toplam); _ser = new Uint8Array(toplam); _yon = new Uint8Array(toplam); _ib = new Uint8Array(toplam);
      _izgara = new Map();
      let i = 0;
      for (let o = 8, k = 0; k < karoSay; k++) {
        const tx = v.getUint16(o, true), ty = v.getUint16(o + 2, true), adet = v.getUint32(o + 4, true); o += 8;
        for (let j = 0; j < adet; j++, o += 7, i++) {
          const fx = (tx + v.getUint16(o, true) / 65536) / N, fy = (ty + v.getUint16(o + 2, true) / 65536) / N;
          const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180 / Math.PI, lng = fx * 360 - 180;
          _lat[i] = lat; _lng[i] = lng; _ser[i] = b[o + 4]; _yon[i] = b[o + 5]; _ib[i] = b[o + 6];
          const a = Math.floor(lat * H) * 100003 + Math.floor(lng * H);
          let l = _izgara.get(a); if (!l) _izgara.set(a, l = []); l.push(i);
        }
      }
      console.log('[perf] ' + JSON.stringify({ seritOrnek: toplam }));
    } catch (e) { console.warn('şerit paketi açılamadı', e); }
  })();
  return _hazir;
}
/** (lat,lng) ve yön (derece, kuzeyden saat yönünde) → { serit, tekYon, ileri, geri } | null (ileri/geri sorgu yönüne göre, 0 = bilinmiyor). Eşleşme: yola dik ≤7 m, yol boyunca ≤55 m */
export function seritBul(lat, lng, yonDeg) {
  if (!_izgara) return null;
  const cx = Math.floor(lat * H), cy = Math.floor(lng * H), kLng = Math.cos(lat * Math.PI / 180);
  const y = ((yonDeg % 180) + 180) % 180, yr = y * Math.PI / 180, ux = Math.sin(yr), uy = Math.cos(yr);   // yol yönü (doğu, kuzey)
  let en = -1, enD = Infinity;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const l = _izgara.get((cx + dx) * 100003 + (cy + dy)); if (!l) continue;
    for (const i of l) {
      const my = (_lat[i] - lat) * 111320, mx = (_lng[i] - lng) * 111320 * kLng;
      const boyuna = Math.abs(mx * ux + my * uy), yanal = Math.abs(mx * uy - my * ux);
      if (yanal > 7 || boyuna > 55) continue;
      let f = Math.abs(((_yon[i] * 2 + 1) % 180) - y); if (f > 90) f = 180 - f;
      if (f > 30) continue;
      const d = yanal * 6 + boyuna;
      if (d < enD) { enD = d; en = i; }
    }
  }
  if (en < 0) return null;
  // ileri/geri sorgu yönüne çevrilir: kayıt yönü sorgu yönüne ters ise (> 90°) yer değiştirir. 0 = bilinmiyor
  let ileri = _ib[en] & 15, geri = _ib[en] >> 4;
  let fd = Math.abs((((_yon[en] * 2 + 1) - yonDeg) % 360 + 360) % 360); if (fd > 180) fd = 360 - fd;
  if (fd > 90) [ileri, geri] = [geri, ileri];
  return { serit: _ser[en] & 127, tekYon: !!(_ser[en] & 128), ileri, geri };
}
/** MVT yol özelliklerine gerçek şerit sayısını yaz (lanes yoksa). donustur: px → sahne, geri: sahne → [lat,lng] */
export function seritEkle(ozellikler, donustur, geri) {
  if (!_izgara) return 0;
  let say = 0;
  for (const oz of ozellikler) {
    if (oz.tur !== 2 || oz.ozellikler.lanes != null) continue;
    const s = oz.ozellikler.class; if (!s || s === 'path' || s === 'rail' || s === 'transit' || s === 'pedestrian') continue;
    const g = oz.geometri && oz.geometri[0]; if (!g || g.length < 2) continue;
    // yol boyunca ~%20 aralıklı 5 noktadan ilk eşleşen
    for (const oran of [0.5, 0.3, 0.7, 0.12, 0.88]) {
      const i = Math.max(1, Math.min(g.length - 1, Math.round((g.length - 1) * oran)));
      const a = donustur(g[i - 1][0], g[i - 1][1]), b = donustur(g[i][0], g[i][1]);
      const [lat, lng] = geri((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const r = seritBul(lat, lng, Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI);
      if (r) { oz.ozellikler = { ...oz.ozellikler, lanes: r.serit, osmSerit: 1, ...(r.ileri + r.geri > 0 ? { lanes_fw: r.ileri, lanes_bw: r.geri } : {}) }; say++; break; }
    }
  }
  return say;
}
