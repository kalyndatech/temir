// Yol sınıfı tanımları ve genişlik hesabı — three.js'siz (motor ve Node denetim betiği ortak kullanır).
// Sınıf → [dolgu rolü, kenar rolü, tek yön şerit sayısı, çift yön toplam şerit, şerit genişliği m, katman sırası]
export const SINIF = {
  motorway: ['otoyol', 'otoyolKenar', 3, 4, 3.6, 9], trunk: ['anayol', 'anayolKenar', 2, 2, 3.6, 8], primary: ['anayol', 'anayolKenar', 2, 2, 3.6, 7],
  // tek yönlü ikincil/üçüncül yol Türkiye'de çoğunlukla bölünmüş caddenin bir yönüdür: şerit kaydı yoksa 2 şerit (2 Ara 2026)
  secondary: ['ikincil', 'yolKenar', 2, 2, 3.0, 6], tertiary: ['ikincil', 'yolKenar', 2, 2, 3.0, 5], minor: ['sokak', 'yolKenar', 1, 2, 2.8, 4],
  busway: ['sokak', 'yolKenar', 1, 2, 3.0, 4], bus_guideway: ['sokak', 'yolKenar', 1, 2, 3.0, 4], raceway: ['sokak', 'yolKenar', 1, 2, 3.0, 4],
  service: ['servis', 'yolKenar', 1, 1, 3.2, 3], track: ['servis', 'yolKenar', 1, 1, 2.8, 2],
  path: ['patika', 'yolKenar', 1, 1, 1.6, 1], pedestrian: ['patika', 'yolKenar', 1, 1, 3.0, 1],
  rail: ['rayli', null, 1, 1, 2.6, 2], transit: ['rayli', null, 1, 1, 2.4, 2],
};
export const BORDUR = 0.4;
export function yolGenisligi(sinif, p) {
  const t = SINIF[sinif] || SINIF.minor;
  const tekYon = p.oneway === 1 || p.oneway === -1 || p.ramp === 1;
  const lanes = parseInt(p.lanes, 10);
  const serit = Number.isFinite(lanes) && lanes > 0 ? Math.min(lanes, 8) : (p.ramp === 1 ? 1 : tekYon ? t[2] : t[3]);
  // banket payı: uydu ölçümü (Dalaman D555, 30 Kas 2026) tek yön taşıt yolu ≈ 8 m = 2 × 3,6 m şerit + 2 × 0,4 m banket
  const banket = (sinif === 'motorway' || sinif === 'trunk' || sinif === 'primary') ? 0.8 : sinif === 'secondary' ? 0.4 : 0;
  return serit * t[4] + banket;
}
// Çizilen sınıf adı (…_construction → taban sınıf); çizilmeyenler null
export function yolSinifi(p) {
  let s = p.class;
  if (!s || s === 'aerialway' || s === 'ferry') return null;
  return s.replace('_construction', '');
}

// 8 Ara 2026 (Serkan: "şeritlerin yönü, ters şeritler doğru olsun"): yön başına şerit sayısı, ÇİZİM YÖNÜNE göre.
// Kaynak sırası: OSM lanes:forward/backward (lanes_fw/lanes_bw) → OSM lanes toplamı (çift yönde yarı yarıya; tek sayıda
// fazlası gidişe) → sınıf varsayılanı. Tek yönde tüm şeritler gidiş, karşı yön 0. kesin: OSM'de yön kaydı var mı.
export function yonSeritleri(sinif, p) {
  const t = SINIF[sinif] || SINIF.minor;
  const tekYon = p.oneway === 1 || p.oneway === -1 || p.ramp === 1;
  const lanes = parseInt(p.lanes, 10), fw = parseInt(p.lanes_fw, 10), bw = parseInt(p.lanes_bw, 10);
  const top = Number.isFinite(lanes) && lanes > 0 ? Math.min(lanes, 8) : (p.ramp === 1 ? 1 : tekYon ? t[2] : t[3]);
  if (tekYon) return p.oneway === -1 ? { ileri: 0, geri: top, tekYon: true, kesin: Number.isFinite(lanes) } : { ileri: top, geri: 0, tekYon: true, kesin: Number.isFinite(lanes) };
  if (Number.isFinite(fw) && Number.isFinite(bw) && fw + bw > 0) return { ileri: Math.max(1, fw), geri: Math.max(1, bw), tekYon: false, kesin: true };
  if (top <= 1) return { ileri: 1, geri: 1, tekYon: false, kesin: Number.isFinite(lanes), dar: true };   // tek şeritli çift yön (dar sokak)
  return { ileri: Math.ceil(top / 2), geri: Math.floor(top / 2), tekYon: false, kesin: Number.isFinite(lanes) && top % 2 === 0 };
}
