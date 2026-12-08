// Harita eşleştirme (7 Ara 2026, Serkan: "rota ile yollar aynı çizilsin, tüm dünyada hatasız").
// Eski yöntem rota noktalarını TEK TEK en yakın yola itiyordu: kavşakta bir nokta yan sokağa, sonraki ana yola gidip zikzak,
// daralma, binaya taşma yapıyordu. Burada rota BÜTÜN OLARAK karodaki yol ağına oturtulur (Viterbi / gizli Markov):
//  - her örnek noktası için aday = yön uyumlu yakın yol parçasına izdüşüm,
//  - geçiş maliyeti = yol boyunca ilerleme ile rota ilerlemesi arasındaki fark + yol değiştirme cezası,
//  - en ucuz aday dizisi seçilir, ÇIKTI GEOMETRİSİ KARODAKİ YOLUN KENDİ KÖŞELERİDİR (zemine boyanan yolla birebir aynı).
// Yol bulunamayan kesim (tünel, karo yüklenmemiş) rota çizgisinin kendisiyle doldurulur.
const ARAC_DISI = new Set(['path', 'pedestrian', 'rail', 'transit', 'aerialway', 'ferry']);
const HUCRE = 25;          // ızgara dizini hücresi (m)
const R = 14;              // aday arama yarıçapı (m)
const SIGMA = 4;           // izdüşüm uzaklığı ölçeği (m)
const BETA = 3;            // ilerleme farkı ölçeği (m)
const BOS = 7;             // aday yok / yol dışı durum maliyeti (örnek başına)

function dizinKur(yollar) {
  const izgara = new Map();
  yollar.forEach((y, yi) => {
    const p = y.pts;
    for (let i = 1; i < p.length; i++) {
      const x0 = Math.min(p[i - 1][0], p[i][0]) - R, x1 = Math.max(p[i - 1][0], p[i][0]) + R;
      const z0 = Math.min(p[i - 1][1], p[i][1]) - R, z1 = Math.max(p[i - 1][1], p[i][1]) + R;
      for (let gx = Math.floor(x0 / HUCRE); gx <= Math.floor(x1 / HUCRE); gx++)
        for (let gz = Math.floor(z0 / HUCRE); gz <= Math.floor(z1 / HUCRE); gz++) {
          const k = gx * 100003 + gz; let l = izgara.get(k); if (!l) izgara.set(k, l = []); l.push(yi, i);
        }
    }
  });
  return izgara;
}

// yol başına birikimli uzunluk (yol boyunca konum)
function birikimli(p) { const L = [0]; for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return L; }

export function rotaEslestir(sp, dizin, secenek = {}) {
  const n = sp.length;
  if (n < 2 || !dizin || !dizin.length) return null;
  const yollar = dizin.filter((y) => !y.hayalet && !y.tunel && !ARAC_DISI.has(y.sinif) && y.pts && y.pts.length >= 2);
  if (!yollar.length) return null;
  const Ls = yollar.map((y) => birikimli(y.pts));
  const izgara = dizinKur(yollar);
  const rotaL = birikimli(sp);

  // 1) adaylar: her örnekte yol başına en yakın yön uyumlu izdüşüm
  const adaylar = [];
  for (let k = 0; k < n; k++) {
    const p = sp[k], q = sp[Math.min(n - 1, k + 1)], o = sp[Math.max(0, k - 1)];
    const ux = q[0] - o[0], uz = q[1] - o[1], ul = Math.hypot(ux, uz) || 1;
    const hucre = izgara.get(Math.floor(p[0] / HUCRE) * 100003 + Math.floor(p[1] / HUCRE)) || [];
    const enIyi = new Map();
    for (let j = 0; j < hucre.length; j += 2) {
      const yi = hucre[j], i = hucre[j + 1], y = yollar[yi], a = y.pts[i - 1], b = y.pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz; if (l2 < 1e-6) continue;
      const l = Math.sqrt(l2);
      const cos = (dx * ux + dz * uz) / (l * ul);
      const tek = y.oneway === 1 || y.oneway === -1 || y.doner, ileri = y.oneway === -1 ? -1 : 1;
      if (tek ? cos * ileri < 0.5 : Math.abs(cos) < 0.5) continue;
      let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
      const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(px - p[0], pz - p[1]);
      if (d > R) continue;
      const maliyet = (d / SIGMA) ** 2 / 2 + (1 - Math.abs(cos)) * 4;
      const eski = enIyi.get(yi);
      if (!eski || maliyet < eski.m) enIyi.set(yi, { yi, i, t, px, pz, d, m: maliyet, s: Ls[yi][i - 1] + l * t, yon: Math.sign(cos) || 1 });
    }
    const liste = [...enIyi.values()].sort((a, b) => a.m - b.m).slice(0, 6);
    liste.push({ yi: -1, m: BOS, px: p[0], pz: p[1] });   // "yol yok" durumu
    adaylar.push(liste);
  }

  // 2) Viterbi
  let onceki = adaylar[0].map((a) => a.m);
  const geri = [new Array(adaylar[0].length).fill(-1)];
  for (let k = 1; k < n; k++) {
    const A = adaylar[k - 1], B = adaylar[k], dr = rotaL[k] - rotaL[k - 1];
    const simdi = new Array(B.length).fill(Infinity), gk = new Array(B.length).fill(-1);
    for (let b = 0; b < B.length; b++) {
      const cb = B[b];
      for (let a = 0; a < A.length; a++) {
        const ca = A[a];
        let g;
        if (ca.yi < 0 || cb.yi < 0) g = ca.yi === cb.yi ? 0 : 2;
        else if (ca.yi === cb.yi) {
          const ilerleme = (cb.s - ca.s) * ca.yon;   // yolun çiziliş yönüne göre işaretli
          g = Math.abs(ilerleme - dr) / BETA + (ilerleme < -1 ? 6 : 0);
        } else {
          const yc = yollar[ca.yi], yd = yollar[cb.yi];
          const ayni = yc.ad && yc.ad === yd.ad;
          g = Math.abs(Math.hypot(cb.px - ca.px, cb.pz - ca.pz) - dr) / BETA + (ayni ? 0.6 : 2.5);
        }
        const top = onceki[a] + g + cb.m;
        if (top < simdi[b]) { simdi[b] = top; gk[b] = a; }
      }
    }
    onceki = simdi; geri.push(gk);
  }
  let son = 0; for (let b = 1; b < onceki.length; b++) if (onceki[b] < onceki[son]) son = b;
  const secim = new Array(n);
  for (let k = n - 1; k >= 0; k--) { secim[k] = adaylar[k][son]; son = geri[k][son]; }
  const eslesen = secim.filter((c) => c.yi >= 0).length;
  if (eslesen < n * 0.5) return null;

  // 3) geometri: aynı yoldaki ardışık adaylar arasında yolun KENDİ köşeleri; yol değişiminde iki yolun buluştuğu nokta
  const out = [];   // { x, z, yi, yon } — yon: +1 yolun çizim yönünde gidiliyor, −1 tersine (ileri/geri şerit seçimi için)
  const ekle = (x, z, yi, yon = 1) => { const s = out[out.length - 1]; if (s && Math.hypot(s.x - x, s.z - z) < 0.3) return; out.push({ x, z, yi, yon }); };
  const yolBoyu = (yi, s0, s1) => {   // yol yi üzerinde s0 → s1 arası köşeler (iki yön)
    const p = yollar[yi].pts, L = Ls[yi];
    if (s1 >= s0) { for (let i = 0; i < p.length; i++) if (L[i] > s0 && L[i] < s1) ekle(p[i][0], p[i][1], yi, 1); }
    else { for (let i = p.length - 1; i >= 0; i--) if (L[i] < s0 && L[i] > s1) ekle(p[i][0], p[i][1], yi, -1); }
  };
  for (let k = 0; k < n; k++) {
    const c = secim[k];
    if (k > 0) {
      const a = secim[k - 1];
      if (a.yi >= 0 && a.yi === c.yi) yolBoyu(c.yi, a.s, c.s);
      else if (a.yi >= 0 && c.yi >= 0) {
        // buluşma: A'nın a'dan sonraki ve B'nin c'den önceki köşeleri arasında en yakın çift (≤ 4 m) → kavşak noktası
        const pa = yollar[a.yi].pts, La = Ls[a.yi], pb = yollar[c.yi].pts, Lb = Ls[c.yi];
        let en = 16, ia = -1, ib = -1;
        for (let i = 0; i < pa.length; i++) {
          const ia_s = (La[i] - a.s) * a.yon; if (ia_s < -1 || ia_s > 40) continue;
          for (let j = 0; j < pb.length; j++) {
            const jb_s = (c.s - Lb[j]) * c.yon; if (jb_s < -1 || jb_s > 40) continue;
            const d = (pa[i][0] - pb[j][0]) ** 2 + (pa[i][1] - pb[j][1]) ** 2; if (d < en) { en = d; ia = i; ib = j; }
          }
        }
        if (ia >= 0) { yolBoyu(a.yi, a.s, La[ia] + (a.yon > 0 ? 0.01 : -0.01)); ekle(pa[ia][0], pa[ia][1], a.yi, a.yon); yolBoyu(c.yi, Lb[ib], c.s); }
      }
    }
    ekle(c.px, c.pz, c.yi, c.yon || 1);
  }
  if (out.length < 2) return null;

  // 4) 6 m'den uzun parçalar bölünür (rota katmanı ve ilerleme hesabı için sık örnek)
  const pts = [], yol = [], yonler = [];
  for (let i = 0; i < out.length; i++) {
    if (i > 0) {
      const a = out[i - 1], b = out[i], d = Math.hypot(b.x - a.x, b.z - a.z), m = Math.floor(d / 6);
      for (let j = 1; j <= m; j++) { const t = j / (m + 1); pts.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]); yol.push(b.yi === a.yi ? b.yi : (t < 0.5 ? a.yi : b.yi)); yonler.push(b.yi === a.yi ? b.yon : (t < 0.5 ? a.yon : b.yon)); }
    }
    pts.push([out[i].x, out[i].z]); yol.push(out[i].yi); yonler.push(out[i].yon);
  }
  return { pts, yol: yol.map((yi) => (yi >= 0 ? yollar[yi] : null)), yon: yonler, oran: eslesen / n };
}
