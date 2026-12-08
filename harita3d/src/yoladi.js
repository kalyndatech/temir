// Yol adları: transportation_name katmanı → yol boyunca zemine yatık, yolu izleyen metin (Canvas doku, kelime başına
// değil tüm ad tek şerit). ~300 m'de bir tekrar; gündüz koyu lacivert, gece açık. Kamera uzaklığına göre görünür
// (karo.ayrinti) ve her kare kameraya göre ters düşmesin diye 180° çevrilir (etiket.js yoladiGuncelle).
import * as THREE from 'three';
import { temizle, cizgiKirp, kenarBol, yayUzunluklari, noktaUz, gonyeler } from './geom2d.js';
import { RENK } from './renk.js';

const TEKRAR = 170, YUK = 0.45, HARF_M = 3.4; // harf yüksekliği (m)
const dokular = new Map(); // ad+tema → {doku, oran}

function doku(ad, gece) {
  const k = (gece ? 'g:' : 'd:') + ad;
  let d = dokular.get(k);
  if (d) return d;
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  const font = '700 60px -apple-system, Roboto, "Segoe UI", sans-serif';
  x.font = font;
  const en = Math.ceil(x.measureText(ad).width) + 12;
  c.width = Math.max(2, en + 8); c.height = 76;
  x.font = font; x.textBaseline = 'middle'; x.textAlign = 'center';
  x.lineJoin = 'round'; x.lineWidth = 9; x.strokeStyle = gece ? RENK.yaziHale.gece : RENK.yaziHale.gun;
  x.strokeText(ad, c.width / 2, 38);
  x.fillStyle = gece ? RENK.yolYazi.gece : RENK.yolYazi.gun;
  x.fillText(ad, c.width / 2, 38);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  d = { doku: t, oran: c.width / c.height };
  dokular.set(k, d);
  return d;
}

export function yolAdlariInsa(ozellikler, donustur, extent, yuk, gece) {
  const grup = new THREE.Group();
  grup.userData.yolAdi = true;
  let sayac = 0;
  for (const oz of ozellikler) {
    if (oz.tur !== 2 || sayac > 120) continue;
    const p = oz.ozellikler;
    const ad = p.name || p.ref;
    if (!ad) continue;
    for (const cizgi of oz.geometri) for (const parca of cizgiKirp(cizgi, extent)) {
      const pts = kenarBol(temizle(parca.pts.map(c => donustur(c[0], c[1]))), 15);
      if (pts.length < 2) continue;
      const uz = yayUzunluklari(pts), L = uz[uz.length - 1];
      const genM = HARF_M * doku(ad, gece).oran;  // metin uzunluğu (m)
      if (L < genM * 0.8) continue;
      const adet = Math.max(1, Math.floor(L / TEKRAR));
      for (let i = 0; i < adet && sayac <= 120; i++) {
        const s = (L / (adet + 1)) * (i + 1);
        const m = yolAdiMesh(ad, pts, uz, s, genM, yuk, gece);
        if (m) { grup.add(m); sayac++; }
      }
    }
  }
  return grup.children.length ? grup : null;
}

// Yol boyunca kıvrılan şerit: s merkezli ±genM/2, u koordinatı yay uzunluğuna göre
function yolAdiMesh(ad, pts, uz, s, genM, yuk, gece) {
  const d = doku(ad, gece);
  const yari = HARF_M / 2;
  const s0 = s - genM / 2, s1 = s + genM / 2;
  const n = Math.max(2, Math.ceil(genM / 6) + 1);
  const poz = [], uv = [], ind = [];
  const orta = noktaUz(pts, uz, s), ortaOnce = noktaUz(pts, uz, Math.max(0, s - 1)), ortaSonra = noktaUz(pts, uz, Math.min(uz[uz.length - 1], s + 1));
  // okuma yönü: batı→doğu (x artan) varsayılan; etiket.js kameraya göre çevirir
  const dx = ortaSonra[0] - ortaOnce[0];
  const ters = dx < 0;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const sS = ters ? s1 - t * genM : s0 + t * genM;
    const p = noktaUz(pts, uz, sS), q = noktaUz(pts, uz, Math.min(uz[uz.length - 1], sS + 0.5)), q0 = noktaUz(pts, uz, Math.max(0, sS - 0.5));
    let tx = q[0] - q0[0], tz = q[1] - q0[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    if (ters) { tx = -tx; tz = -tz; }
    const nx = tz, nz = -tx; // sol normal (metin üstü)
    const y = yuk(p[0], p[1]) + YUK;
    poz.push(p[0] + nx * yari, y, p[1] + nz * yari, p[0] - nx * yari, y, p[1] - nz * yari);
    uv.push(t, 1, t, 0);
    if (i > 0) { const a = (i - 1) * 2; ind.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(poz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ind);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: d.doku, transparent: true, side: THREE.DoubleSide, depthWrite: false, depthTest: false }));   // MapLibre gibi: ad her şeyin üstünde, bina kesmez
  m.renderOrder = 7;
  m.userData.yolAdi = true; m.userData.ters = false; m.userData.ad = ad;   // ters başta false: tanımsızken ilk karede gereksiz 180° çevriliyordu (Isparta 'Ir-Yolu' baş aşağı)
  m.userData.merkez = orta; m.userData.gen = genM; m.userData.y = yuk(orta[0], orta[1]); m.userData.yon = ters ? [-dx, -(ortaSonra[1] - ortaOnce[1])] : [dx, ortaSonra[1] - ortaOnce[1]];
  m.userData.tema = (gc) => { const d2 = doku(ad, gc); m.material.map = d2.doku; m.material.needsUpdate = true; };
  return m;
}

// Her kare: ad ekranda okunur boyda kalsın diye kamera uzaklığına göre büyütülür (MapLibre'deki gibi sabit ekran boyu),
// çakışan / aynı adın yakın tekrarı gizlenir, metin kameraya göre baş aşağıysa 180° çevrilir.
export function yolAdiGuncelle(karoGrubu, kamPoz, kamIleri, tanYari = 0.55) {
  const aday = [];   // alçak kamerada yalnız yakın sokaklar (duvar arkası adlar kalabalık etmesin)
  // pil/hız: sahnenin tamamı gezilmez — yalnız karo gruplarının doğrudan çocuğu olan ad grupları
  for (const karo of karoGrubu.children) for (const g of karo.children) { if (!g.userData.yolAdi || !g.visible) continue; for (const o of g.children) {
    const c = o.userData.merkez;
    const yatay = Math.hypot(c[0] - kamPoz.x, c[1] - kamPoz.z);
    const menzil = Math.max(260, Math.min(1400, (kamPoz.y - (o.userData.y || 0)) * 4));
    if (yatay > menzil) { o.visible = false; continue; }
    o.userData._d = Math.hypot(yatay, kamPoz.y - (o.userData.y || 0));
    aday.push(o);
  } }
  aday.sort((a, b) => a.userData._d - b.userData._d);
  const kabul = [];
  const sagX = -kamIleri.z, sagZ = kamIleri.x;
  for (const o of aday) {
    const c = o.userData.merkez;
    const olcek = Math.max(1, Math.min(7, o.userData._d * tanYari * 2 * 0.021 / HARF_M));   // harf ≈ ekran yüksekliğinin %2'si
    const yari = o.userData.gen * olcek / 2;
    let cakisir = false;
    for (const k of kabul) {
      const d = Math.hypot(c[0] - k.c[0], c[1] - k.c[1]);
      if (d < (yari + k.yari) * 0.8 || (k.ad === o.userData.ad && d < Math.max(220, 5 * yari))) { cakisir = true; break; }
    }
    if (cakisir) { o.visible = false; continue; }
    kabul.push({ c, yari, ad: o.userData.ad });
    o.visible = true;
    o.scale.set(olcek, 1, olcek); o.position.set(c[0] * (1 - olcek), 0, c[1] * (1 - olcek));   // merkezinden büyüt
    const y = o.userData.yon;
    const ayni = (y[0] * sagX + y[1] * sagZ) >= 0;
    if (o.userData.ters !== !ayni) {
      o.userData.ters = !ayni;
      const uv = o.geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), 1 - uv.getY(i));
      uv.needsUpdate = true;
    }
  }
}
