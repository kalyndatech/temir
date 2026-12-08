// Gerçek dünya nesneleri (Serkan 2 Ara 2026: "gerçek hayatı buraya getireceğiz, gerçek konumlarında"): OSM'de KAYITLI olan
// sokak lambası, elektrik direği, pilon, enerji hattı, otobüs durağı, tek ağaç, minare/cami, yaya üst geçidi, yön tabelası ve
// trafik levhaları. Konum uydurulmaz: veri yoksa nesne çizilmez. Veri: app/assets/veri/tr-nesne.json.gz (sunucu/osm-noktalar).
// Çizim 400 m'lik kovalara bölünür (uzaktaki kova gizlenir); teller tek LineSegments; ağaçlar InstancedMesh.
import * as THREE from 'three';
import { Toplayici } from './geom.js';
import { agacGeometri, agacMalzeme } from './bina.js';

export const N_ROLLER = ['celik', 'direkGri', 'beton', 'cam', 'durakCati', 'tas', 'kursun', 'korkuluk', 'tabla', 'levhaArka'];
export const N_RENK = (rol, gece) => {
  switch (N_ROLLER[rol]) {
    case 'celik': return gece ? 0x6A769C : 0x8A93AE;
    case 'direkGri': return gece ? 0x525C80 : 0x6F7896;
    case 'beton': return gece ? 0x7C86A8 : 0xB9C0D4;
    case 'cam': return gece ? 0x2C3F7A : 0x7FA6DC;
    case 'durakCati': return 0x19256F;
    case 'tas': return gece ? 0x8E97B8 : 0xE4E8F2;
    case 'kursun': return gece ? 0x4F5B86 : 0x7C8AAE;
    case 'korkuluk': return gece ? 0x5A668E : 0x9AA4C0;
    case 'tabla': return gece ? 0x7F8AAE : 0xC3CADB;
    default: return gece ? 0x3A4470 : 0x566089;
  }
};
const R = (ad) => N_ROLLER.indexOf(ad);

// Eksen hizalı olmayan kutu: merkez (cx,cz), taban y0, yarı boyutlar ex/ez, yükseklik ey, y ekseninde aci
export function kutu(top, cx, y0, cz, ex, ey, ez, r, aci = 0) {
  const c = Math.cos(aci), s = Math.sin(aci);
  const ilk = top.n;
  for (const [sx, sz] of [[-ex, -ez], [ex, -ez], [ex, ez], [-ex, ez]]) { const x = cx + sx * c - sz * s, z = cz + sx * s + sz * c; top.tepe(x, y0, z, r); top.tepe(x, y0 + ey, z, r); }
  for (let i = 0; i < 4; i++) { const a = ilk + i * 2, b = ilk + ((i + 1) % 4) * 2; top.dortgen(a, b, b + 1, a + 1); }
  top.dortgen(ilk + 1, ilk + 3, ilk + 5, ilk + 7);
}
// n kenarlı (konik olabilir) prizma; rUst=0 → koni
function prizma(top, cx, y0, cz, rAlt, rUst, h, r, n = 8) {
  const ilk = top.n;
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); top.tepe(cx + c * rAlt, y0, cz + s * rAlt, r, c, 0, s); top.tepe(cx + c * rUst, y0 + h, cz + s * rUst, r, c, 0, s); }
  for (let i = 0; i < n; i++) { const a = ilk + i * 2, b = ilk + ((i + 1) % n) * 2; top.dortgen(a, a + 1, b + 1, b); }
  if (rUst > 0.01) { const m = top.tepe(cx, y0 + h, cz, r); for (let i = 0; i < n; i++) top.ucgen(m, ilk + ((i + 1) % n) * 2 + 1, ilk + i * 2 + 1); }
}

// Sokak lambası: 9 m direk, yola doğru 1,8 m kol, ucunda armatür (gece parlar: ayrı toplayıcı)
export function sokakLambasi(top, isik, x, y, z, yol) {
  let ux = 1, uz = 0;
  if (yol) { const dx = yol.px - x, dz = yol.pz - z, l = Math.hypot(dx, dz); if (l > 0.3) { ux = dx / l; uz = dz / l; } }
  kutu(top, x, y, z, 0.09, 9, 0.09, R('direkGri'));
  const aci = Math.atan2(uz, ux);
  kutu(top, x + ux * 0.9, y + 8.85, z + uz * 0.9, 0.95, 0.1, 0.06, R('direkGri'), aci);
  kutu(isik, x + ux * 1.75, y + 8.7, z + uz * 1.75, 0.38, 0.14, 0.16, 0, aci);
}
// Elektrik direği (alçak/orta gerilim): 9,5 m direk + travers + 3 izolatör
export function elektrikDiregi(top, x, y, z, aci = 0) {
  kutu(top, x, y, z, 0.13, 9.5, 0.13, R('beton'));
  kutu(top, x, y + 8.6, z, 1.1, 0.12, 0.07, R('direkGri'), aci);
  const c = Math.cos(aci), s = Math.sin(aci);
  for (const o of [-0.95, 0, 0.95]) kutu(top, x + o * c, y + 8.72, z + o * s, 0.05, 0.22, 0.05, R('cam'));
}
// Yüksek gerilim pilonu: dört ayaklı daralan kafes gövde (28 m) + iki kat konsol
export function pilon(top, x, y, z, aci = 0) {
  const c = Math.cos(aci), s = Math.sin(aci), H = 28, r = R('celik');
  const kose = (yan, ic, yy, yari) => [x + (yan * c - ic * s) * yari, yy, z + (yan * s + ic * c) * yari];
  const cubuk = (a, b, k = 0.11) => {   // a→b arası ince dörtgen çubuk
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, nx = -dz / l * k, nz = dx / l * k;
    const i0 = top.tepe(a[0] - nx, a[1], a[2] - nz, r), i1 = top.tepe(a[0] + nx, a[1], a[2] + nz, r), i2 = top.tepe(b[0] + nx, b[1], b[2] + nz, r), i3 = top.tepe(b[0] - nx, b[1], b[2] - nz, r);
    top.dortgen(i0, i1, i2, i3); top.dortgen(i3, i2, i1, i0);
    if (l < 0.5) { const j0 = top.tepe(a[0] - k, a[1], a[2], r), j1 = top.tepe(a[0] + k, a[1], a[2], r), j2 = top.tepe(b[0] + k, b[1], b[2], r), j3 = top.tepe(b[0] - k, b[1], b[2], r); top.dortgen(j0, j1, j2, j3); top.dortgen(j3, j2, j1, j0); }
    void dy;
  };
  const katlar = [[0, 3.4], [9, 2.1], [18, 1.1], [H, 0.35]];
  for (let k = 1; k < katlar.length; k++) {
    const [y0, g0] = katlar[k - 1], [y1, g1] = katlar[k];
    const alt = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => kose(a, b, y + y0, g0)), ust = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => kose(a, b, y + y1, g1));
    for (let i = 0; i < 4; i++) { cubuk(alt[i], ust[i], 0.13); cubuk(alt[i], ust[(i + 1) % 4], 0.07); cubuk(ust[i], ust[(i + 1) % 4], 0.07); }
  }
  for (const [yy, uzun] of [[20, 6.5], [25, 5]]) { cubuk(kose(-1, 0, y + yy, uzun), kose(1, 0, y + yy, uzun), 0.16); cubuk(kose(-1, 0, y + yy, uzun), kose(0, 0, y + yy + 2, 1), 0.07); cubuk(kose(1, 0, y + yy, uzun), kose(0, 0, y + yy + 2, 1), 0.07); }
}
// Otobüs durağı: yola bakan camlı bekleme cebi (3,2 × 1,4 m) + lacivert çatı
export function durak(top, x, y, z, yol) {
  let aci = 0, px = x, pz = z;
  if (yol) { aci = -yol.yon + Math.PI / 2; const dx = x - yol.px, dz = z - yol.pz, l = Math.hypot(dx, dz) || 1; const uzak = Math.max(l, yol.yariGen + 1.6); px = yol.px + dx / l * uzak; pz = yol.pz + dz / l * uzak; aci = Math.atan2(dz, dx) + Math.PI / 2; }
  const c = Math.cos(aci), s = Math.sin(aci), d = (a, b) => [px + a * c - b * s, pz + a * s + b * c];
  for (const a of [-1.5, 1.5]) { const [qx, qz] = d(a, 0.6); kutu(top, qx, y, qz, 0.05, 2.5, 0.05, R('direkGri')); }
  { const [qx, qz] = d(0, 0.62); kutu(top, qx, y + 0.35, qz, 1.5, 1.9, 0.03, R('cam'), aci); }
  kutu(top, px, y + 2.5, pz, 1.7, 0.1, 0.8, R('durakCati'), aci);
  { const [qx, qz] = d(0, 0.3); kutu(top, qx, y + 0.45, qz, 1.1, 0.06, 0.2, R('direkGri'), aci); }
}
// Akaryakıt istasyonu (OSM amenity=fuel): yola paralel sundurma (14 × 7 m, 5,2 m), dört ayak, iki pompa adası, market kutusu.
// Konum OSM noktası; yön en yakın yola paralel. Giriş-çıkış yolları yalnız haritada çizilmişse (servis yolu) görünür.
export function akaryakit(top, isik, x, y, z, yol) {
  let aci = 0, px = x, pz = z;
  if (yol) {
    aci = Math.atan2(-Math.cos(yol.yon), Math.sin(yol.yon));   // sundurmanın uzun kenarı yol yönünde
    const dx = x - yol.px, dz = z - yol.pz, l = Math.hypot(dx, dz) || 1, uzak = Math.max(l, yol.yariGen + 9);
    px = yol.px + dx / l * uzak; pz = yol.pz + dz / l * uzak;
  }
  const c = Math.cos(aci), s = Math.sin(aci), d = (a, b) => [px + a * c - b * s, pz + a * s + b * c];
  for (const [a, b] of [[-6, -2.6], [6, -2.6], [-6, 2.6], [6, 2.6]]) { const [qx, qz] = d(a, b); kutu(top, qx, y, qz, 0.18, 5.2, 0.18, R('direkGri')); }
  kutu(top, px, y + 5.2, pz, 7, 0.55, 3.5, R('durakCati'), aci);                    // sundurma (lacivert alın)
  kutu(isik, px, y + 5.12, pz, 6.4, 0.06, 2.9, 0, aci);                             // sundurma altı aydınlatma (gece parlar)
  for (const a of [-3.2, 3.2]) { const [qx, qz] = d(a, 0); kutu(top, qx, y, qz, 1.5, 0.18, 0.45, R('beton'), aci); for (const k of [-0.7, 0.7]) { const [rx, rz] = d(a + k, 0); kutu(top, rx, y + 0.18, rz, 0.28, 1.5, 0.22, R('tabla'), aci); } }
  { const [qx, qz] = d(0, 9); kutu(top, qx, y, qz, 5, 3.3, 2.6, R('tas'), aci); kutu(top, qx, y + 3.3, qz, 5.2, 0.2, 2.8, R('levhaArka'), aci); }   // market
  return { x: px, z: pz };
}
// Cami: kurşun kubbe + ince minare (şerefe ve külah). Minare konumu OSM'de ayrı kayıtlıysa orada, değilse yapının yanında.
export function minare(top, x, y, z, boy = 26) {
  prizma(top, x, y, z, 1.25, 1.25, 3, R('tas'), 8);
  prizma(top, x, y + 3, z, 0.85, 0.8, boy - 9, R('tas'), 10);
  prizma(top, x, y + boy - 6.5, z, 1.35, 1.35, 0.5, R('tas'), 10);      // şerefe
  prizma(top, x, y + boy - 6, z, 0.62, 0.6, 2.6, R('tas'), 10);
  prizma(top, x, y + boy - 3.4, z, 0.78, 0, 3.4, R('kursun'), 10);     // külah
}
export function kubbe(top, x, y, z, r = 6) {
  const n = 12, kat = 5, ro = R('kursun');
  let onceki = null;
  for (let k = 0; k <= kat; k++) {
    const a = k / kat * Math.PI / 2, rr = Math.cos(a) * r, yy = y + Math.sin(a) * r * 0.85, sira = [];
    for (let i = 0; i < n; i++) { const b = i / n * Math.PI * 2; sira.push(top.tepe(x + Math.cos(b) * rr, yy, z + Math.sin(b) * rr, ro, Math.cos(b) * Math.cos(a), Math.sin(a), Math.sin(b) * Math.cos(a))); }
    if (onceki) for (let i = 0; i < n; i++) top.dortgen(onceki[i], sira[i], sira[(i + 1) % n], onceki[(i + 1) % n]);
    onceki = sira;
  }
}
// Yaya üst geçidi: yol üstünde 5,6 m'de düz tabla (3 m), korkuluklar, uçlarda ve ortada ayaklar. pts: [[x,z]...], yuk: arazi
export function ustGecit(top, pts, yuk, kat = 1, yukseklik = 5.6) {
  if (pts.length < 2) return null;
  let taban = -Infinity; for (const p of pts) taban = Math.max(taban, yuk(p[0], p[1]));
  const yT = taban + yukseklik + (Math.max(1, kat) - 1) * 5.5;   // üst üste geçitler birbirine girmesin: kat başına 5,5 m
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.3) continue;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, aci = Math.atan2(dz, dx);
    kutu(top, mx, yT - 0.35, mz, l / 2 + 0.05, 0.35, 1.5, R('tabla'), aci);
    const nx = -dz / l * 1.45, nz = dx / l * 1.45;
    for (const k of [-1, 1]) kutu(top, mx + nx * k, yT, mz + nz * k, l / 2, 1.15, 0.05, R('korkuluk'), aci);
  }
  for (const p of [pts[0], pts[pts.length - 1]]) kutu(top, p[0], yuk(p[0], p[1]), p[1], 0.35, yT - 0.35 - yuk(p[0], p[1]), 0.35, R('beton'));
  const o = pts[Math.floor(pts.length / 2)];
  return { x: o[0], y: yT + 2.2, z: o[1] };
}
// Enerji teli: iki askı noktası arası sarkık tel (8 parça) → LineSegments konum dizisine eklenir
export function telEkle(dizi, ax, ay, az, bx, by, bz) {
  const l = Math.hypot(bx - ax, bz - az), sark = Math.min(6, l * 0.035), n = 8;
  let px = ax, py = ay, pz = az;
  for (let i = 1; i <= n; i++) { const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t - sark * 4 * t * (1 - t); dizi.push(px, py, pz, x, y, z); px = x; py = y; pz = z; }
}
let _telM, _isikM;
export function telMalzeme() { if (!_telM) _telM = new THREE.LineBasicMaterial({ color: 0x3C4568, transparent: true, opacity: 0.9 }); return _telM; }
export function armaturMalzeme() { if (!_isikM) _isikM = new THREE.MeshBasicMaterial({ color: 0xD5DAE6, toneMapped: false }); return _isikM; }
export function nesneTema(gece) { armaturMalzeme().color.setHex(gece ? 0xFFE7B8 : 0xD5DAE6); telMalzeme().color.setHex(gece ? 0x8089AC : 0x3C4568); }

// Tek ağaçlar (gerçek konum): InstancedMesh; boy konumdan türetilen sabit sözde rastgele (her açılışta aynı ağaç)
export function agaclar(konumlar) {
  if (!konumlar.length) return null;
  const mesh = new THREE.InstancedMesh(agacGeometri(), agacMalzeme(), konumlar.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), eksen = new THREE.Vector3(0, 1, 0), ton = new THREE.Color();
  for (let i = 0; i < konumlar.length; i++) {
    const [x, y, z] = konumlar[i];
    const r = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1, r2 = Math.abs(Math.sin(x * 39.346 + z * 11.135) * 24634.6345) % 1;
    const olcek = 0.75 + r * 0.6;
    q.setFromAxisAngle(eksen, r2 * Math.PI * 2); s.set(olcek, olcek * (0.9 + r2 * 0.35), olcek); v.set(x, y, z);
    m.compose(v, q, s); mesh.setMatrixAt(i, m);
    const t = 0.88 + r * 0.24; ton.setRGB(t, t, t); mesh.setColorAt(i, ton);
  }
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true; mesh.userData.agac = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// ---------- Levhalar (tuval dokusu; aynı levha tek doku paylaşır) ----------
const _doku = new Map();
function tuval(anahtar, w, h, ciz) {
  let t = _doku.get(anahtar);
  if (!t) { const c = document.createElement('canvas'); c.width = w; c.height = h; ciz(c.getContext('2d'), w, h); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; _doku.set(anahtar, t); if (_doku.size > 400) { const ilk = _doku.keys().next().value; _doku.get(ilk).dispose(); _doku.delete(ilk); } }
  return t;
}
const YAZI = '-apple-system, Roboto, "Helvetica Neue", sans-serif';
// Trafik işareti (kameraya dönük küçük levha): tur 'dur' | 'yolver' | 'hiz' (ek = sayı) | 'giris_yok' | 'u_yasak' | 'sol_yasak' | 'sag_yasak' | 'park_yasak' | 'zorunlu_duz' | 'zorunlu_sag' | 'zorunlu_sol' | 'donel'
export function isaret(tur, ek, x, y, z) {
  const t = tuval('i:' + tur + ':' + (ek ?? ''), 128, 128, (g) => {
    const kirmizi = '#E63946', beyaz = '#FFFFFF', lacivert = '#19256F', mavi = '#1F5FBF';
    const daire = (r, renk) => { g.fillStyle = renk; g.beginPath(); g.arc(64, 64, r, 0, Math.PI * 2); g.fill(); };
    const ok = (aci) => { g.save(); g.translate(64, 64); g.rotate(aci); g.fillStyle = beyaz; g.fillRect(-7, -22, 14, 50); g.beginPath(); g.moveTo(0, -44); g.lineTo(24, -16); g.lineTo(-24, -16); g.closePath(); g.fill(); g.restore(); };
    const donusOku = (ayna) => { g.save(); g.translate(64, 66); if (ayna) g.scale(-1, 1); g.strokeStyle = lacivert; g.lineWidth = 11; g.lineCap = 'butt'; g.beginPath(); g.moveTo(14, 30); g.lineTo(14, -4); g.arcTo(14, -18, 0, -18, 12); g.lineTo(-12, -18); g.stroke(); g.fillStyle = lacivert; g.beginPath(); g.moveTo(-32, -18); g.lineTo(-10, -34); g.lineTo(-10, -2); g.closePath(); g.fill(); g.restore(); };
    const capraz = () => { g.strokeStyle = kirmizi; g.lineWidth = 12; g.beginPath(); g.moveTo(27, 27); g.lineTo(101, 101); g.stroke(); };
    if (tur === 'dur') { g.fillStyle = kirmizi; g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; g[i ? 'lineTo' : 'moveTo'](64 + Math.cos(a) * 62, 64 + Math.sin(a) * 62); } g.closePath(); g.fill(); g.strokeStyle = beyaz; g.lineWidth = 5; g.stroke(); g.fillStyle = beyaz; g.font = '800 44px ' + YAZI; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DUR', 64, 66); }
    else if (tur === 'yolver') { g.fillStyle = kirmizi; g.beginPath(); g.moveTo(4, 12); g.lineTo(124, 12); g.lineTo(64, 120); g.closePath(); g.fill(); g.fillStyle = beyaz; g.beginPath(); g.moveTo(28, 26); g.lineTo(100, 26); g.lineTo(64, 92); g.closePath(); g.fill(); }
    else if (tur === 'hiz') { daire(62, kirmizi); daire(48, beyaz); g.fillStyle = lacivert; g.font = '800 ' + (String(ek).length > 2 ? 44 : 54) + 'px ' + YAZI; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(ek), 64, 67); }
    else if (tur === 'giris_yok') { daire(62, kirmizi); g.fillStyle = beyaz; g.fillRect(22, 52, 84, 24); }
    else if (tur === 'u_yasak' || tur === 'sol_yasak' || tur === 'sag_yasak') { daire(62, kirmizi); daire(49, beyaz); if (tur === 'u_yasak') { g.strokeStyle = lacivert; g.lineWidth = 11; g.beginPath(); g.moveTo(82, 96); g.lineTo(82, 58); g.arc(64, 58, 18, 0, Math.PI, true); g.lineTo(46, 74); g.stroke(); g.fillStyle = lacivert; g.beginPath(); g.moveTo(46, 94); g.lineTo(30, 70); g.lineTo(62, 70); g.closePath(); g.fill(); } else donusOku(tur === 'sag_yasak'); capraz(); }
    else if (tur === 'park_yasak') { daire(62, kirmizi); daire(49, mavi); capraz(); }
    else if (tur === 'zorunlu_duz' || tur === 'zorunlu_sag' || tur === 'zorunlu_sol') { daire(62, mavi); g.strokeStyle = beyaz; g.lineWidth = 3; g.beginPath(); g.arc(64, 64, 59, 0, Math.PI * 2); g.stroke(); ok(tur === 'zorunlu_duz' ? 0 : tur === 'zorunlu_sag' ? Math.PI / 2 : -Math.PI / 2); }
    else if (tur === 'donel') { daire(62, mavi); g.strokeStyle = beyaz; g.lineWidth = 10; for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; g.beginPath(); g.arc(64, 64, 30, a, a + 1.5); g.stroke(); } }
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.position.set(x, y, z); s.scale.set(1.5, 1.5, 1); s.renderOrder = 5;
  return s;
}
// Ad levhası (kameraya dönük): üst geçit adı, yerleşim giriş levhası, cami adı
export function adLevhasi(ad, x, y, z, zemin = '#19256F') {
  const metin = String(ad).slice(0, 34);
  const t = tuval('a:' + zemin + metin, 512, 96, (g, w, h) => { g.fillStyle = zemin; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 14); g.fill(); g.strokeStyle = '#FFFFFF'; g.lineWidth = 4; g.stroke(); g.fillStyle = '#FFFFFF'; let b = 46; g.font = '700 ' + b + 'px ' + YAZI; while (g.measureText(metin).width > w - 40 && b > 20) { b -= 2; g.font = '700 ' + b + 'px ' + YAZI; } g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(metin, w / 2, h / 2 + 2); });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.position.set(x, y, z); s.scale.set(8, 1.5, 1); s.renderOrder = 5;
  return s;
}
// Yön tabelası (yol kenarında, gelen sürücüye bakan sabit levha): hedef adları + yol kodu + ok. yon: yolun gidiş yönü (rad)
export function yonTabelasi(top, hedefler, kod, x, y, z, yon, sagaAyril, otoyol) {
  const satir = hedefler.slice(0, 3), w = 512, h = 96 + satir.length * 64;
  const zemin = otoyol ? '#0E7A45' : '#1F5FBF';
  const t = tuval('y:' + zemin + sagaAyril + kod + satir.join('|'), w, h, (g) => {
    g.fillStyle = zemin; g.beginPath(); g.roundRect(3, 3, w - 6, h - 6, 16); g.fill(); g.strokeStyle = '#FFFFFF'; g.lineWidth = 6; g.stroke();
    g.fillStyle = '#FFFFFF'; g.textBaseline = 'middle'; g.textAlign = 'left';
    satir.forEach((m, i) => { let b = 46; g.font = '700 ' + b + 'px ' + YAZI; while (g.measureText(m).width > w - 150 && b > 22) { b -= 2; g.font = '700 ' + b + 'px ' + YAZI; } g.fillText(m, 28, 52 + i * 64); });
    // ok: düz (yukarı) ya da sağa ayrılış (sağ üst çapraz)
    g.save(); g.translate(w - 62, 60); g.rotate(sagaAyril ? Math.PI / 4 : 0); g.fillRect(-7, -14, 14, 44); g.beginPath(); g.moveTo(0, -40); g.lineTo(24, -10); g.lineTo(-24, -10); g.closePath(); g.fill(); g.restore();
    if (kod) { const k = String(kod).slice(0, 12); g.font = '700 34px ' + YAZI; const kw = g.measureText(k).width + 28; g.fillStyle = '#FFFFFF'; g.beginPath(); g.roundRect(24, h - 62, kw, 44, 8); g.fill(); g.fillStyle = zemin; g.fillText(k, 38, h - 39); }
  });
  const en = 4.6, boy = en * h / w, yT = y + 3.4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(en, boy), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
  mesh.position.set(x, yT + boy / 2, z); mesh.rotation.y = -yon; mesh.renderOrder = 4;
  // arka yüz + iki direk
  const sx = Math.cos(yon), sz = Math.sin(yon);
  for (const k of [-1, 1]) kutu(top, x + sx * k * (en / 2 - 0.35) + Math.sin(yon) * 0.08, y, z + sz * k * (en / 2 - 0.35) - Math.cos(yon) * 0.08, 0.08, 3.4 + boy, 0.08, R('direkGri'));
  kutu(top, x + Math.sin(yon) * 0.05, yT, z - Math.cos(yon) * 0.05, en / 2, boy, 0.03, R('levhaArka'), -yon + Math.PI);
  return mesh;
}
