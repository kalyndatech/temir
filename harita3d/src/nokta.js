// Yol noktaları (Kalynda R2 z12 karo JSON'u, Overpass/canlı sorgu YOK): trafik ışığı 3D direk (kırmızı/sarı/yeşil lamba),
// yaya geçidi zebra (en yakın yola dik), durak tabelası, dur levhası, hız sınırı levhası. 5×5 karo, önbellek, 404 sessiz.
// Biçim: {"n":[[lat,lng,tur,ek],...], "y":[[lat,lng,maxspeed],...]}  tur ∈ 'isik'|'yaya'|'durak'|'dur'
import * as THREE from 'three';
import { Toplayici, renkYaz } from './geom.js';
import { renk } from './renk.js';
import { enYakinYol as yolBul } from './yol.js';
import * as NS from './nesne.js';

const Z = 12;
const TABELA = false;   // trafik/ad levhaları (2 Ara gece kapatıldı)
const ROLLER = ['direk', 'zebra', 'kirmizi', 'sari', 'yesil', 'kutu', 'durak', 'dur', 'beyaz'];
const ROL_RENK = (rol, gece) => {
  switch (ROLLER[rol]) {
    case 'zebra': case 'beyaz': return renk('zebra', gece);
    case 'kirmizi': return 0xE63946; case 'sari': return 0xF4C542; case 'yesil': return 0x2EC46E;
    case 'kutu': return gece ? 0x1A2250 : 0x3A4470;
    case 'durak': return 0x2E5A80; case 'dur': return 0xE63946;
    default: return renk('direk', gece);
  }
};

const YOL_DONATISI = new Set(['pilon', 'lamba', 'direk', 'durak', 'akaryakit', 'tesis', 'isik', 'yaya', 'dur', 'yolver', 'levha', 'ad', 'yon']);
export class Noktalar {
  constructor(sahne, yerel, gece) {
    this.sahne = sahne; this.yerel = yerel; this.gece = !!gece;
    this.grup = new THREE.Group(); sahne.add(this.grup);
    this.url = null;
    this.karolar = new Map();   // "x/y" → {veri|null, mesh, sprites}
    this.bekleyen = new Set();
    this.devreDisi = 0;
    this.yuk = () => 0; this.enYakinYol = () => null; this.yolDizini = null;
    this.nesneM = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.malzeme = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.sonMerkez = null;
  }

  ayarla(url) {
    if (url === this.url) return;
    this.url = url || null;
    for (const a of [...this.karolar.keys()]) this._bosalt(a);
    this.sonKaro = null;
    if (this.sonMerkez) this.guncelle(this.sonMerkez.lat, this.sonMerkez.lng);
  }

  tema(gece) {
    this.gece = !!gece;
    for (const k of this.karolar.values()) { if (k.mesh) renkYaz(k.mesh.geometry, ROL_RENK, this.gece); for (const m of k.nesneler || []) if (m.userData.rolRenk) renkYaz(m.geometry, NS.N_RENK, this.gece); for (const q of k.kovalar?.values() || []) for (const m of q.meshler || []) { if (m.userData.rolRenk) renkYaz(m.geometry, NS.N_RENK, this.gece); else if (m.userData.eskiRol) renkYaz(m.geometry, ROL_RENK, this.gece); } }
    NS.nesneTema(this.gece);
  }

  guncelle(lat, lng) {
    this.sonMerkez = { lat, lng };
    { const [ax, az] = this.yerel.konum(lat, lng); this.aracX = ax; this.aracZ = az; }
    if (!this.url || Date.now() < this.devreDisi) return;
    const n = 2 ** Z, r = lat * Math.PI / 180;
    const cx = Math.floor((lng + 180) / 360 * n), cy = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
    const a0 = cx + '/' + cy;
    if (this.sonKaro === a0) return;
    this.sonKaro = a0;
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) { const a = (cx + dx) + '/' + (cy + dy); if (!this.karolar.has(a) && !this.bekleyen.has(a)) this._yukle(a, cx + dx, cy + dy); }
    for (const [a, k] of this.karolar) if (Math.abs(k.x - cx) > 3 || Math.abs(k.y - cy) > 3) this._bosalt(a);
  }

  async _yukle(a, x, y) {
    this.bekleyen.add(a);
    try {
      const r = await fetch(this.url.replace('{z}', Z).replace('{x}', x).replace('{y}', y));
      if (!r.ok) { this.karolar.set(a, { x, y, veri: null }); return; }
      const d = await r.json();
      const k = { x, y, veri: { n: Array.isArray(d?.n) ? d.n : [], y: Array.isArray(d?.y) ? d.y : [] } };
      this.karolar.set(a, k);
      this._insa(k);
    } catch (e) { this.karolar.set(a, { x, y, veri: null }); if (e instanceof TypeError) this.devreDisi = Date.now() + 300000; }
    finally { this.bekleyen.delete(a); }
  }

  // Uygulamaya gömülü veri (Flutter KD.noktaVeri): z12 karo doğrudan verilir, ağ isteği yok
  karoVer(x, y, veri) {
    const a = x + '/' + y;
    const eski = this.karolar.get(a); if (eski) { this._sil(eski); this._nesneSil(eski); }
    const k = { x, y, veri: { n: Array.isArray(veri?.n) ? veri.n : [], y: Array.isArray(veri?.y) ? veri.y : [], h: Array.isArray(veri?.h) ? veri.h : [] } };
    this.karolar.set(a, k);
    this._insa(k);
  }

  // Trafik ışığı döngüsü (tüm ışıklar eşzamanlı): yeşil 9 sn → sarı 2 sn → kırmızı 9 sn. Yanan lamba parlak (bloom), diğerleri sönük.
  adim(dt) {
    this._kovaT = (this._kovaT || 0) + dt;
    if (this._kovaT > 0.1) { this._kovaT = 0; this._kovaAdim(); }
    this._t = ((this._t || 0) + dt) % 20;
    const faz = this._t < 9 ? 'yesil' : this._t < 11 ? 'sari' : 'kirmizi';
    if (faz === this._faz) return;
    this._faz = faz;
    const m = lambaMalzemeleri();
    m.yesil.color.setHex(faz === 'yesil' ? 0x3CFF8A : 0x0E3A22);
    m.sari.color.setHex(faz === 'sari' ? 0xFFD84A : 0x3A300E);
    m.kirmizi.color.setHex(faz === 'kirmizi' ? 0xFF4A55 : 0x3A0E12);
  }

  // Yollar sonradan gelirse zebra yönleri için yeniden kur
  yenidenKur() { this._yolGeldi = performance.now(); this._dizin = null; }   // yolsuz kurulan yakın kovalar _kovaAdim'de yenilenir (tam yeniden kurma kareyi saniyelerce donduruyordu)

  _insa(k) {
    const top = new Toplayici();
    const lamba = { kirmizi: new Toplayici(), sari: new Toplayici(), yesil: new Toplayici() };
    const sprites = [];
    if (!k.nesneHazir) this._nesneHazirla(k);
    // ışık/geçit/dur ve gerçek nesneler kovalarda (_kovaInsa): yalnız yakındakiler kurulur
    for (const [lat, lng, hiz] of k.veri.y) {
      if (!Number.isFinite(+hiz)) continue;
      const [x, z] = this.yerel.konum(lat, lng);
      sprites.push(hizLevha(+hiz, x, this.yuk(x, z) + 3.2, z));
    }
    if (!top.bosMu()) {
      const g = top.geometri(ROL_RENK, this.gece); g.computeVertexNormals();
      k.mesh = new THREE.Mesh(g, this.malzeme); k.mesh.castShadow = true;
      this.grup.add(k.mesh);
    }
    k.lambalar = [];
    const lm = lambaMalzemeleri();
    for (const ad of ['kirmizi', 'sari', 'yesil']) if (!lamba[ad].bosMu()) {
      const m = new THREE.Mesh(lamba[ad].geometri(() => 0xFFFFFF, false), lm[ad]); m.renderOrder = 4;
      k.lambalar.push(m); this.grup.add(m);
    }
    k.sprites = sprites; for (const s of sprites) this.grup.add(s);
  }
  _sil(k) {
    if (k.mesh) { this.grup.remove(k.mesh); k.mesh.geometry.dispose(); k.mesh = null; }

    for (const m of k.lambalar || []) { this.grup.remove(m); m.geometry.dispose(); } k.lambalar = [];
    for (const s of k.sprites || []) { this.grup.remove(s); s.material.map?.dispose(); s.material.dispose(); }
    k.sprites = [];
  }
  _bosalt(a) { const k = this.karolar.get(a); if (!k) return; this._sil(k); this._nesneSil(k); this.karolar.delete(a); }

  // ───────── gerçek dünya nesneleri (nesne.js) ─────────
  // 2 Ara 2026: ilk sürümde her yol karosu kurulunca 9 karonun TÜM nesneleri baştan kuruluyordu → kare 15-57 sn donuyordu.
  // Şimdi: karo verisi 400 m kovalara ayrılır; yalnız araca ≤1,3 km kovalar kurulur (karede en çok 1 kova), >1,7 km olan silinir.
  // Uzaktan görünenler (pilon, tel, kubbe, minare) karo başına bir kez kurulur. Yol dizini 2 sn önbelleklenir.
  _dizinAl() {
    const t = performance.now();
    if (!this._dizin || t - this._dizinT > 2000) { this._dizin = this.yolDizini ? this.yolDizini() : null; this._dizinT = t; }
    return this._dizin;
  }
  _mesSil(m) { this.grup.remove(m); if (!m.isInstancedMesh && !m.isSprite) m.geometry.dispose(); if (m.isInstancedMesh) m.dispose(); if (m.userData.levha) m.material.dispose(); }   // dokular nesne.js önbelleğinde paylaşılır
  _nesneSil(k) {
    for (const m of k.nesneler || []) this._mesSil(m);
    for (const q of k.kovalar?.values() || []) this._kovaSil(q);
    k.nesneler = []; k.kovalar = null; k.nesneHazir = false;
  }
  _kovaSil(q) { for (const m of q.meshler || []) this._mesSil(m); q.meshler = null; }
  _nesneHazirla(k) {
    k.nesneHazir = true; k.nesneler = []; k.kovalar = new Map();
    const kova = (x, z) => { const a = Math.floor(x / 400) + '/' + Math.floor(z / 400); let q = k.kovalar.get(a); if (!q) k.kovalar.set(a, q = { n: [], h: [], cx: (Math.floor(x / 400) + 0.5) * 400, cz: (Math.floor(z / 400) + 0.5) * 400, meshler: null }); return q; };
    const uzak = new Toplayici(), teller = [], hatYonu = new Map();
    const hk = (lat, lng) => Math.round(lat * 1e5) + ',' + Math.round(lng * 1e5);
    for (const [tur, ham, ek, kat] of k.veri.h || []) {
      const pts = []; for (let i = 0; i + 1 < ham.length; i += 2) pts.push(this.yerel.konum(ham[i], ham[i + 1]));
      if (pts.length < 2) continue;
      // KURAL (8 Ara, Serkan "hiçbir 3D şey bırakma, yol tabelası ve kırmızı ışık gibi"): yol çevresi donatısı çizilmez —
      // tabela, yön levhası, ışık, lamba, direk, elektrik hattı/pilonu, durak, akaryakıt standı, ad levhaları. Kalan: binalar,
      // ağaçlar, cami kubbe/minare (bina parçası), üst geçit tablası.
      if (tur === 'hat' || tur === 'hatKucuk') continue;
      if (tur === 'hat' || tur === 'hatKucuk') {
        const hY = tur === 'hat' ? 24 : 8.6, yan = tur === 'hat' ? 6 : 0.95;
        for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; hatYonu.set(hk(ham[i * 2], ham[i * 2 + 1]), Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2); }
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1 || l > 900) continue;
          const nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l, ya = this.yuk(a[0], a[1]) + hY, yb = this.yuk(b[0], b[1]) + hY;
          for (const o of [-yan, 0, yan]) NS.telEkle(teller, a[0] + nx * o, ya + (o === 0 && tur === 'hat' ? 3.5 : 0), a[1] + nz * o, b[0] + nx * o, yb + (o === 0 && tur === 'hat' ? 3.5 : 0), b[1] + nz * o);
        }
      } else kova(pts[0][0], pts[0][1]).h.push([tur, pts, ek, kat]);
    }
    for (const [lat, lng, tur, ek] of k.veri.n) {
      if (tur === 'kamera' || YOL_DONATISI.has(tur)) continue;
      const [x, z] = this.yerel.konum(lat, lng);
      if (tur === 'pilon') NS.pilon(uzak, x, this.yuk(x, z), z, hatYonu.get(hk(lat, lng)) ?? 0);
      else if (tur === 'minare') NS.minare(uzak, x, this.yuk(x, z), z);
      else if (tur === 'cami' || tur === 'camiKubbe') { const y = this.yuk(x, z); NS.kubbe(uzak, x, y + 7, z, 5.5); if (tur === 'cami') NS.minare(uzak, x + 8, y, z + 6); if (ek) kova(x, z).n.push([x, z, 'ad', ek, 31]); }
      else kova(x, z).n.push([x, z, tur, ek, tur === 'direk' ? (hatYonu.get(hk(lat, lng)) ?? 0) : 0]);
    }
    if (!uzak.bosMu()) { const g = uzak.geometri(NS.N_RENK, this.gece); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.nesneM); m.castShadow = true; m.userData.rolRenk = true; k.nesneler.push(m); this.grup.add(m); }
    if (teller.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(teller, 3)); const m = new THREE.LineSegments(g, NS.telMalzeme()); k.nesneler.push(m); this.grup.add(m); }
    { const sy = {}; for (const e of k.veri.n) sy[e[2]] = (sy[e[2]] || 0) + 1; for (const e of k.veri.h || []) sy[e[0]] = (sy[e[0]] || 0) + 1; if (Object.keys(sy).length) console.log('[perf] ' + JSON.stringify({ nesneKaro: k.x + '/' + k.y, kova: k.kovalar.size, ...sy })); }
  }
  _kovaInsa(q) {
    // yalnız bu kovaya değen yollar (kova ±70 m): arama kova başına birkaç yüz parçaya iner
    const tum = this._dizinAl(), dizin = [];
    if (tum) for (const y of tum) { for (const p of y.pts) if (Math.abs(p[0] - q.cx) < 270 && Math.abs(p[1] - q.cz) < 270) { dizin.push(y); break; } }
    const yolYakin = (x, z, r) => dizin.length ? yolBul(dizin, x, z, r) : null;
    const top = new Toplayici(), isik = new Toplayici(), agac = [], levha = [], eski = new Toplayici();
    const lamba = { kirmizi: new Toplayici(), sari: new Toplayici(), yesil: new Toplayici() };
    const D = NS.N_ROLLER.indexOf('direkGri');
    q.yolsuz = false;
    for (const [tur, pts, ek, kat] of q.h) {
      if (tur === 'ustgecit' && false) {   // 8 Ara (Serkan "hiçbir 3D şey bırakma"): yaya üst geçidi tablası da çizilmez
        // altından taşıt yolu geçiyorsa üst geçit (5,6 m); geçmiyorsa (dere/hendek üstü yaya köprüsü) zemine yakın tabla
        let yolUstu = false;
        for (let i = 1; i < pts.length && !yolUstu; i++) for (const t of [0.25, 0.5, 0.75]) { const yl = yolYakin(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, 5); if (yl && yl.sinif !== 'path' && yl.sinif !== 'pedestrian' && yl.sinif !== 'track') { yolUstu = true; break; } }
        const o = NS.ustGecit(top, pts, this.yuk, +kat || 1, yolUstu ? 5.6 : 0.9);

      } else if (tur === 'yon' && false) {
        const a = pts[0], b = pts[1], yon = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
        const yol = yolYakin(a[0], a[1], 20), yG = yol ? yol.yariGen : 4; if (!yol) q.yolsuz = true;
        const [hedef, kod, ayril, oto] = String(ek || '').split('|');
        const hedefler = hedef.split(';').map(v => v.trim()).filter(Boolean); if (!hedefler.length) continue;
        const x = a[0] + Math.cos(yon) * (yG + 3.2), z = a[1] + Math.sin(yon) * (yG + 3.2);
        if (levha.length < 40) levha.push(NS.yonTabelasi(top, hedefler, kod, x, this.yuk(x, z), z, yon, ayril === '1', oto === '1'));
      }
    }
    for (const [x, z, tur, ek, aci] of q.n) {
      if (YOL_DONATISI.has(tur)) continue;
      const y = this.yuk(x, z);
      if (tur === 'lamba') { const yl = yolYakin(x, z, 22); if (!yl) q.yolsuz = true; NS.sokakLambasi(top, isik, x, y, z, yl); }
      else if (tur === 'direk') NS.elektrikDiregi(top, x, y, z, aci);
      else if (tur === 'agac') agac.push([x, y, z]);
      else if (tur === 'durak') { const yl = yolYakin(x, z, 18); if (!yl) q.yolsuz = true; NS.durak(top, x, y, z, yl); }
      else if (tur === 'akaryakit') { const yl = yolYakin(x, z, 60); if (!yl) q.yolsuz = true; const o = NS.akaryakit(top, isik, x, y, z, yl); if (ek) levha.push(NS.adLevhasi(ek, o.x, y + 7.6, o.z)); }
      else if (tur === 'tesis') { if (ek) levha.push(NS.adLevhasi(ek, x, y + 6, z, '#1F5FBF')); }
      else if (tur === 'isik') { /* 8 Ara, Serkan "yoldaki ışıkları da kaldır": 3B trafik ışığı direği çizilmez (üst panelde ışık uyarısı kalır) */ }
      else if (tur === 'yaya') { /* 8 Ara, Serkan "tüm yaya geçitlerini kaldır": zebra çizilmez */ }
      else if (tur === 'dur') { if (TABELA) NS.kutu(top, x, y, z, 0.04, 2.3, 0.04, D); levha.push(NS.isaret('dur', null, x, y + 2.7, z)); }
      else if (tur === 'ad') levha.push(NS.adLevhasi(ek, x, y + aci, z));
      else if (tur === 'yolver') { if (TABELA) NS.kutu(top, x, y, z, 0.04, 2.3, 0.04, D); levha.push(NS.isaret('yolver', null, x, y + 2.7, z)); }
      else if (tur === 'levha' && ek) {
        const [ad, deger] = String(ek).split(':');
        if (ad === 'yer') levha.push(NS.adLevhasi(deger, x, y + 2.6, z, '#1F5FBF'));
        else { if (TABELA) NS.kutu(top, x, y, z, 0.04, 2.3, 0.04, D); levha.push(NS.isaret(ad, deger, x, y + 2.7, z)); }
      }
    }
    q.meshler = [];
    const ekle = (m) => { q.meshler.push(m); this.grup.add(m); };
    if (!top.bosMu()) { const g = top.geometri(NS.N_RENK, this.gece); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.nesneM); m.castShadow = true; m.userData.rolRenk = true; ekle(m); }
    if (!isik.bosMu()) ekle(new THREE.Mesh(isik.geometri(() => 0xFFFFFF, false), NS.armaturMalzeme()));
    if (!eski.bosMu()) { const g = eski.geometri(ROL_RENK, this.gece); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.malzeme); m.castShadow = true; m.userData.eskiRol = true; ekle(m); }
    { const lm = lambaMalzemeleri(); for (const ad of ['kirmizi', 'sari', 'yesil']) if (!lamba[ad].bosMu()) { const m = new THREE.Mesh(lamba[ad].geometri(() => 0xFFFFFF, false), lm[ad]); m.renderOrder = 4; ekle(m); } }
    const ag = NS.agaclar(agac); if (ag) ekle(ag);
    // Serkan 2 Ara 2026 gece: "tabelaları kaldır" — trafik levhaları, ad/tesis levhaları ve direkleri çizilmez (TABELA)
    if (TABELA) for (const l of levha) { l.userData.levha = true; ekle(l); }
    q.insaT = performance.now();
  }
  // her kare: en yakın kurulmamış kovayı kur (karede 1), uzaklaşanı sil; yolsuz kurulan kova yollar gelince (≥3 sn sonra) yenilenir
  _kovaAdim() {
    if (this.aracX == null) return;
    let enIyi = null, enD = 1300;
    const simdi = performance.now();
    for (const k of this.karolar.values()) {
      if (!k.kovalar) continue;
      for (const q of k.kovalar.values()) {
        const d = Math.hypot(q.cx - this.aracX, q.cz - this.aracZ);
        if (q.meshler) { if (d > 1700) this._kovaSil(q); else if (q.yolsuz && this._yolGeldi > q.insaT && simdi - q.insaT > 3000 && d < enD) { enD = d; enIyi = q; } }
        else if (d < enD) { enD = d; enIyi = q; }
      }
    }
    if (enIyi) { if (enIyi.meshler) this._kovaSil(enIyi); this._kovaInsa(enIyi); }
  }
}

const rol = (ad) => ROLLER.indexOf(ad);
function kutu(top, cx, y0, cz, ex, ey, ez, r, aci = 0) {
  const c = Math.cos(aci), s = Math.sin(aci);
  const d = (x, z) => [cx + x * c - z * s, cz + x * s + z * c];
  const ilk = top.n;
  for (const [sx, sz] of [[-ex, -ez], [ex, -ez], [ex, ez], [-ex, ez]]) { const [x, z] = d(sx, sz); top.tepe(x, y0, z, r); top.tepe(x, y0 + ey, z, r); }
  for (let i = 0; i < 4; i++) { const a = ilk + i * 2, b = ilk + ((i + 1) % 4) * 2; top.dortgen(a, b, b + 1, a + 1); }
  top.dortgen(ilk + 1, ilk + 3, ilk + 5, ilk + 7);
}
let _lambaM;
function lambaMalzemeleri() {
  if (!_lambaM) {
    const m = (c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false, vertexColors: false });
    _lambaM = { kirmizi: m(0x3A0E12), sari: m(0x3A300E), yesil: m(0x3CFF8A) };
  }
  return _lambaM;
}
// Trafik ışığı: yol kenarında 5,2 m direk + yola uzanan kol, ucunda sürücüye bakan 3 lambalı kutu (kırmızı üstte).
// Lambalar ayrı (parlayan) malzemede; döngü Noktalar.adim ile.
function trafikIsigi(top, lamba, x, y, z, yol) {
  let px = x, pz = z, aci = 0, kx = x, kz = z;
  if (yol) {
    const nx = -Math.cos(yol.yon), nz = -Math.sin(yol.yon);
    px = yol.px + nx * (yol.yariGen + 0.9); pz = yol.pz + nz * (yol.yariGen + 0.9);
    kx = yol.px + nx * (yol.yariGen * 0.45); kz = yol.pz + nz * (yol.yariGen * 0.45);   // kutu şeridin üstünde
    aci = -yol.yon;
    // kol: direkten kutuya yatay
    const n = 6; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; kutu(top, px + (kx - px) * t, y + 5.0, pz + (kz - pz) * t, 0.07 + Math.abs(kx - px) / n / 2, 0.12, 0.07 + Math.abs(kz - pz) / n / 2, rol('direk')); }
  }
  kutu(top, px, y, pz, 0.1, 5.2, 0.1, rol('direk'));
  kutu(top, kx, y + 3.9, kz, 0.24, 1.25, 0.2, rol('kutu'), aci);
  for (const [dy, r] of [[0.9, 'kirmizi'], [0.52, 'sari'], [0.14, 'yesil']]) kutu(lamba[r], kx, y + 3.9 + dy, kz, 0.15, 0.24, 0.24, 0, aci);
}
// Zebra: en yakın yola dik, yol genişliğinde 0,5 m şeritler
function zebra(top, x, y, z, yol) {
  const yon = yol ? yol.yon : 0, gen = yol ? yol.yariGen * 2 : 6;
  const px = yol ? yol.px : x, pz = yol ? yol.pz : z;
  const adet = Math.max(3, Math.floor(gen / 1.0));
  const ux = Math.sin(yon), uz = -Math.cos(yon);     // yol yönü
  const nx = -uz, nz = ux;                           // yola dik
  for (let i = 0; i < adet; i++) {
    const t = (i - (adet - 1) / 2) * 1.0;
    const cx = px + nx * t, cz = pz + nz * t;
    const ilk = top.n;
    for (const [a, b] of [[-0.25, -1.5], [0.25, -1.5], [0.25, 1.5], [-0.25, 1.5]]) top.tepe(cx + nx * a + ux * b, y + 0.14, cz + nz * a + uz * b, rol('zebra'));
    top.dortgen(ilk, ilk + 1, ilk + 2, ilk + 3);
  }
}
function tabela(top, x, y, z, tur) {
  kutu(top, x, y, z, 0.05, 2.6, 0.05, rol('direk'));
  kutu(top, x, y + 2.0, z, 0.35, 0.5, 0.03, rol(tur));
  if (tur === 'dur') kutu(top, x, y + 2.2, z, 0.22, 0.1, 0.035, rol('beyaz'));
}
// Hız sınırı: beyaz daire kırmızı çerçeve, sayı (sprite)
function hizLevha(hiz, x, y, z) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#E63946'; g.beginPath(); g.arc(32, 32, 31, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#19256F'; g.font = '700 26px -apple-system, Roboto, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(hiz), 32, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.position.set(x, y, z); s.scale.set(1.6, 1.6, 1); s.renderOrder = 5;
  return s;
}
