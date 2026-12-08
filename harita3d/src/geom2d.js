// 2B geometri yardımcıları — three.js'siz (motor ve Node denetim betikleri ortak): temizleme, gönye, şerit, kesikli,
// daire, çokgen içi nokta, yeniden örnekleme, karo kırpma, yarı düzlem kırpma.

// Ardışık yinelenen noktaları at; [ [x,z], ... ]
export function temizle(noktalar) {
  const out = [];
  for (const p of noktalar) {
    const s = out[out.length - 1];
    if (!s || Math.abs(s[0] - p[0]) > 1e-3 || Math.abs(s[1] - p[1]) > 1e-3) out.push(p);
  }
  return out;
}

// Her tepe için gönye (miter) normal vektörü ve uzunluk çarpanı: [[nx, nz, carpan], ...]
export function gonyeler(pts) {
  const n = pts.length;
  const out = new Array(n);
  const kapali = n > 3 && Math.abs(pts[0][0] - pts[n - 1][0]) < 1e-6 && Math.abs(pts[0][1] - pts[n - 1][1]) < 1e-6; // kapalı halka (döner kavşak): dikişsiz
  for (let i = 0; i < n; i++) {
    let dx1 = 0, dz1 = 0, dx2 = 0, dz2 = 0;
    const onceki = i > 0 ? pts[i - 1] : (kapali ? pts[n - 2] : null), sonraki = i < n - 1 ? pts[i + 1] : (kapali ? pts[1] : null);
    if (onceki) { dx1 = pts[i][0] - onceki[0]; dz1 = pts[i][1] - onceki[1]; }
    if (sonraki) { dx2 = sonraki[0] - pts[i][0]; dz2 = sonraki[1] - pts[i][1]; }
    if (!onceki) { dx1 = dx2; dz1 = dz2; }
    if (!sonraki) { dx2 = dx1; dz2 = dz1; }
    const l1 = Math.hypot(dx1, dz1) || 1, l2 = Math.hypot(dx2, dz2) || 1;
    // sola dik normaller (y yukarı, x doğu, z güney): n = (dz, -dx)
    const n1x = dz1 / l1, n1z = -dx1 / l1;
    const n2x = dz2 / l2, n2z = -dx2 / l2;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    let carpan = 1 / Math.max(0.35, mx * n1x + mz * n1z); // keskin köşede sınırla (~2,8×)
    out[i] = [mx, mz, carpan];
  }
  return out;
}

// Çizgiyi yana kaydır (ofset metre; + sol)
export function ofsetle(pts, g, ofset) {
  return pts.map((p, i) => [p[0] + g[i][0] * g[i][2] * ofset, p[1] + g[i][1] * g[i][2] * ofset]);
}

// Şerit: pts [[x,z]], yarım genişlik, yükseklik, rol → toplayıcıya ekler
export function serit(top, pts, yariGen, y, rol, g) {
  if (pts.length < 2) return;
  g = g || gonyeler(pts);
  let onceSol = -1, onceSag = -1;
  for (let i = 0; i < pts.length; i++) {
    const [mx, mz, c] = g[i];
    const w = yariGen * c;
    const sol = top.tepe(pts[i][0] + mx * w, y, pts[i][1] + mz * w, rol);
    const sag = top.tepe(pts[i][0] - mx * w, y, pts[i][1] - mz * w, rol);
    if (i > 0) { top.ucgen(onceSol, sag, onceSag); top.ucgen(onceSol, sol, sag); }
    onceSol = sol; onceSag = sag;
  }
}

// Kesikli şerit: cizgi/bosluk metre
export function kesikliSerit(top, pts, yariGen, y, rol, cizgi, bosluk) {
  const uz = yayUzunluklari(pts);
  const toplam = uz[uz.length - 1];
  let s = 0;
  while (s < toplam) {
    const e = Math.min(toplam, s + cizgi);
    const parca = altParca(pts, uz, s, e);
    if (parca.length >= 2) serit(top, parca, yariGen, y, rol);
    s = e + bosluk;
  }
}

// Birikimli yay uzunlukları
export function yayUzunluklari(pts) {
  const uz = [0];
  for (let i = 1; i < pts.length; i++) uz.push(uz[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return uz;
}

// Yay uzunluğu s0..s1 arası alt çizgi
export function altParca(pts, uz, s0, s1) {
  const out = [];
  out.push(noktaUz(pts, uz, s0));
  for (let i = 0; i < pts.length; i++) if (uz[i] > s0 && uz[i] < s1) out.push(pts[i]);
  out.push(noktaUz(pts, uz, s1));
  return out;
}
export function noktaUz(pts, uz, s) {
  for (let i = 1; i < pts.length; i++) {
    if (uz[i] >= s) {
      const t = (uz[i] - uz[i - 1]) > 0 ? (s - uz[i - 1]) / (uz[i] - uz[i - 1]) : 0;
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    }
  }
  return pts[pts.length - 1];
}

// Zemin dairesi (kavşak kaplaması)
export function daire(top, cx, cz, r, y, rol, dilim = 10) {
  const m = top.tepe(cx, y, cz, rol);
  const ilk = top.n;
  for (let i = 0; i < dilim; i++) {
    const a = i / dilim * Math.PI * 2;
    top.tepe(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, rol);
  }
  for (let i = 0; i < dilim; i++) top.ucgen(m, ilk + (i + 1) % dilim, ilk + i);
}

// Nokta çokgen içinde mi (ışın yöntemi) — halka [[x,z]]
export function icindeMi(px, pz, halka) {
  let ic = false;
  for (let i = 0, j = halka.length - 1; i < halka.length; j = i++) {
    const xi = halka[i][0], zi = halka[i][1], xj = halka[j][0], zj = halka[j][1];
    if (((zi > pz) !== (zj > pz)) && (px < (xj - xi) * (pz - zi) / ((zj - zi) || 1e-12) + xi)) ic = !ic;
  }
  return ic;
}

export function sinirKutu(halka) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of halka) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; }
  return { x0, z0, x1, z1 };
}

// Belirlenimci rastgele (karo başına aynı ağaçlar)
export function tohum(s) {
  let a = s >>> 0 || 1;
  return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
}

// Çokgen içinde rastgele noktalar
export function cokgenNoktalar(dis, icler, adet, rnd) {
  const k = sinirKutu(dis);
  const out = [];
  let deneme = 0;
  while (out.length < adet && deneme < adet * 6) {
    deneme++;
    const x = k.x0 + rnd() * (k.x1 - k.x0), z = k.z0 + rnd() * (k.z1 - k.z0);
    if (!icindeMi(x, z, dis)) continue;
    let delik = false;
    for (const h of icler) if (icindeMi(x, z, h)) { delik = true; break; }
    if (!delik) out.push([x, z]);
  }
  return out;
}

// Çokgen alanı (m²), mutlak
export function alan(halka) {
  let a = 0;
  for (let i = 0, j = halka.length - 1; i < halka.length; j = i++) a += (halka[j][0] + halka[i][0]) * (halka[j][1] - halka[i][1]);
  return Math.abs(a / 2);
}

// Çizgiyi sabit adımla yeniden örnekle (s0..s1, adım m) — kıvrımlı oklar için
export function ornekle(pts, uz, s0, s1, adim = 1) {
  const out = [];
  s0 = Math.max(0, s0); s1 = Math.min(uz[uz.length - 1], s1);
  if (s1 - s0 < adim) return out;
  for (let s = s0; s <= s1; s += adim) out.push(noktaUz(pts, uz, s));
  const son = noktaUz(pts, uz, s1);
  const o = out[out.length - 1];
  if (Math.hypot(o[0] - son[0], o[1] - son[1]) > 0.2) out.push(son);
  return out;
}

// ornekle + özgün köşe noktaları: eşit adımlı örnek köşeyi ~adim/3 keser (dar sokakta çizgi yoldan taşar); köşeler korunur.
// Örneğe 1,5 m'den yakın köşe eklenmez (çok kısa parça şerit normalini bozar). (7 Ara rota çizimi düzeltmesi)
export function ornekleKoseli(pts, uz, s0, s1, adim = 1) {
  const out = ornekle(pts, uz, s0, s1, adim);
  if (out.length < 2) return out;
  s0 = Math.max(0, s0); s1 = Math.min(uz[uz.length - 1], s1);
  const son = [];
  let k = 0;
  for (let i = 0; i < out.length; i++) {
    const si = Math.min(s1, s0 + i * adim);
    son.push(out[i]);
    const sj = i + 1 < out.length ? Math.min(s1, s0 + (i + 1) * adim) : s1;
    while (k < uz.length && uz[k] <= si + 1.5) k++;
    while (k < uz.length && uz[k] < sj - 1.5) { son.push(pts[k].slice()); k++; }
  }
  return son;
}

// Tepe noktasındaki yön değişimi (derece, + sağ / − sol; sahne: x doğu, z güney)
export function donusAcisi(o, p, q) {
  const a1 = Math.atan2(p[0] - o[0], -(p[1] - o[1]));
  const a2 = Math.atan2(q[0] - p[0], -(q[1] - p[1]));
  let d = (a2 - a1) * 180 / Math.PI;
  while (d > 180) d -= 360; while (d < -180) d += 360;
  return d;
}

// ---------- Karo kırpma (dikişsiz komşu karolar) ----------
// Çizgiyi [0,e]×[0,e] karesine kırpar; parçalar döner: {pts, basKenar, sonKenar} (kenar=true → uç kapağı çizilmez)
export function cizgiKirp(pts, e) {
  const icinde = (p) => p[0] >= 0 && p[0] <= e && p[1] >= 0 && p[1] <= e;
  const out = [];
  let parca = null, parcaBasKenar = false;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const k = kesit(a, b, e);
    if (!k) { if (parca) { out.push({ pts: parca, basKenar: parcaBasKenar, sonKenar: true }); parca = null; } continue; }
    const [t0, t1] = k;
    const p0 = t0 === 0 ? a : [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
    const p1 = t1 === 1 ? b : [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
    if (!parca) { parca = [p0]; parcaBasKenar = t0 > 0 || !icinde(a); }
    parca.push(p1);
    if (t1 < 1) { out.push({ pts: parca, basKenar: parcaBasKenar, sonKenar: true }); parca = null; }
  }
  if (parca) out.push({ pts: parca, basKenar: parcaBasKenar, sonKenar: false });
  return out;
}
// Liang–Barsky: parça [t0,t1] ya da null
function kesit(a, b, e) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const p = [-dx, dx, -dz, dz], q = [a[0], e - a[0], a[1], e - a[1]];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue; }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
    else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [t0, t1];
}

// Çokgen halkasını [0,e]² karesine kırp (Sutherland–Hodgman); kapalı halka döner (boşsa [])
export function halkaKirp(halka, e) {
  let out = halka.slice();
  if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  const kenarlar = [
    (p) => p[0] >= 0, (p) => p[0] <= e, (p) => p[1] >= 0, (p) => p[1] <= e,
  ];
  const kesisim = [
    (a, b) => { const t = (0 - a[0]) / (b[0] - a[0]); return [0, a[1] + (b[1] - a[1]) * t]; },
    (a, b) => { const t = (e - a[0]) / (b[0] - a[0]); return [e, a[1] + (b[1] - a[1]) * t]; },
    (a, b) => { const t = (0 - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, 0]; },
    (a, b) => { const t = (e - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, e]; },
  ];
  for (let k = 0; k < 4; k++) {
    if (!out.length) return [];
    const giris = out; out = [];
    for (let i = 0; i < giris.length; i++) {
      const cur = giris[i], prev = giris[(i + giris.length - 1) % giris.length];
      const ci = kenarlar[k](cur), pi = kenarlar[k](prev);
      if (ci) { if (!pi) out.push(kesisim[k](prev, cur)); out.push(cur); }
      else if (pi) out.push(kesisim[k](prev, cur));
    }
  }
  if (out.length < 3) return [];
  out.push([out[0][0], out[0][1]]);
  return out;
}

// Uzun kenarları böl (arazi takibi): adım m (sahne birimi)
export function kenarBol(pts, adim) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(l / adim));
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}

// Yarı düzlem kırpma: nx*x + nz*z >= c olan taraf kalır (kapalı halka döner, boşsa [])
export function yariDuzlemKirp(halka, nx, nz, c) {
  let giris = halka.slice();
  if (giris.length > 1 && giris[0][0] === giris[giris.length - 1][0] && giris[0][1] === giris[giris.length - 1][1]) giris.pop();
  const out = [];
  const ic = (p) => nx * p[0] + nz * p[1] >= c;
  for (let i = 0; i < giris.length; i++) {
    const cur = giris[i], prev = giris[(i + giris.length - 1) % giris.length];
    const ci = ic(cur), pi = ic(prev);
    const kes = () => { const d1 = nx * prev[0] + nz * prev[1] - c, d2 = nx * cur[0] + nz * cur[1] - c; const t = d1 / (d1 - d2); return [prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]; };
    if (ci) { if (!pi) out.push(kes()); out.push(cur); }
    else if (pi) out.push(kes());
  }
  if (out.length < 3) return [];
  out.push([out[0][0], out[0][1]]);
  return out;
}

// Noktanın doğru parçasına uzaklığı ve izdüşümü
export function parcayaUzaklik(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9;
  let t = ((px - a[0]) * dx + (pz - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
  const x = a[0] + dx * t, z = a[1] + dz * t;
  return { d: Math.hypot(px - x, pz - z), x, z, t };
}

