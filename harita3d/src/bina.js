// Binalar (ekstrüzyon, araziye oturur, AO benzeri alt kenar, gece pencere ışıltısı), zemin örtüsü
// (landuse/landcover/park/water/aeroway: küçük çokgenler araziye yatık çizilir, hepsi arazi tepelerine boyanır; su düzlenir),
// ağaçlar. Karo sınırında kırpma (dikişsiz).
import * as THREE from 'three';
import { suDokusuEkle, zeminDokusuEkle, kameraYakiniGizle } from './doku.js';
import { Toplayici, temizle, cokgenDoldur, cokgenNoktalar, alan, renkYaz, serit, halkaKirp, kenarBol, sinirKutu } from './geom.js';
import { halkaKutupla } from './mvt.js';
import { renk, rgb, palet } from './renk.js';
import { ROL_ADLARI } from './arazi.js';
import { yollaKirp } from './binakirp.js';
import { binaYuksekligi } from './binayuk.js';
import { seraBul } from './sera.js';

// ---------- Binalar ----------
const R_CEPHE = 0, R_CATI = 1, R_CEPHE_ALT = 2, R_KIREMIT = 3;   // rol = taban rol + 4 × yükseklik kovası
// Yüksekliğe göre renk (Serkan 6 Ara 2026, MapLibre "binaları 3B göster" örneği): alçak bina açık gri-leylak,
// yükseldikçe doygun mavi. 6 kova (≤6, 12, 20, 32, 50, >50 m); rol = taban rol + 3 × kova.
const KOVA_SINIR = [8, 14, 22, 35, 55];   // (akşam: çoğu bina açık gri kalsın, yalnız yüksekler mavi — Serkan "renk skalası böyle")
const kovaNo = (h) => { let k = 0; while (k < KOVA_SINIR.length && h > KOVA_SINIR[k]) k++; return k; };
const _bc = new THREE.Color(), _bd = new THREE.Color();
const BINA_ALCAK = 0xDADBE0, BINA_YUKSEK = 0x8F9BBE;   // açık gri → kraliyet mavisi (MapLibre örneğindeki geçiş)
// Bina görünüm ayarları (Serkan 6 Ara 2026, MapLibre "rounded corners" örneği: köşe yarıçapı, yükseklik çarpanı, saydamlık, renk).
// carpan/opak gölgelendiricide (anında); kose inşada (karolar yeniden kurulur); renk tepe renklerinde (tema yeniden yazar).
export const binaAyar = { carpan: { value: 1 }, opak: { value: 1 }, kose: 0, renk: 'oto', detay: false, desen: { value: 0 } };   // detay: kırma çatı + kat/pencere deseni ('Klasik' tema, 7 Ara)
const BINA_SEMA = { mavi: [0xC4C8D8, 0x4169E1], turkuaz: [0xCFE3E6, 0x0E8C96], mor: [0xD6D0E8, 0x6A3FC0], yesil: [0xD3E3D6, 0x1F8F5A], gul: [0xE8D3DC, 0xC2386B] };
const BINA_ROL = (rol, gece) => {
  const taban = rol % 4, kova = Math.floor(rol / 4) % 6, varyant = Math.floor(rol / 24), k = kova / KOVA_SINIR.length;   // 0…1
  const sema = BINA_SEMA[binaAyar.renk];
  if ((!sema && palet.ad === 'gercekci') || (palet.ad === 'klasik' && !gece)) {   // Klasik: gündüz her zaman kiremit çatı + açık duvar
    // krem duvar (yüksek binada bir ton gri-serin), düz çatı açık taş, eğimli çatı kiremit; binadan binaya fark yükseklikten
    _bc.set(renk(taban === R_KIREMIT ? 'kiremit' : taban === R_CATI ? 'cati' : taban === R_CEPHE_ALT ? 'cepheAlt' : 'cephe', gece));
    if (taban !== R_KIREMIT) _bc.lerp(_bd.set(gece ? 0x2A3350 : 0xC4C9CE), k * (palet.ad === 'klasik' ? 0.25 : 0.45));
    return _bc.getHex();
  }
  if (palet.ad === 'menekse' && !gece) {   // Menekşe: eflatun-lacivert kutular — çatı açık, cephe koyu, zemin katı en koyu; yüksek bina bir ton mavi
    _bc.set(renk(taban === R_CATI || taban === R_KIREMIT ? 'cati' : taban === R_CEPHE_ALT ? 'cepheAlt' : 'cephe', gece));
    // 8 Ara (Serkan: "binalarda birden fazla renk var, tonlar birbirine yakın"): yükseklik kovasına göre dört yakın ton (eflatun, mavi-gri, gül-gri, arduvaz)
    // 8 Ara (2. tur, Serkan "gölge, derinlik, farklı renkler"): ton artık BİNADAN BİNAYA (konum özetinden 4 varyant) değişir —
    // yalnız yükseklikle değişince sık dokulu mahallede hepsi aynı renkti. Eflatun / mavi-leylak / gül-eflatun / arduvaz; yüksek
    // bina bir tık maviye kayar. Çatı cepheden belirgin açık, zemin katı koyu → kutular derinlikli okunur.
    const ton = [0x8C80BE, 0x7088C6, 0xA286B4, 0x6C6FA2][varyant % 4];
    _bc.lerp(_bd.set(ton), taban === R_CATI || taban === R_KIREMIT ? 0.35 : 0.55);
    if (kova >= 3) _bc.lerp(_bd.set(0x6878B8), 0.15 * (kova - 2) / 3);
    if (taban === R_CATI || taban === R_KIREMIT) _bc.lerp(_bd.set(0xC8C4E4), 0.25);
    return _bc.getHex();
  }
  _bc.set(sema ? sema[0] : BINA_ALCAK).lerp(_bd.set(sema ? sema[1] : BINA_YUKSEK), Math.pow(k, 1.15));
  // çatı en açık, cephe koyu, zemin katı daha koyu → kutu hacimli okunur; gece hepsi koyulaşır (lacivert kalır)
  if (gece && !sema) _bc.lerp(_bd.set(0x5568D8), 0.4);
  _bc.multiplyScalar((taban === R_CATI || taban === R_KIREMIT ? 1.0 : taban === R_CEPHE_ALT ? 0.56 : 0.66) * (gece ? 0.45 : 1));
  return _bc.getHex();
};
const VARSAYILAN_YUKSEKLIK = 8;

export function binaInsa(...a) { const g = binaInsaAdim(...a); let r; while (!(r = g.next()).done); return r.value; }

// Zaman dilimli bina inşası (1 Ara 2026): ~4 ms'de bir yield, karo iş kuyruğu kalanı sonraki karelere yayar
export function* binaInsaAdim(ozellikler, donustur, extent, yuk, gece, rnd, yolDizini = [], geri = null, bolge = null, catiSor = null) {
  const top = new Toplayici(), seraTop = new Toplayici();   // seraTop: seralar (kat/pencere deseni yok, alçak, yarı saydam)
  top.uvHep = true;   // cephe: u = duvar boyunca m, v = kat no (kat deseni gölgelendiricide)
  const pencere = [];
  const tabanlar = [], turler = [];
  // kırpmada yalnız araç yolları: yaya yolu, patika, servis/avlu yolu, tünel, köprü, döner kavşak hayaleti binayı kesmez
  const anaYollar = yolDizini.filter((y) => !y.tunel && !y.kopru && !y.hayalet && y.sinif !== 'path' && y.sinif !== 'service' && y.sinif !== 'track');
  let dilim = performance.now();
  for (const oz of ozellikler) {
    if (performance.now() - dilim > 4) { yield; dilim = performance.now(); }
    if (oz.tur !== 3) continue;
    const p = oz.ozellikler;
    const renderH = parseFloat(p.render_height);
    let h = Number.isFinite(renderH) && renderH > 0 ? renderH : VARSAYILAN_YUKSEKLIK;
    let h0 = parseFloat(p.render_min_height);
    if (!Number.isFinite(h0) || h0 < 0) h0 = 0;
    if (h0 >= h) h0 = 0;
    // Kat yüksekliği (Serkan 1 Ara "binalar gerçek yükseklik ve şekilleriyle, kaç katlı oldukları görünsün"): OpenMapTiles
    // render_height = OSM height ya da building:levels × 3,66 m → 3,66'nın katıysa kat sayısı oradan, değilse ~3 m/kat
    const katYukGercek = (hh) => Math.abs(hh / 3.66 - Math.round(hh / 3.66)) < 0.04 ? 3.66 : Math.max(2.8, hh / Math.max(1, Math.round(hh / 3.1)));
    for (const c of halkaKutupla(oz.geometri)) {
      const disK = halkaKirp(c.dis, extent); if (disK.length < 4) continue;
      const catiU = catiSor ? catiSor(disK) : null;   // uydu fotoğrafındaki çatı rengi (null: görüntü yok)
      let dis = temizle(disK.map(q => donustur(q[0], q[1])));
      const icler = c.icler.map(ic => temizle(halkaKirp(ic, extent).map(q => donustur(q[0], q[1])))).filter(ic => ic.length >= 4);
      if (dis.length < 4) continue;
      // Bina haritadaki ayak iziyle AYNEN çizilir (Serkan 2 Ara 2026 "binalar haritada gördüklerinin aynısı"): hiçbir bina silinmez.
      // Eskiden yola değen bina kırpılıyor/siliniyordu → Isparta merkezde binaların %14'ü yok, alanın %26'sı kayıp. Neden bizim
      // yol genişliğimizin gerçek sokaktan geniş olması ve binanın içinden/altından geçen pasaj, avlu yollarıydı.
      // Şimdi: yalnız ana araç yoluna (yaya/servis/tünel/köprü hariç) taşan İNCE şerit kırpılır (alanın ≤ %8'i); fazlası veri değil
      // bizim yol genişliğimiz → bina olduğu gibi kalır, yol yüzeyi bina duvarında biter.
      if (anaYollar.length) {
        const k = yollaKirp(dis, anaYollar, 0.05);
        if (k.length >= 4 && k !== dis && Math.abs(alan(k)) >= Math.abs(alan(dis)) * 0.92) dis = k;
      }
      // taban: ayak izinin en düşük arazi noktası (yamaçta gömülü kalır, havada kalmaz)
      // yükseklik: OSM gerçek değeri yoksa GHSL tahmini (binayuk.js) — her bina (dış halka) ayrı
      let hB = h, katYuk = katYukGercek(h), seraMi = false, katSay = 99, alanM = 1e9;
      if (geri) {
        let cx = 0, cz = 0; for (const q of dis) { cx += q[0]; cz += q[1]; } cx /= dis.length; cz /= dis.length;
        const [lat, lng] = geri(cx, cz);
        // sera (OSM building=greenhouse, veri/sera.bin.gz): çok katlı bina gibi değil, alçak ve yarı saydam örtü olarak çizilir
        seraMi = seraBul(lat, lng, Math.max(14, Math.sqrt(Math.abs(alan(dis))) * 0.45));
        const t = binaYuksekligi(renderH, Math.abs(alan(dis)), lat, lng);
        hB = Math.max(h0 + 2.5, t.h); katYuk = t.gercek ? katYukGercek(hB) : 3.0;
        katSay = Math.max(1, Math.round((hB - h0) / katYuk)); alanM = Math.abs(alan(dis));
      }
      // çatı: en YÜKSEK noktadan h yukarıda (Serkan 1 Ara "bazı binalar hiç görünmüyor": yamaçta çatı en düşük noktaya göre
      // hesaplanınca alçak binalar üst taraftaki arazinin içinde kalıyordu — Isparta)
      let taban = Infinity, tepe = -Infinity;
      for (const q of dis) { const y = yuk(q[0], q[1]); if (y < taban) taban = y; if (y > tepe) tepe = y; }
      if (!Number.isFinite(taban)) { taban = 0; tepe = 0; }
      if (seraMi) {
        const su = tepe + 3.4;
        cokgenDoldur(seraTop, dis, icler, su, 0);
        for (const halka of [dis, ...icler]) duvar(seraTop, halka, taban - 0.5, su, taban, [], rnd, taban, 3.4);
        continue;
      }
      const alt = taban + h0 - (h0 > 0 ? 0 : 1.5), ust = tepe + hB;
      const ko = 4 * (kovaNo(hB - h0) + 6 * ((Math.abs(Math.floor(dis[0][0] * 0.37) * 73856093 ^ Math.floor(dis[0][1] * 0.37) * 19349663) >>> 0) % 4)), n0 = top.n;   // + bina varyantı (renk tonu)
      // Bina türü (Serkan 6 Ara 2026 "gerçek mimari"): karo verisinde yapı türü yok → bölge (sanayi/ticaret alanı), kat ve
      // taban alanından çıkarılır. 0 apartman (balkonlu), 1 ev, 2 sanayi/depo, 3 ticari (cam cephe). Cephe deseni gölgelendiricide.
      let tur = 0;
      { let bx = 0, bz = 0; for (const q of dis) { bx += q[0]; bz += q[1]; } bx /= dis.length; bz /= dis.length;
        const bl = bolge ? bolge(bx, bz) : null;
        if (bl === 'sanayi' || (alanM > 1500 && katSay <= 3)) tur = 2;
        else if (bl === 'ticari' && katSay >= 2) tur = 3;
        else if (katSay <= 2 && alanM <= 260) tur = 1; }
      // Ev / apartman ayrımı (Serkan 2 Ara 2026): en çok 2 katlı, küçük (≤ 260 m²), avlusuz, sade ayak izli yapı müstakil EV
      // sayılır ve kırma çatıyla çizilir; diğerleri düz çatılı apartman/iş yeri. (Karo verisinde yapı türü yok; kat ve alandan.)
      // 2 Ara akşam (Panorama): binalar sade kutu — kırma çatı kapalı (KIRMA_CATI)
      // Eğimli (kiremit) çatı kararı: uydu görüntüsü varsa ONA göre (çatı pikselleri kırmızı-turuncu mu); yoksa yalnız 1–2 katlı
      // küçük evler (Türkiye'de müstakil evde eğimli çatı yaygın; apartmana tahminle çatı konmaz).
      const egimli = catiU ? catiU.kiremit && alanM <= 2500 : (katSay <= 2 && alanM <= 260);
      if (binaAyar.detay && egimli && alanM >= 25 && !icler.length && dis.length <= 14 && h0 === 0) {
        let mx = 0, mz = 0; const n = dis.length - (dis[0][0] === dis[dis.length - 1][0] && dis[0][1] === dis[dis.length - 1][1] ? 1 : 0);
        for (let i = 0; i < n; i++) { mx += dis[i][0]; mz += dis[i][1]; } mx /= n; mz /= n;
        const cy = Math.min(3.4, 1.2 + Math.sqrt(alanM) * 0.09), ic = [];
        for (let i = 0; i < n; i++) ic.push([mx + (dis[i][0] - mx) * 0.35, mz + (dis[i][1] - mz) * 0.35]);
        for (let i = 0; i < n; i++) {
          const a = dis[i], b = dis[(i + 1) % n], c = ic[(i + 1) % n], d = ic[i];
          // saçak 0,35 m dışarı taşar
          const ax = mx + (a[0] - mx) * 1.06, az = mz + (a[1] - mz) * 1.06, bx = mx + (b[0] - mx) * 1.06, bz = mz + (b[1] - mz) * 1.06;
          const i0 = top.tepe(ax, ust - 0.05, az, R_KIREMIT + ko), i1 = top.tepe(bx, ust - 0.05, bz, R_KIREMIT + ko), i2 = top.tepe(c[0], ust + cy, c[1], R_KIREMIT + ko), i3 = top.tepe(d[0], ust + cy, d[1], R_KIREMIT + ko);
          top.dortgen(i0, i1, i2, i3);   // tek yüz (malzeme çift taraflı; iki kez çizilince yüzeyler titreşip benekleniyordu)
        }
        ic.push(ic[0].slice());
        cokgenDoldur(top, ic, [], ust + cy, R_KIREMIT + ko);
        cokgenDoldur(top, dis, icler, ust - 0.06, R_CATI + ko);
      } else {
        if (binaAyar.kose > 0.2) dis = koseYuvarla(dis, binaAyar.kose);
        cokgenDoldur(top, dis, icler, ust, R_CATI + ko);
      }
      for (const halka of [dis, ...icler]) duvar(top, halka, alt, ust, taban, pencere, rnd, taban + h0, katYuk, ko);
      for (let i = n0; i < top.n; i++) { tabanlar.push(alt); turler.push(tur); }   // yaklaştıkça yükselme: her tepe kendi binasının tabanını bilir
    }
  }
  let seraMesh = null;
  if (!seraTop.bosMu()) {
    const sg = seraTop.geometri((r, gc) => renk('sera', gc), gece); sg.computeVertexNormals();
    seraMesh = new THREE.Mesh(sg, seraMalzeme()); seraMesh.receiveShadow = true;
    seraMesh.userData.tema = (gc) => renkYaz(seraMesh.geometry, (r, g2) => renk('sera', g2), gc);
  }
  if (top.bosMu()) return seraMesh ? { mesh: seraMesh, pencereler: null, sera: null } : null;
  const g = top.geometri(BINA_ROL, gece);
  g.computeVertexNormals();
  { const t = new Float32Array(top.n); for (let i = 0; i < top.n; i++) t[i] = i < tabanlar.length ? tabanlar[i] : -1e5; g.setAttribute('aTaban', new THREE.BufferAttribute(t, 1));
    const tu = new Float32Array(top.n); for (let i = 0; i < turler.length && i < top.n; i++) tu[i] = turler[i]; g.setAttribute('aTur', new THREE.BufferAttribute(tu, 1)); }
  const mesh = new THREE.Mesh(g, binaMalzeme());
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData.bina = true;
  mesh.userData.tema = (gc) => renkYaz(mesh.geometry, BINA_ROL, gc);
  let noktalar = null;
  if (pencere.length) {
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pencere, 3));
    noktalar = new THREE.Points(pg, pencereMalzeme());
    noktalar.visible = !!gece;
    noktalar.userData.tema = (gc) => { noktalar.visible = !!gc; };
  }
  return { mesh, pencereler: noktalar, sera: seraMesh };
}

// Köşe yuvarlama: her köşe, iki kenarda r kadar geri çekilip 3 parçalı yay ile birleştirilir (kapalı halka: ilk = son nokta)
function koseYuvarla(h, r) {
  const n = h.length - 1; if (n < 3 || n > 48) return h;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = h[(i + n - 1) % n], c = h[i], q = h[(i + 1) % n];
    const ax = p[0] - c[0], az = p[1] - c[1], bx = q[0] - c[0], bz = q[1] - c[1];
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    const d = Math.min(r, la * 0.45, lb * 0.45);
    if (la < 0.3 || lb < 0.3 || d < 0.25 || (ax * bx + az * bz) / (la * lb) < -0.94) { out.push(c); continue; }
    const p0 = [c[0] + ax / la * d, c[1] + az / la * d], p2 = [c[0] + bx / lb * d, c[1] + bz / lb * d];
    for (let j = 0; j <= 3; j++) { const t = j / 3, u = 1 - t; out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p2[1]]); }
  }
  out.push(out[0].slice());
  return out;
}

// Cephe: u = halka boyunca biriken uzunluk (m), v = (y − kat tabanı) / kat yüksekliği → kat no (gölgelendirici bant + pencere)
function duvar(top, halka, alt, ust, taban, pencere, rnd, katTaban = taban, katYuk = 3, ko = 0) {
  const n = halka.length - 1;
  let u = 0;
  const kv = (y) => (y - katTaban) / katYuk;
  for (let i = 0; i < n; i++) {
    const a = halka[i], b = halka[i + 1];
    const uz = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const i0 = top.tepeUV(a[0], alt, a[1], R_CEPHE_ALT + ko, u, kv(alt), 0, 0);
    const i1 = top.tepeUV(b[0], alt, b[1], R_CEPHE_ALT + ko, u + uz, kv(alt), 0, 0);
    const i2 = top.tepeUV(b[0], ust, b[1], R_CEPHE + ko, u + uz, kv(ust), 0, 0);
    const i3 = top.tepeUV(a[0], ust, a[1], R_CEPHE + ko, u, kv(ust), 0, 0);
    top.dortgen(i0, i1, i2, i3);
    u += uz;
    if (pencere.length > 18000) continue;
    if (uz < 3 || ust - taban < 3) continue;
    const nx = (b[1] - a[1]) / uz, nz = -(b[0] - a[0]) / uz;
    const adet = Math.floor(uz / 3);
    for (let k = 0; k < adet; k++) {
      const t = (k + 0.5) / adet;
      const x = a[0] + (b[0] - a[0]) * t + nx * 0.15, z = a[1] + (b[1] - a[1]) * t + nz * 0.15;
      for (let y = katTaban + katYuk * 0.55; y < ust - 0.8; y += katYuk) { if (rnd() < 0.4) continue; pencere.push(x, y, z); }
    }
  }
}

let _binaM, _pencereM;
export const binaGece = { value: 0 };
// Kamera ile araç arasındaki bina parçaları yarı saydam (0,25): araç her zaman görünür
export const binaSaydam = { kam: new THREE.Vector3(), arac: new THREE.Vector3(), yari: { value: 7 } };
function binaMalzeme() {
  if (!_binaM) {
    _binaM = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true });
    _binaM.onBeforeCompile = (sh) => {
      sh.uniforms.uKam = { value: binaSaydam.kam }; sh.uniforms.uArac = { value: binaSaydam.arac }; sh.uniforms.uYari = binaSaydam.yari;
      sh.uniforms.uBinaGece = binaGece; sh.uniforms.uKatDesen = binaAyar.desen;
      sh.vertexShader = 'attribute float aTaban;\nuniform vec3 uAracV;\nuniform float uCarpan;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nif (aTaban > -9e4) { float uzk = distance((modelMatrix * vec4(position, 1.0)).xz, uAracV.xz); float yuk = mix(1.0, 0.18, smoothstep(500.0, 1500.0, uzk)) * uCarpan; transformed.y = aTaban + (position.y - aTaban) * yuk; }');
      sh.uniforms.uCarpan = binaAyar.carpan; sh.uniforms.uOpak = binaAyar.opak;
      sh.uniforms.uAracV = { value: binaSaydam.arac };
      sh.vertexShader = 'attribute float aTur;\nvarying float vTur;\nvarying vec3 vDunya;\nvarying vec2 vKat;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDunya = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvKat = uv;\nvTur = aTur;');
      // kat deseni: her kat arasında açık döşeme bandı, katta ~3 m aralıklı pencere (gündüz koyu cam, gece seyrek aydınlık),
      // zemin katta geniş vitrin; uzakta (>450 m) desen söner (titreşim olmaz). Çatı (uv −1) desensiz.
      sh.fragmentShader = 'uniform float uBinaGece;\nuniform float uKatDesen;\nvarying vec2 vKat;\nvarying float vTur;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if (vKat.x >= 0.0) diffuseColor.rgb *= mix(0.80, 1.0, clamp(vKat.y / 3.0, 0.0, 1.0));   // tabana doğru koyulaşma (derinlik)
      if (uKatDesen > 0.5 && vKat.x >= 0.0 && vKat.y > 0.0) {
        float uzak = clamp((length(vDunya - cameraPosition) - 250.0) / 200.0, 0.0, 1.0);
        // araç dairesi (8 Ara, Serkan "tırtıklı şeyler"): saydamlaşan duvarda pencere/vitrin deseni çizgi çizgi kalıyordu → dairede desen söner
        { vec3 a0 = uArac + vec3(0.0, 1.0, 0.0), d0 = uKam - a0; float t0 = clamp(dot(vDunya - a0, d0) / max(1.0, dot(d0, d0)), 0.0, 1.0); float m0 = distance(vDunya, a0 + d0 * t0); if (t0 > 0.02 && t0 < 0.98) uzak = max(uzak, 1.0 - smoothstep(uYari, 1.5 * uYari, m0)); }
        float k = fract(vKat.y), kat = floor(vKat.y);
        float sutunNo = floor(vKat.x / 3.0), sutun = fract(vKat.x / 3.0);
        float rast = fract(sin(dot(vec2(sutunNo, kat), vec2(12.9898, 78.233))) * 43758.5453);
        float sRast = fract(sin(sutunNo * 91.7) * 4375.85);
        float isik = step(0.55, rast);
        vec3 taban3 = diffuseColor.rgb, r = taban3;
        vec3 cam = mix(taban3 * vec3(0.50, 0.58, 0.82), vec3(0.93, 0.95, 1.0), uBinaGece * isik * 0.85);
        float bant = 1.0 - smoothstep(0.035, 0.07, k);
        if (vTur > 2.5) {
          // ticari: cam giydirme cephe — bölmeler arası ince kayıt, kat döşemesi ince bant, camda bölmeden bölmeye ton farkı
          float pen = step(0.04, sutun) * step(sutun, 0.96) * step(0.10, k) * step(k, 0.93);
          vec3 cam2 = mix(taban3 * vec3(0.42, 0.55, 0.86), taban3 * vec3(0.62, 0.74, 1.02), rast);
          cam2 = mix(cam2, vec3(0.93, 0.95, 1.0), uBinaGece * isik * 0.7);
          r = mix(taban3 * 1.12, cam2, pen);
        } else if (vTur > 1.5) {
          // sanayi/depo: oluklu sac (ince dikey şeritler), üstte şerit pencere, zeminde 4 bölmede bir büyük kapı; kat bandı yok
          r = taban3 * (0.96 + 0.05 * sin(vKat.x * 9.0));
          float serit = step(0.03, sutun) * step(sutun, 0.97) * step(0.62, k) * step(k, 0.84);
          r = mix(r, cam, serit * step(0.5, kat) + serit * step(kat, 0.5) * 0.0);
          float kapi = step(kat, 0.5) * step(mod(sutunNo, 4.0), 0.5) * step(0.08, sutun) * step(sutun, 0.92) * step(k, 0.86);
          r = mix(r, taban3 * 0.62, kapi);
          bant = 0.0;
        } else {
          float pen = step(0.18, sutun) * step(sutun, 0.82) * step(0.30, k) * step(k, 0.86);
          if (kat < 1.0) pen = step(0.06, sutun) * step(sutun, 0.94) * step(0.12, k) * step(k, 0.80);   // zemin kat: vitrin
          r = mix(taban3, cam, pen);
          if (vTur < 0.5 && kat >= 1.0 && sRast > 0.45) {
            // apartman balkonu: bölmenin alt %40'ı öne çıkık korkuluk (açık bant + altında gölge), üstünde boydan balkon kapısı
            float bolme = step(0.06, sutun) * step(sutun, 0.94);
            float kapi2 = step(0.28, sutun) * step(sutun, 0.72) * step(0.40, k) * step(k, 0.88);
            r = mix(r, cam, kapi2);
            float korkuluk = bolme * step(0.07, k) * step(k, 0.40);
            r = mix(r, taban3 * 1.22 + 0.03, korkuluk);
            r = mix(r, taban3 * 0.55, bolme * step(0.40, k) * step(k, 0.445));           // korkuluk üstü gölge çizgisi
            r = mix(r, taban3 * 0.70, bolme * step(0.07, k) * step(k, 0.11));            // balkon döşemesi altı
          }
        }
        r = mix(r, taban3 * 1.18 + 0.04, bant);
        diffuseColor.rgb = mix(r, diffuseColor.rgb, uzak);
      }`);
      sh.fragmentShader = 'uniform vec3 uKam; uniform vec3 uArac; uniform float uYari; uniform float uOpak; varying vec3 vDunya;\n' + sh.fragmentShader.replace('#include <dithering_fragment>',
        '#include <dithering_fragment>\n{ vec3 a = uArac + vec3(0.0, 1.0, 0.0), d = uKam - a; float l2 = max(1.0, dot(d, d)); float t = clamp(dot(vDunya - a, d) / l2, 0.0, 1.0); float m = distance(vDunya, a + d * t); if (t > 0.02 && t < 0.98 && m < uYari) { gl_FragColor.a = smoothstep(0.62 * uYari, uYari, m); if (gl_FragColor.a < 0.04) discard; } gl_FragColor.a *= uOpak; }');
    };
  }
  return _binaM;
}
function pencereMalzeme() {
  if (!_pencereM) _pencereM = new THREE.PointsMaterial({ color: renk('pencere', true), size: 0.7, sizeAttenuation: true, transparent: true, opacity: 0.9, depthWrite: false });
  return _pencereM;
}

// ---------- Zemin örtüsü ----------
export const ZEMIN_ROLLER = ROL_ADLARI;
const ZEMIN_ROL = (rol, gece) => renk(ZEMIN_ROLLER[rol] ?? 'zemin', gece);
const rolNo = (ad) => ZEMIN_ROLLER.indexOf(ad);

const LANDCOVER = { wood: 'orman', forest: 'orman', grass: 'cim', grassland: 'cim', meadow: 'cim', park: 'park', farmland: 'tarla', orchard: 'tarla', vineyard: 'tarla', sand: 'kum', beach: 'kum', wetland: 'sulak', rock: 'kaya', bare_rock: 'kaya', scree: 'kaya', ice: 'buzul', glacier: 'buzul' };
const LANDUSE = { residential: 'konut', suburb: 'konut', neighbourhood: 'konut', quarter: 'konut', commercial: 'ticari', retail: 'ticari', industrial: 'sanayi', garages: 'sanayi', railway: 'sanayi', quarry: 'kaya', cemetery: 'mezarlik', grave_yard: 'mezarlik', school: 'kurum', university: 'kurum', college: 'kurum', kindergarten: 'kurum', hospital: 'hastane', stadium: 'cim', pitch: 'cim', playground: 'cim', track: 'cim', theme_park: 'park', zoo: 'park', military: 'sanayi', bus_station: 'ticari', dam: 'kaya' };
const Y = { landuse: 0.03, landcover: 0.05, park: 0.06, aeroway: 0.07, water: 0.08 };
const KUCUK = 320; // m: bundan küçük çokgenler araziye yatık çizilir (keskin kenar); büyükler yalnız boyanır

/**
 * @returns {mesh, boya:[{dis,icler,rol,su}]}
 */
export function zeminInsa(katmanlar, donustur, extent, yuk, gece, duzTopla = false) {
  const top = new Toplayici(), suTop = new Toplayici();
  const boya = [], duz = [];
  const ekle = (ozellikler, y, rolAd, siniftan, suMu = false, hepCiz = false) => {
    if (!ozellikler) return;
    for (const oz of ozellikler) {
      if (oz.tur !== 3) continue;
      const ad = rolAd ?? siniftan(oz.ozellikler);
      if (!ad) continue;
      const rol = rolNo(ad);
      if (rol < 0) continue;
      for (const c of halkaKutupla(oz.geometri)) {
        const disK = halkaKirp(c.dis, extent); if (disK.length < 4) continue;
        const dis = temizle(disK.map(q => donustur(q[0], q[1])));
        if (dis.length < 4) continue;
        const icler = c.icler.map(ic => temizle(halkaKirp(ic, extent).map(q => donustur(q[0], q[1])))).filter(ic => ic.length >= 4);
        boya.push({ dis, icler, rol, su: suMu });
        const k = sinirKutu(dis);
        if (!hepCiz && Math.max(k.x1 - k.x0, k.z1 - k.z0) > KUCUK) continue;
        /* 6 Ara: zemin çizimi açıkken küçük alan 3B levha olarak kurulmaz; yolların altına, aynı zemin resmine çizilir (havada kalıp yolu örtemez) */
        if (duzTopla && !suMu) { duz.push({ dis, icler, ad, sira: y }); continue; }
        // yatık çizim: kenarlar bölünür, her tepe arazi yüksekliğinde
        const disB = kenarBol(dis, 20), iclerB = icler.map(ic => kenarBol(ic, 20));
        let suY = Infinity;
        if (suMu) for (const q of disB) { const h = yuk(q[0], q[1]); if (h < suY) suY = h; }
        cokgenDoldurY(suMu ? suTop : top, disB, iclerB, (x, z) => (suMu ? Math.max(0, suY) : yuk(x, z)) + y, rol);
      }
    }
  };
  ekle(katmanlar.get('landuse')?.ozellikler, Y.landuse, null, p => LANDUSE[p.class]);
  ekle(katmanlar.get('landcover')?.ozellikler, Y.landcover, null, p => LANDCOVER[p.subclass] ?? LANDCOVER[p.class]);
  ekle(katmanlar.get('park')?.ozellikler, Y.park, 'park');
  ekle(katmanlar.get('aeroway')?.ozellikler, Y.aeroway, 'havaalani');
  ekle(katmanlar.get('water')?.ozellikler, Y.water, 'su', null, true, true);
  // pistler (çizgi)
  const aero = katmanlar.get('aeroway')?.ozellikler;
  if (aero) for (const oz of aero) {
    if (oz.tur !== 2) continue;
    const gen = oz.ozellikler.class === 'runway' ? 45 : 18;
    for (const cizgi of oz.geometri) { const pts = kenarBol(temizle(cizgi.map(c => donustur(c[0], c[1]))), 25); if (pts.length >= 2) seritY(top, pts, pts.map(q => yuk(q[0], q[1]) + 0.09), gen / 2, rolNo('pist')); }
  }
  // akarsular
  const akarsu = katmanlar.get('waterway')?.ozellikler;
  if (akarsu) for (const oz of akarsu) {
    if (oz.tur !== 2 || oz.ozellikler.brunnel === 'tunnel') continue;
    const gen = oz.ozellikler.class === 'river' ? 14 : oz.ozellikler.class === 'canal' ? 7 : 3; // nehir/kanal/dere 3–25 m
    for (const cizgi of oz.geometri) { const pts = kenarBol(temizle(cizgi.map(c => donustur(c[0], c[1]))), 20); if (pts.length >= 2) seritY(suTop, pts, pts.map(q => yuk(q[0], q[1]) + 0.085), gen / 2, rolNo('su')); }
  }
  let mesh = null, su = null;
  if (!top.bosMu()) {
    mesh = new THREE.Mesh(top.geometri(ZEMIN_ROL, gece), zeminMalzeme());
    mesh.receiveShadow = true;
    mesh.userData.tema = (gc) => renkYaz(mesh.geometry, ZEMIN_ROL, gc);
  }
  if (!suTop.bosMu()) {
    const g = suTop.geometri(ZEMIN_ROL, gece); g.computeVertexNormals();
    su = new THREE.Mesh(g, suMalzeme());
    su.userData.tema = (gc) => renkYaz(su.geometry, ZEMIN_ROL, gc);
    su.userData.su = true;
  }
  return { mesh, su, boya, duz };
}

// Yükseklik fonksiyonlu çokgen dolgusu
function cokgenDoldurY(top, dis, icler, yf, rol) {
  const kontur = dis.map(p => new THREE.Vector2(p[0], p[1]));
  if (kontur.length > 1 && kontur[0].equals(kontur[kontur.length - 1])) kontur.pop();
  if (kontur.length < 3) return;
  const delikler = icler.map(h => { const v = h.map(p => new THREE.Vector2(p[0], p[1])); if (v.length > 1 && v[0].equals(v[v.length - 1])) v.pop(); return v; }).filter(h => h.length >= 3);
  let ucgenler;
  try { ucgenler = THREE.ShapeUtils.triangulateShape(kontur, delikler); } catch { return; }
  const ilk = top.n;
  const N = kontur.concat(...delikler).map(v => [v.x, v.y]);
  for (const q of N) top.tepe(q[0], yf(q[0], q[1]), q[1], rol);
  /* 6 Ara: yalnız çevre tepeleriyle kurulan çokgen, içi çukur/yol düzlemesi olan arazide havada kalıp zemine çizili yolun
     üstünü örtüyordu (Çünür döner kavşağı). Uzun kenarlı üçgen ortadan bölünür; her yeni tepe arazi yüksekliğinde. */
  const orta = new Map();
  const ortaTepe = (i, j) => { const k = i < j ? i + '_' + j : j + '_' + i; let m = orta.get(k); if (m === undefined) { const x = (N[i][0] + N[j][0]) / 2, z = (N[i][1] + N[j][1]) / 2; m = N.length; N.push([x, z]); top.tepe(x, yf(x, z), z, rol); orta.set(k, m); } return m; };
  const kuyruk = ucgenler.map(u => [u[0], u[2], u[1], 0]);
  while (kuyruk.length) {
    const [a, b, c, d] = kuyruk.pop();
    const k2 = (i, j) => (N[i][0] - N[j][0]) ** 2 + (N[i][1] - N[j][1]) ** 2;
    const ab = k2(a, b), bc = k2(b, c), ca = k2(c, a), en = Math.max(ab, bc, ca);
    if (en <= 900 || d >= 7) { top.ucgen(ilk + a, ilk + b, ilk + c); continue; }
    if (en === ab) { const m = ortaTepe(a, b); kuyruk.push([a, m, c, d + 1], [m, b, c, d + 1]); }
    else if (en === bc) { const m = ortaTepe(b, c); kuyruk.push([a, b, m, d + 1], [a, m, c, d + 1]); }
    else { const m = ortaTepe(c, a); kuyruk.push([a, b, m, d + 1], [m, b, c, d + 1]); }
  }
}
function seritY(top, pts, ys, yariGen, rol) {
  let oL = -1, oR = -1;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    const nx = dz / l * yariGen, nz = -dx / l * yariGen;
    const L = top.tepe(pts[i][0] + nx, ys[i], pts[i][1] + nz, rol), R = top.tepe(pts[i][0] - nx, ys[i], pts[i][1] - nz, rol);
    if (i > 0) { top.ucgen(oL, R, oR); top.ucgen(oL, L, R); }
    oL = L; oR = R;
  }
}

let _zeminM, _suM;
// Su yüzeyi: parlak (güneş/gök yansıması), hafif saydam; dalga etkisi motorun su.adim'i ile emissive salınımı
export function suMalzeme() {
  if (!_suM) _suM = suDokusuEkle(new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, shininess: 70, specular: 0x2E4A6A, transparent: true, opacity: 0.94, emissive: 0x0E2A5C, emissiveIntensity: 0.0 }));
  return _suM;
}
function zeminMalzeme() {
  if (!_zeminM) _zeminM = zeminDokusuEkle(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -0.5, polygonOffsetUnits: -0.5 }));
  return _zeminM;
}

// ---------- Ağaçlar (InstancedMesh) ----------
let _agacGeo, _agacM, _agacParca;
/** Palet değişince ağaç ağının tepe renkleri yeniden yazılır (tek ortak geometri). */
export function agacPalet() {
  if (!_agacGeo || !_agacParca) return;
  const tac = rgb(renk('agacTac', false)), acik = tac.map(v => Math.min(1, v * 1.18)), govde = rgb(renk('agacGovde', false));
  const c = _agacGeo.getAttribute('color'); let o = 0;
  [govde, acik, tac, tac].forEach((rk, gi) => { for (let i = 0; i < _agacParca[gi]; i++, o++) c.setXYZ(o, rk[0], rk[1], rk[2]); });
  c.needsUpdate = true;
}
let _seraM;
function seraMalzeme() { if (!_seraM) _seraM = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.78, side: THREE.DoubleSide }); return _seraM; }
export function agacGeometri() {
  if (_agacGeo) return _agacGeo;
  // yuvarlak taçlı ağaç (Serkan 1 Ara referans görsel): kısa gövde + üç küreden taç kümesi (düşük çokgen, yumuşak gölge)
  // 8 Ara (Serkan, referans görsel: "ağaçlar referanstaki gibi"): köşeli üç parça yerine tek, pürüzsüz, hafif dikine oval taç;
  // gövde kısa. Parça sayısı aynı kalsın diye (agacPalet sırası) iki iç taç küçük ve taç içinde gizli.
  const govde = new THREE.CylinderGeometry(0.15, 0.22, 1.6, 6); govde.translate(0, 0.8, 0);
  const t1 = new THREE.SphereGeometry(2.0, 12, 8); t1.scale(1, 1.15, 1); t1.translate(0, 3.4, 0);
  const t2 = new THREE.SphereGeometry(0.2, 4, 3); t2.translate(0, 3.4, 0);
  const t3 = new THREE.SphereGeometry(0.2, 4, 3); t3.translate(0, 3.4, 0);
  const tac = rgb(renk('agacTac', false)), acik = tac.map(v => Math.min(1, v * 1.18));
  _agacGeo = birlestir([govde, t1, t2, t3], [rgb(renk('agacGovde', false)), acik, tac, tac]);
  _agacParca = [govde, t1, t2, t3].map((g) => g.getAttribute('position').count);
  return _agacGeo;
}
export function agacMalzeme() { if (!_agacM) _agacM = kameraYakiniGizle(new THREE.MeshLambertMaterial({ vertexColors: true })); return _agacM; }
function birlestir(geos, renkler) {
  const poz = [], nor = [], col = [], ind = []; let taban = 0;
  geos.forEach((g, gi) => {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = renkler[gi];
    for (let i = 0; i < p.count; i++) { poz.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(c[0], c[1], c[2]); }
    const idx = g.getIndex();
    if (idx) { for (let i = 0; i < idx.count; i++) ind.push(idx.getX(i) + taban); } else { for (let i = 0; i < p.count; i++) ind.push(i + taban); }   // indekssiz geometri (Icosahedron)
    taban += p.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(poz, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(ind);
  return out;
}

const AGAC_TAVAN = 2000;   // 2 Ara akşam: ağaç ~70 üçgene indi (düşük çokgen taç), tavan 700 → 2000 (Serkan "ağaçlar haritadaki gibi")   // 2 Ara: orman seyrek görünüyordu (350); örnekli ağ olduğundan 700 ucuz
export function agacInsa(katmanlar, donustur, extent, yuk, gece, rnd) {
  const konumlar = [];
  // Her alan türü kendi yoğunluğuyla toplanır, tavan aşılırsa hepsinden ORANTILI seyreltilir (eskiden ilk sıradaki orman
  // tavanı dolduruyor, meyve bahçesi/park ağaçsız kalıyordu).
  const adaylar = [];
  const ekle = (ozellikler, yogunluk, kabul) => {
    if (!ozellikler) return;
    for (const oz of ozellikler) {
      if (oz.tur !== 3 || !kabul(oz.ozellikler)) continue;
      for (const c of halkaKutupla(oz.geometri)) {
        const dis = temizle(halkaKirp(c.dis, extent).map(q => donustur(q[0], q[1])));
        if (dis.length < 4) continue;
        const icler = c.icler.map(ic => temizle(ic.map(q => donustur(q[0], q[1]))));
        const adet = Math.min(900, Math.floor(alan(dis) * yogunluk));
        if (adet < 1) continue;
        for (const p of cokgenNoktalar(dis, icler, adet, rnd)) adaylar.push(p);
      }
    }
  };
  // orman sık; meyve bahçesi sık sıra; şehir parkı/bahçe seyrek; çalılık seyrek (haritada yeşil görünen her alan ağaçlı)
  const lc = katmanlar.get('landcover')?.ozellikler;
  ekle(lc, 1 / 160, p => p.class === 'wood' || p.subclass === 'forest' || p.subclass === 'wood');
  ekle(lc, 1 / 120, p => p.subclass === 'orchard');
  ekle(lc, 1 / 600, p => p.subclass === 'park' || p.subclass === 'garden');
  ekle(lc, 1 / 900, p => p.subclass === 'scrub');
  ekle(katmanlar.get('park')?.ozellikler, 1 / 2000, () => true);
  if (adaylar.length > AGAC_TAVAN) { const oran = AGAC_TAVAN / adaylar.length; for (const p of adaylar) if (rnd() < oran) konumlar.push(p); }
  else konumlar.push(...adaylar);
  const poi = katmanlar.get('poi')?.ozellikler;
  if (poi) for (const oz of poi) if (oz.tur === 1 && (oz.ozellikler.subclass === 'tree' || oz.ozellikler.class === 'tree')) for (const q of oz.geometri) konumlar.push(donustur(q[0], q[1]));
  if (!konumlar.length) return null;
  const mesh = new THREE.InstancedMesh(agacGeometri(), agacMalzeme(), Math.min(konumlar.length, AGAC_TAVAN + 50));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), eksen = new THREE.Vector3(0, 1, 0), ton = new THREE.Color();
  for (let i = 0; i < mesh.count; i++) {
    const [x, z] = konumlar[i];
    const olcek = 0.7 + rnd() * 0.7;
    q.setFromAxisAngle(eksen, rnd() * Math.PI * 2);
    s.set(olcek, olcek * (0.85 + rnd() * 0.4), olcek);
    v.set(x, yuk(x, z), z);
    m.compose(v, q, s);
    mesh.setMatrixAt(i, m);
    const t = 0.86 + rnd() * 0.28; ton.setRGB(t, t * (0.96 + rnd() * 0.08), t);   // ağaçtan ağaca hafif ton farkı
    mesh.setColorAt(i, ton);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.userData.agac = true;
  return mesh;
}
export function agacTema(gece) { agacMalzeme().color.setScalar(gece ? 0.5 : 1); binaGece.value = gece ? 1 : 0; }
