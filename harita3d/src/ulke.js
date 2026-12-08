// Ülkeye göre yol çizgisi kuralları (Serkan 1 Ara: "bu yazılımı dünya kullanacak"). Varsayılan: Viyana Sözleşmesi düzeni
// (beyaz çizgiler, sağdan trafik). Ayrılanlar kaba sınır kutularıyla: ABD/Kanada sarı orta çizgi; sol trafik ülkeleri.
// İlk sürüm kaba kutular — ileride ülke sınırı verisiyle değiştirilecek.
const KUTULAR = [
  // [ad, güney, batı, kuzey, doğu, kural]
  ['ABD-48', 24.4, -125.0, 49.4, -66.9, { ortaSari: true }],
  ['Alaska', 51.0, -170.0, 71.5, -129.9, { ortaSari: true }],
  ['Kanada', 41.6, -141.0, 83.2, -52.6, { ortaSari: true }],
  ['Birleşik Krallık', 49.8, -8.7, 60.9, 1.8, { solTrafik: true }],
  ['İrlanda', 51.4, -10.7, 55.4, -5.9, { solTrafik: true }],
  ['Japonya', 24.0, 122.9, 45.6, 146.0, { solTrafik: true }],
  ['Avustralya', -43.7, 112.9, -10.0, 153.7, { solTrafik: true }],
  ['Yeni Zelanda', -47.4, 166.3, -34.3, 178.6, { solTrafik: true }],
  ['Hindistan', 6.7, 68.1, 35.7, 97.4, { solTrafik: true }],
  ['Güney Afrika', -34.9, 16.4, -22.1, 32.9, { solTrafik: true }],
  ['Kıbrıs', 34.5, 32.2, 35.8, 34.7, { solTrafik: true }],
  ['Malta', 35.7, 14.1, 36.1, 14.6, { solTrafik: true }],
  ['Tayland', 5.6, 97.3, 20.5, 105.7, { solTrafik: true }],
  ['Malezya-Singapur', 0.8, 99.6, 7.4, 119.3, { solTrafik: true }],
  ['Endonezya', -11.0, 95.0, 6.0, 141.0, { solTrafik: true }],
  ['Hong Kong', 22.1, 113.8, 22.6, 114.5, { solTrafik: true }],
];
export const cizgiKurali = { ortaSari: false, solTrafik: false, ad: 'varsayilan' };
export function kuralAyarla(lat, lng) {
  let k = { ortaSari: false, solTrafik: false, ad: 'varsayilan' };
  for (const [ad, s, w, n, e, kural] of KUTULAR) if (lat >= s && lat <= n && lng >= w && lng <= e) { k = { ortaSari: false, solTrafik: false, ...kural, ad }; break; }
  const degisti = k.ad !== cizgiKurali.ad;
  Object.assign(cizgiKurali, k);
  return degisti;
}
