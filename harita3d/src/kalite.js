// Kalite ön ayarları (1 Ara 2026, Horizon Drive örneğinden): cihaza göre tek tablo — piksel oranı, gölge, parlama,
// karo halka yarıçapı ve kare başına karo inşa bütçesi. 'oto' seçiminde cihaz sezgisiyle başlar; kare hızı düşerse
// bir kademe iner (yalnız oto). Serkan görünümü gözle değerlendirir: 'yuksek' = 30 Kas'taki görünüm (hiçbir şey kısılmaz).
export const KALITELER = {
  dusuk: { ad: 'dusuk', pixelRatioMax: 1.5, golge: false, golgeHarita: 1024, bloom: false, ao: false, yakinYaricap: 1, ortaYaricap: 1, karoButceMs: 6, agaclar: false },
  orta: { ad: 'orta', pixelRatioMax: 2, golge: true, golgeHarita: 2048, bloom: true, ao: 'yarim', yakinYaricap: 2, ortaYaricap: 1, karoButceMs: 8, agaclar: true },
  yuksek: { ad: 'yuksek', pixelRatioMax: 2, golge: true, golgeHarita: 2048, bloom: true, ao: 'tam', yakinYaricap: 2, ortaYaricap: 1, karoButceMs: 10, agaclar: true },
};
const SIRA = ['dusuk', 'orta', 'yuksek'];

// Cihaz sezgisi: çekirdek sayısı, bellek (yalnız Android Chrome verir), ekran piksel sayısı.
// iOS WKWebView bellek vermez; iPhone'lar 6 çekirdek → orta; iPad/Mac (simülatör dahil) 8+ → yüksek.
export function cihazKalitesi() {
  const cekirdek = navigator.hardwareConcurrency || 4;
  const bellek = navigator.deviceMemory || 0;                         // GB, Android
  const piksel = (screen.width || 0) * (screen.height || 0) * (window.devicePixelRatio || 1) ** 2;
  if (cekirdek <= 4 || (bellek && bellek <= 3)) return 'dusuk';
  if (cekirdek >= 8 && (!bellek || bellek >= 6) && piksel < 6e6) return 'yuksek';
  return 'orta';
}

export function kaliteCoz(tercih) {
  const t = String(tercih || 'oto').toLowerCase();
  return KALITELER[t] ? t : cihazKalitesi();
}

export function birKademeDusuk(ad) {
  const i = SIRA.indexOf(ad);
  return i > 0 ? SIRA[i - 1] : null;
}
