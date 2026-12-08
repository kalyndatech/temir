// Kendi yol karolarımız (1 Ara 2026 pilot, Serkan onayı): OSM'den gerçek şerit sayısı, dönüş şeritleri, köprü/kat, yaya geçidi.
// Pilot paketi bundle'a gömülü (veri/pilot-yol.json.gz); dünya geneli için aynı biçim R2'den karo karo gelecek.
// Biçim: { karolar: { "x/y": { yol: [özellik], gecit: [özellik] } } } — özellik MVT çözücüsüyle aynı: { tur, ozellikler, geometri }
import paket from '../veri/pilot-yol.json.gz';

let _veri = null, _hazir = null;
export function ozelYolHazirla() {
  if (!_hazir) _hazir = (async () => {
    try {
      const akis = new Blob([paket]).stream().pipeThrough(new DecompressionStream('gzip'));
      _veri = JSON.parse(await new Response(akis).text());
      console.log('[perf] ' + JSON.stringify({ ozelYolKaro: Object.keys(_veri.karolar).length }));
    } catch (e) { console.warn('özel yol paketi açılamadı', e); }
  })();
  return _hazir;
}
/** z14 karo için kendi verimiz (yoksa null → OpenFreeMap). */
export function ozelKaro(z, x, y) {
  if (z !== 14 || !_veri) return null;
  return _veri.karolar[x + '/' + y] || null;
}
