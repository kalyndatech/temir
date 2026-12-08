// Bina yüksekliği tahmini (Serkan 1 Ara 2026 "binalar gerçek yükseklikleriyle, kaç katlı oldukları görünsün").
// Türkiye'de OSM binalarının ~%97'sinde yükseklik yok → OpenFreeMap 5 m verir. Kaynak sırası:
//   1) OSM height / building:levels (render_height 5 değilse) — gerçek değer
//   2) GHSL GHS-BUILT-H 2018 (JRC açık veri): 100 m hücrede ortalama net bina yüksekliği → kat sayısına yuvarlanır,
//      taban alanına göre (kulübe/sundurma alçak) ve konumdan türetilen ±1 kat çeşitlemesiyle
//   3) veri yok: 2 kat
// Paket: veri/bina-yuk.bin (sunucu/bina-yuk/paket.mjs) — z12 karo, H×H hücre (64 ≈ 150 m), değer = m × 2.
import paket from '../veri/bina-yuk.bin';

// BYK2: "BYK2" | uint32 N | uint16 H | N × (uint16 x, uint16 y, uint32 ofset, uint32 boy) | karo başına deflate-raw(H×H uint8)
// Telefon belleği: yalnız gereken z12 karosu açılır (H=64 → 4 KB), son 48 karo önbellekte.
const Z = 12;
let H = 64, _dizin = null, _veriBas = 0;
const _acik = new Map(), _sozler = new Map();
function _baslik() {
  if (_dizin) return true;
  try {
    const dv = new DataView(paket.buffer, paket.byteOffset, paket.byteLength);
    if (String.fromCharCode(paket[0], paket[1], paket[2], paket[3]) !== 'BYK2') throw new Error('biçim');
    const n = dv.getUint32(4, true); H = dv.getUint16(8, true);
    _dizin = new Map();
    for (let i = 0; i < n; i++) { const o = 10 + i * 12; _dizin.set(dv.getUint16(o, true) + '/' + dv.getUint16(o + 2, true), [dv.getUint32(o + 4, true), dv.getUint32(o + 8, true)]); }
    _veriBas = 10 + n * 12;
    return true;
  } catch (e) { console.warn('bina yükseklik paketi okunamadı', e); _dizin = new Map(); return false; }
}
/** z14 karosunun içinde olduğu z12 GHSL karosunu aç (bina inşasından önce; veri yoksa hemen döner) */
export function binaYukHazirla(z, x, y) {
  _baslik();
  if (z == null || z < Z) return Promise.resolve();
  const s = z - Z, a = (x >> s) + '/' + (y >> s);
  if (_acik.has(a) || !_dizin.has(a)) return Promise.resolve();
  if (_sozler.has(a)) return _sozler.get(a);
  const [ofs, boy] = _dizin.get(a);
  const p = (async () => {
    try {
      const akis = new Blob([paket.subarray(_veriBas + ofs, _veriBas + ofs + boy)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      _acik.set(a, new Uint8Array(await new Response(akis).arrayBuffer()));
      if (_acik.size > 48) _acik.delete(_acik.keys().next().value);
    } catch (e) { console.warn('bina yükseklik karosu açılamadı', a, e); }
    finally { _sozler.delete(a); }
  })();
  _sozler.set(a, p);
  return p;
}

/** GHSL ortalama bina yüksekliği (m); veri yok ya da karo açılmamışsa 0 */
export function ghslYukseklik(lat, lng) {
  const n = 2 ** Z;
  const fx = (lng + 180) / 360 * n, r = lat * Math.PI / 180;
  const fy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
  const x = Math.floor(fx), y = Math.floor(fy);
  const k = _acik.get(x + '/' + y);
  if (!k) return 0;
  const cx = Math.min(H - 1, Math.floor((fx - x) * H)), cy = Math.min(H - 1, Math.floor((fy - y) * H));
  return k[cy * H + cx] / 2;
}

const KAT = 3.0;
/** Tahmini bina yüksekliği (m): renderH = OpenFreeMap render_height, alan m², lat/lng ağırlık merkezi */
export function binaYuksekligi(renderH, alan, lat, lng) {
  if (Number.isFinite(renderH) && renderH > 0 && renderH !== 5) return { h: renderH, gercek: true };
  let g = ghslYukseklik(lat, lng);
  // komşu hücreler (GHSL 2018'de olmayan yeni bina / hücre sınırı): 0 ise biraz ötesine bak
  if (g < 0.5) for (const [a, b] of [[0.0009, 0], [-0.0009, 0], [0, 0.0011], [0, -0.0011]]) { g = Math.max(g, ghslYukseklik(lat + a, lng + b)); }
  let kat = g >= 0.5 ? Math.max(1, Math.round(g / KAT)) : 2;
  // konumdan türetilen sabit çeşitleme (komşu binalar aynı boyda olmasın): çok katlıda ±1 kat
  const t = Math.abs(Math.sin(lat * 12.9898e3 + lng * 78.233e3) * 43758.5453) % 1;
  if (kat >= 3) kat += t < 0.22 ? -1 : t > 0.78 ? 1 : 0;
  // taban alanı: kulübe/depo/garaj tek kat; küçük ev en çok 2; çok büyük taban (sanayi/AVM) en çok 4 kat
  if (alan < 30) kat = 1; else if (alan < 70) kat = Math.min(kat, 2); else if (alan > 4000) kat = Math.min(kat, 4);
  return { h: kat * KAT + 0.6, gercek: false, kat };
}
