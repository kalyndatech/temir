// Bina ayak izini yol yüzeyinden (şerit genişliği + bordür) kırpma — three.js'siz; motor (bina.js) ve
// tools/bina-yol-kontrol.mjs aynı mantığı kullanır. Yarı düzlem kırpması: yolun bina merkezine uzak tarafı kalır.
import { yariDuzlemKirp, parcayaUzaklik } from './geom2d.js';
import { BORDUR } from './yolsinif.js';

// Halka (kapalı, [[x,z]]) ile yol parçaları (dizin: {pts, yariGen, tunel}) çakışıyor mu? → en yakın çakışan parça bilgisi ya da null
// Hız (1 Ara 2026, telefonda bina adımı karo başına 5–8 sn): yol parçaları 50 m ızgarada dizinlenir;
// bina yalnız kendi kutusuna (± yol yarı genişliği + pay) değen hücrelerdeki parçalarla karşılaştırılır. Sonuç aynı (aynı parçalar, aynı sıra).
const HUCRE = 50;
const _dizinler = new WeakMap();
function parcaDizini(dizin) {
  let d = _dizinler.get(dizin);
  if (d) return d;
  const hucreler = new Map();
  let azamiR = 0, sira = 0;
  for (const y of dizin) {
    if (y.tunel) continue;
    const r0 = y.yariGen + BORDUR;
    if (r0 > azamiR) azamiR = r0;
    const pts = y.ham || y.pts;   // bölünmemiş OSM çizgisi: sonuç başlangıç noktasından bağımsız (belirlenimci)
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const p = { a, b, r0, sira: sira++ };
      const x0 = Math.floor((Math.min(a[0], b[0]) - r0 - 2) / HUCRE), x1 = Math.floor((Math.max(a[0], b[0]) + r0 + 2) / HUCRE);
      const z0 = Math.floor((Math.min(a[1], b[1]) - r0 - 2) / HUCRE), z1 = Math.floor((Math.max(a[1], b[1]) + r0 + 2) / HUCRE);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
        const k = gx * 100003 + gz; let l = hucreler.get(k); if (!l) hucreler.set(k, l = []); l.push(p);
      }
    }
  }
  d = { hucreler, azamiR };
  _dizinler.set(dizin, d);
  return d;
}

export function yolCakismasi(halka, dizin, pay = 0.05) {
  let enKotu = null;
  const { hucreler } = parcaDizini(dizin);
  let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
  for (const q of halka) { if (q[0] < bx0) bx0 = q[0]; if (q[0] > bx1) bx1 = q[0]; if (q[1] < bz0) bz0 = q[1]; if (q[1] > bz1) bz1 = q[1]; }
  const adaylar = new Set();
  for (let gx = Math.floor((bx0 - pay) / HUCRE); gx <= Math.floor((bx1 + pay) / HUCRE); gx++)
    for (let gz = Math.floor((bz0 - pay) / HUCRE); gz <= Math.floor((bz1 + pay) / HUCRE); gz++) { const l = hucreler.get(gx * 100003 + gz); if (l) for (const p of l) adaylar.add(p); }
  const sirali = [...adaylar].sort((u, v) => u.sira - v.sira);
  for (const pr of sirali) {
    {
      const a = pr.a, b = pr.b, r = pr.r0 + pay;
      // kutu ön elemesi: bina kutusu ile parça kutusu (± r) örtüşmüyorsa çakışamaz
      if (Math.max(a[0], b[0]) + r < bx0 || Math.min(a[0], b[0]) - r > bx1 || Math.max(a[1], b[1]) + r < bz0 || Math.min(a[1], b[1]) - r > bz1) continue;
      // bina kenarı ↔ yol parçası en kısa mesafe
      for (let k = 0; k < halka.length - 1; k++) {
        const c = halka[k], d = halka[k + 1];
        const m = Math.min(parcayaUzaklik(c[0], c[1], a, b).d, parcayaUzaklik(d[0], d[1], a, b).d, parcayaUzaklik(a[0], a[1], c, d).d, parcayaUzaklik(b[0], b[1], c, d).d, kesisiyorMu(a, b, c, d) ? 0 : Infinity);
        if (m < r && (!enKotu || m < enKotu.d)) enKotu = { d: m, a, b, r };
      }
    }
  }
  return enKotu;
}
function kesisiyorMu(a, b, c, d) {
  const yon = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = yon(c, d, a), d2 = yon(c, d, b), d3 = yon(a, b, c), d4 = yon(a, b, d);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

// Halkayı yol yüzeyinden kırp; en çok 40 adım; kalan < 3 tepe ise [] (bina atlanır, yol üstünde durmaz)
// pay: yol kenarı (bordür) ile bina arasında kalan kaldırım (Serkan 30 Kas "binalar yol sınırına girmeyecek")
export const KALDIRIM = 0.6;   // 1,2 m'de atlanan bina 2 katına çıkıyor (Dalaman 87/1053); 0,6 m'de 48
export function yollaKirp(halka, dizin, pay = KALDIRIM) {
  let h = halka;
  for (let adim = 0; adim < 40; adim++) {
    const c = yolCakismasi(h, dizin, pay);
    if (!c) return h;
    const { a, b, r } = c;
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    const nx = dz / l, nz = -dx / l;                 // yol sol normali
    // binanın ağırlık merkezi hangi tarafta → o taraf kalır
    let cx = 0, cz = 0; for (let i = 0; i < h.length - 1; i++) { cx += h[i][0]; cz += h[i][1]; } cx /= (h.length - 1); cz /= (h.length - 1);
    const taraf = ((cx - a[0]) * nx + (cz - a[1]) * nz) >= 0 ? 1 : -1;
    const c0 = (a[0] * nx + a[1] * nz) * taraf + r;     // taraf*(n·p) >= taraf*(n·a) + r
    const yeni = yariDuzlemKirp(h, nx * taraf, nz * taraf, c0);
    if (yeni.length < 4) return [];
    h = yeni;
  }
  return yolCakismasi(h, dizin, pay) ? [] : h;
}
