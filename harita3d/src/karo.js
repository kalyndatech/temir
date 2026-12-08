// Karo yöneticisi — kademeli ayrıntı halkaları (en az 50 km alan 3D):
//   yakin: z14 5×5 (≈12 km) tam ayrıntı (yollar+kenar+orta çizgi, binalar, ağaçlar, yol adları, POI, noktalar)
//   orta : z12 3×3 (≈29 km) yollar tam OSM geometrisiyle tek yüzey, arazi örtüsü boyama, su; bina/ağaç/ad yok
//   uzak : z11 3×3 (≈59 km) yalnız motorway/trunk/primary + su; arazi z11
// Halkalar araç ilerledikçe akar; LRU ham önbellek; uzak halkaya düşük eşzamanlılık. Geometri her halkada OSM ile birebir
// (aynı Mercator→metre dönüşümü, karo kırpma dikişsiz); yakın halka 2 cm üstte durduğundan geçişte kopma yok.
import * as THREE from 'three';
import { mvtCoz } from './mvt.js';
import { karoSinir } from './koord.js';
import { ozelKaro, ozelYolHazirla } from './ozelyol.js';
import { yolInsa, yolInsaAdim, enYakinYol, enYakinYolYonlu, yakinKutu } from './yol.js';
import { binaInsa, binaInsaAdim, zeminInsa, agacInsa } from './bina.js';
import { ZC } from './zemincizim.js';
import { binaYukHazirla } from './binayuk.js';
import { ekBinaHazirla, ekBinaOzellikleri } from './ekbina.js';
import { catiUyduHazirla, catiRengi } from './catiuydu.js';
import { tohum } from './geom.js';
import { yolAdlariInsa } from './yoladi.js';
import { seritHazirla, seritEkle } from './serit.js';
import { seraHazirla } from './sera.js';

const TILEJSON = 'https://tiles.openfreemap.org/planet';
const YEDEK_SABLON = 'https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf';
const HALKALAR = [
  { ad: 'yakin', zoom: 14, yaricap: 2, esZamanli: 4 },
  { ad: 'orta', zoom: 12, yaricap: 1, esZamanli: 2 },
  { ad: 'uzak', zoom: 11, yaricap: 1, esZamanli: 1 },
];

// Zaman dilimli iş kuyruğu (1 Ara 2026, Horizon Drive örneği): karo inşası generator adımlarına bölünür, her karede
// yalnız bütçe (ms) kadar adım işlenir, kalan sonraki kareye kalır → inşa sırasında kare düşmez. Öncelik: yakın halka önce.
class IsKuyrugu {
  constructor(butceMs = 8) { this.butceMs = butceMs; this.isler = []; this._planli = false; }
  ekle(gen, oncelik, signal) {
    return new Promise((resolve, reject) => { this.isler.push({ gen, oncelik, signal, resolve, reject }); this._planla(); });
  }
  _planla() {
    if (this._planli) return;
    this._planli = true;
    const tik = () => { this._planli = false; this._tik(); };
    if (typeof document !== 'undefined' && document.hidden) setTimeout(tik, 50); else requestAnimationFrame(tik);
  }
  _tik() { try { this._tikIc(); } catch (e) { console.log('[perf] ' + JSON.stringify({ hata: 'karo kuyruğu: ' + String(e?.message || e) + ' @ ' + String(e?.stack || '').split('\n').slice(0, 3).join(' | ') })); this._planla(); } }
  _tikIc() {
    const t0 = performance.now();
    this.isler.sort((a, b) => a.oncelik - b.oncelik);
    // ilk yüklemede (harita henüz boşken) kare başına daha çok iş: açılış ~2-3 kat hızlanır; sonra normal bütçe (kare düşmesin)
    const butce = this.hizli ? Math.max(this.butceMs, 26) : this.butceMs;
    while (this.isler.length && performance.now() - t0 < butce) {
      const is = this.isler[0];
      if (is.signal?.aborted) { this.isler.shift(); try { is.gen.return(); } catch { /* yok */ } is.reject(Object.assign(new Error('iptal'), { name: 'AbortError' })); continue; }
      try {
        const r = is.gen.next();
        if (r.done) { this.isler.shift(); is.resolve(r.value); }
      } catch (e) { this.isler.shift(); is.reject(e); }
    }
    if (this.isler.length) this._planla();
  }
}

export class KaroYonetici {
  constructor(sahne, yerel, etiketler, arazi, secenek = {}) {
    this.sahne = sahne; this.yerel = yerel; this.etiketler = etiketler; this.arazi = arazi;
    this.grup = new THREE.Group(); sahne.add(this.grup);
    this.yenile = new Set();
    if (arazi) arazi.onKaro = (k) => this._araziGeldi(k.x + '/' + k.y);
    // karoUrl: {z}/{x}/{y} içeriyorsa karo şablonu; içermiyorsa TileJSON adresi (OpenFreeMap 'planet' gibi)
    this.tileJson = TILEJSON;
    this.sablon = null;
    this._kaynakAta(secenek.karoUrl);
    this.maksZoom = 14;
    this.binalar = secenek.binalar !== false;
    this.agaclar = secenek.agaclar !== false;
    this.gece = !!secenek.gece;
    this.karolar = new Map();    // anahtar "z/x/y" → {grup, z, x, y, halka, dizin, bos}
    this.bekleyen = new Map();   // anahtar → AbortController
    this.hamOnbellek = new Map();// anahtar → Uint8Array (LRU, 96)
    this.esZamanli = { yakin: 0, orta: 0, uzak: 0 };
    this.kuyruk = [];
    this.halkalar = HALKALAR.map(h => ({ ...h }));
    this.isKuyrugu = new IsKuyrugu(8); this.isKuyrugu.hizli = true;
    this.onDurum = null;
    this.onCozuldu = null;       // (anahtar, karo, donustur) — deneme/analiz kancası
    this.onYolDizini = null;     // (anahtar, dizin) — noktalar (yaya geçidi yönü) için
    this.hazir = false;
    this.sonMerkez = null;
    this._hazirla();
  }

  _kaynakAta(url) {
    if (!url) return;
    if (url.includes('{z}')) this.sablon = url; else { this.tileJson = url; this.sablon = null; }
  }

  // TileJSON'dan tarih damgalı karo şablonu alınır. Tarihsiz yedek şablon BOŞ karo döndürür (harita boş kalır), bu yüzden:
  // son başarılı şablon saklanır ve açılışta hemen kullanılır (hızlı açılış), istek hata verirse artan aralıkla yeniden
  // denenir; yedek şablon yalnız saklı şablon da yoksa ve geçicidir — gerçek şablon gelince karolar yeniden yüklenir.
  async _tileJsonAl() {
    const tj = await (await fetch(this.tileJson)).json();
    if (!tj?.tiles?.[0]) throw new Error('TileJSON boş');
    if (Number.isFinite(tj.maxzoom)) this.maksZoom = tj.maxzoom;
    try { localStorage.setItem('kd_sablon', JSON.stringify({ k: this.tileJson, s: tj.tiles[0], z: this.maksZoom })); } catch (_) {}
    return tj.tiles[0];
  }

  async _hazirla() {
    if (!this.sablon) {
      const kaynak = this.tileJson;
      let sakli = null;
      try { const j = JSON.parse(localStorage.getItem('kd_sablon') || 'null'); if (j && j.k === kaynak && j.s) sakli = j; } catch (_) {}
      const yenile = async (bekle) => {
        for (let i = 0; this.tileJson === kaynak; i++) {
          try {
            const yeni = await this._tileJsonAl();
            if (this.tileJson !== kaynak) return;
            if (yeni !== this.sablon) { this.sablon = yeni; if (this.hazir) { this.hepsiniBosalt(); if (this.sonMerkez) this.guncelle(this.sonMerkez.x, this.sonMerkez.z, true); } }
            return;
          } catch (e) {
            console.warn('TileJSON alınamadı, yeniden denenecek:', e?.message || e);
            if (!bekle && i >= 2) bekle = true;                       // 3 hızlı denemeden sonra arka planda sürer
            if (bekle && !this.sablon) return 'yedek';
            await new Promise((r) => setTimeout(r, Math.min(15000, 600 * Math.pow(2, i))));
          }
        }
      };
      if (sakli) { this.sablon = sakli.s; if (Number.isFinite(sakli.z)) this.maksZoom = sakli.z; yenile(true); }
      else if (await yenile(false) === 'yedek') { this.sablon = YEDEK_SABLON; this.hazir = true; yenile(true); }
      if (this.tileJson !== kaynak) return;
    }
    this.hazir = true;
    if (this.sonMerkez) this.guncelle(this.sonMerkez.x, this.sonMerkez.z, true);
  }

  ayarla(s) {
    if (s.karoUrl && s.karoUrl !== this.sablon && s.karoUrl !== this.tileJson) {
      this.hazir = false; this.hepsiniBosalt(); this._kaynakAta(s.karoUrl); this._hazirla();
    }
    if (s.binalar !== undefined) this.binalar = !!s.binalar;
    if (s.agaclar !== undefined) this.agaclar = !!s.agaclar;
    if (s.gece !== undefined) this.tema(!!s.gece);
    if (s.karoSekli === 'pmtiles') console.warn('pmtiles kaynağı henüz desteklenmiyor; openfreemap kullanılıyor');
  }

  tema(gece) {
    this.gece = gece;
    for (const k of this.karolar.values()) k.grup.traverse(o => { if (o.userData.tema) o.userData.tema(gece); });
  }

  yaricapAyarla() { /* halkalar sabit; geriye uyum */ }

  // Kalite ön ayarı: halka yarıçapı, ağaçlar, kare başına inşa bütçesi
  kaliteAyarla(k) {
    if (!k) return;
    let degisti = false;
    for (const h of this.halkalar) {
      const y = h.ad === 'yakin' ? k.yakinYaricap : h.ad === 'orta' ? k.ortaYaricap : h.yaricap;
      if (Number.isFinite(y) && y !== h.yaricap) { h.yaricap = y; degisti = true; }
    }
    if (k.agaclar !== undefined && !!k.agaclar !== this.agaclar) { this.agaclar = !!k.agaclar; degisti = true; }
    this.isKuyrugu.butceMs = k.karoButceMs || 8;
    if (degisti && this.sonMerkez) { this.sonKaro = null; this.guncelle(this.sonMerkez.x, this.sonMerkez.z, true); }
  }

  // Yakın halka yol dizinleri (yol adı / yaya geçidi yönü / rota oturtma)
  zeminDuzleri() { const out = []; for (const k of this.karolar.values()) if (k.zeminDuz) out.push(...k.zeminDuz); return out; }
  // birleşik yol dizini önbellekli (7 Ara): her konumda 3 kez tüm yolları kopyalamak sürüşte takılmaya katkı veriyordu.
  // Karo eklenince/silinince sıfırlanır. Dönen dizi paylaşılır — çağıran yerinde değiştirmez.
  yolDizini() { if (!this._dizinOnb) { const out = []; for (const k of this.karolar.values()) if (k.dizin) out.push(...k.dizin); this._dizinOnb = out; } return this._dizinOnb; }
  enYakinYol(x, z, enCok = 25) { return enYakinYol(this.yolDizini(), x, z, enCok); }
  enYakinYolYonlu(x, z, ux, uz, enCok = 6, yRef = null) { return enYakinYolYonlu(this.yolDizini(), x, z, ux, uz, enCok, yRef); }

  // Araç konumu (sahne) → gereken karolar (tüm halkalar)
  guncelle(x, z, zorla = false) {
    this.sonMerkez = { x, z };
    if (!this.hazir) return;
    const gerekli = new Set();
    const sira = [];
    const merkezler = [];
    for (const h of this.halkalar) {
      const zoom = Math.min(h.zoom, this.maksZoom);
      const [cx, cy] = this.yerel.karo(x, z, zoom);
      merkezler.push(`${zoom}/${cx}/${cy}`);
      for (let dx = -h.yaricap; dx <= h.yaricap; dx++) for (let dy = -h.yaricap; dy <= h.yaricap; dy++) {
        const a = `${zoom}/${cx + dx}/${cy + dy}`;
        gerekli.add(a);
        sira.push({ a, z: zoom, x: cx + dx, y: cy + dy, halka: h, d: (dx * dx + dy * dy) + (h.ad === 'yakin' ? 0 : h.ad === 'orta' ? 100 : 200) });
      }
    }
    const anahtar = merkezler.join('|');
    if (!zorla && this.sonKaro === anahtar) return;
    this.sonKaro = anahtar;
    sira.sort((p, q) => p.d - q.d);
    // boşalt: gerekli olmayan (bir karo payı tolerans)
    for (const [a, k] of this.karolar) {
      if (gerekli.has(a)) continue;
      const [cx, cy] = this.yerel.karo(x, z, k.z);
      if (Math.abs(k.x - cx) > k.halka.yaricap + 1 || Math.abs(k.y - cy) > k.halka.yaricap + 1) this._bosalt(a);
    }
    for (const [a, ac] of this.bekleyen) if (!gerekli.has(a)) { ac.abort(); this.bekleyen.delete(a); }
    this.kuyruk = this.kuyruk.filter(k => gerekli.has(k.a));
    this._yakinKutuGuncelle();
    for (const s of sira) {
      if (this.karolar.has(s.a) || this.bekleyen.has(s.a) || this.kuyruk.some(k => k.a === s.a)) continue;
      this.kuyruk.push(s);
    }
    this._kuyrukIsle();
    this._durum();
  }

  _kuyrukIsle() {
    for (let i = 0; i < this.kuyruk.length;) {
      const s = this.kuyruk[i];
      if (this.esZamanli[s.halka.ad] < s.halka.esZamanli) { this.kuyruk.splice(i, 1); this._yukle(s); }
      else i++;
    }
  }

  async _yukle(s) {
    const { a, z, x, y, halka } = s;
    const ac = new AbortController();
    this.bekleyen.set(a, ac);
    this.esZamanli[halka.ad]++;
    try {
      let ham = this.hamOnbellek.get(a);
      if (!ham) {
        const url = this.sablon.replace('{z}', z).replace('{x}', x).replace('{y}', y);
        const y1 = await fetch(url, { signal: ac.signal });
        if (!y1.ok) throw new Error('HTTP ' + y1.status + ' ' + url);
        ham = new Uint8Array(await y1.arrayBuffer());
        this.hamOnbellek.set(a, ham);
        if (this.hamOnbellek.size > 96) this.hamOnbellek.delete(this.hamOnbellek.keys().next().value);
      } else { this.hamOnbellek.delete(a); this.hamOnbellek.set(a, ham); }
      // arazi hazır olmadan inşa etme (yükseklikler ağdan örneklenir)
      if (this.arazi) await this.arazi.vektorIcinHazirla(z, x, y);
      await ozelYolHazirla(); await seritHazirla(); await seraHazirla(); await binaYukHazirla(z, x, y); if (halka.ad === 'yakin' && this.binalar) { await ekBinaHazirla(z, x, y); await catiUyduHazirla(z, x, y); }   // bulunulan bölgenin GHSL bina yükseklik karosu   // kendi yol paketimiz açılmış olsun (bir kez)
      if (ac.signal.aborted) return;
      if (ham.length) await this.isKuyrugu.ekle(this._insaAdimlari(s, ham), s.d ?? 0, ac.signal);
      else { this.karolar.set(a, { grup: new THREE.Group(), z, x, y, halka, bos: true }); this._dizinOnb = null; }
    } catch (e) {
      if (e.name !== 'AbortError') console.warn('Karo yüklenemedi', a, e.message);
    } finally {
      this.bekleyen.delete(a);
      this.esZamanli[halka.ad]--;
      this._kuyrukIsle();
      this._durum();
    }
  }

  // Karo inşası, adım adım (IsKuyrugu her karede bütçe kadar adım işler). İptalde (gen.return) yarım geometri bırakılır.
  *_insaAdimlari(s, ham) {
    const { a, z, x, y, halka } = s;
    const t0 = performance.now();
    let olc = performance.now();
    const adim = (ad) => { const im = performance.now() - olc; this.insaMs = (this.insaMs || 0) + im; if (im > (this.enUzunInsaMs || 0)) { this.enUzunInsaMs = im; this.enUzunAdim = ad + ' ' + halka.ad; } };
    const grup = new THREE.Group();
    let tamam = false;
    try {
    const karo = mvtCoz(ham);
    adim('coz'); yield; olc = performance.now();
    const sinir = karoSinir(z, x, y);
    // TEK koordinat yolu: karo px → Mercator → sahne (bina ve yol aynı dönüşümden geçer)
    const donusturUret = (k) => {
      const o = sinir.boyut / (k?.extent || 4096);
      return (px, py) => this.yerel.mercYerel(sinir.x0 + px * o, sinir.yUst - py * o);
    };
    const extentOf = (k) => k?.extent || 4096;
    // eksik: inşa sırasında arazisi henüz yüklü olmayan arazi karoları (oradaki yükseklik tahmin) → arazi gelince karo yenilenir
    const eksik = new Set();
    const yuk = this.arazi ? (px, pz) => this.arazi.yukseklik(px, pz, eksik) : () => 0;
    const yukHam = this.arazi ? (px, pz) => this.arazi.yukseklikHam(px, pz, eksik) : () => 0;   // yollar: oyulmamış arazi
    const rnd = tohum(x * 73856093 ^ y * 19349663);
    const kl = karo.katmanlar;
    // kendi yol verimiz varsa yollar ondan (gerçek şerit, dönüş şeridi, köprü/kat); adlar ve diğer katmanlar OpenFreeMap'ten
    const oz = ozelKaro(z, x, y);
    if (oz) {
      kl.set('transportation', { ozellikler: oz.yol, extent: 4096 });
      if (oz.gecit?.length) kl.set('gecit', { ozellikler: oz.gecit, extent: 4096 });
    }
    const yakin = halka.ad === 'yakin';
    if (this.onCozuldu && yakin) { try { this.onCozuldu(a, karo, donusturUret(kl.get('transportation'))); } catch (e) { console.warn(e); } }

    // zemin örtüsü: yakın/orta halkada yatık çokgen + arazi boyama; uzakta yalnız boyama (su + örtü)
    const zemin = zeminInsa(kl, donusturUret(kl.get('landuse') || kl.get('landcover') || kl.get('water')), extentOf(kl.get('landuse') || kl.get('water')), yuk, this.gece, ZC.acik && halka.ad !== 'uzak');   // KURAL (8 Ara): zemin çiziminde HİÇBİR halkada 3B örtü levhası yok — orta halkanın (z12, merkezi de kaplar) levhası dik yokuşta zemine boyalı yolu ve rota çizgisini örtüyordu (Tarlabaşı)
    // uydu görüntüsü açıkken vektör zemin örtüsü ve su yüzeyi gizlenir (gerçek fotoğraf görünür)
    const uydu = !!this.arazi?.uyduAcik;
    if (zemin.mesh && halka.ad !== 'uzak') { zemin.mesh.userData.zeminOrtu = true; zemin.mesh.visible = !uydu; grup.add(zemin.mesh); }
    if (zemin.su && yakin) { zemin.su.userData.zeminOrtu = true; zemin.su.visible = !uydu; grup.add(zemin.su); }                 // su yüzeyi yalnız yakın halka (kaba kıyı çizgisi karayı örtmesin)
    if (this.arazi && zemin.boya.length) this.arazi.boya(zemin.boya, yakin);
    adim('zemin'); yield; olc = performance.now();

    const yol = kl.get('transportation');
    // gerçek şerit sayısı (OSM lanes): kendi yol paketimizin olmadığı her yerde, halka ayrımı olmadan
    if (yol && !oz && halka.ad !== 'uzak') seritEkle(yol.ozellikler, donusturUret(yol), (sx, sz) => this.yerel.geri(sx, sz));
    let dizin = null;
    if (yol) {
      const komsuUclar = [];
      for (const k of this.karolar.values()) if (k.dizin && k.z === z && Math.abs(k.x - x) <= 1 && Math.abs(k.y - y) <= 1) for (const d of k.dizin) { if (d.basKenar) komsuUclar.push(d.ham[0]); if (d.sonKenar) komsuUclar.push(d.ham[d.ham.length - 1]); }
      // yol inşası dilimli: iç adımlar arasında da kareye dönülür (ölçüm her dilimde ayrı)
      if (!this.kopruIpucu) this.kopruIpucu = new Map();
      const gy = yolInsaAdim(yol.ozellikler, donusturUret(yol), extentOf(yol), yukHam, this.gece, halka.ad, komsuUclar, kl.get('gecit')?.ozellikler || null, this.kopruIpucu);
      let ry;
      while (!(ry = gy.next()).done) { adim('yol'); yield; olc = performance.now(); }
      const y1 = ry.value;
      // KURAL (8 Ara, Serkan "köprü üst geçit kopuk"): bu karo yeni bir yükseltilmiş köprü ucu bildirdiyse, o uçta köprüsü
      // yerde kalmış daha önce kurulmuş komşu karo yeniden kurulur (karo dikişinde tabliye aynı yükseklikte devam eder)
      if (y1.kopruYeni?.length) this._kopruKomsuYenile(a, z, x, y, new Set(y1.kopruYeni));
      if (y1.kenar) grup.add(y1.kenar);
      if (y1.mesh) grup.add(y1.mesh);
      if (y1.tunel) grup.add(y1.tunel);
      if (y1.bitki) grup.add(y1.bitki);
      // arazi yol koridoruna oturur (yamaçta/yarmada toprak yolun üstüne çıkmaz); binalar/ağaçlar ardından oyulmuş araziye oturur
      if (this.arazi && y1.dizin?.length && halka.ad !== 'uzak') { for (const _ of this.arazi.yolaOturtAdim(a, y1.dizin, eksik)) { adim('oturt'); yield; olc = performance.now(); } }
      if (yakin) dizin = y1.dizin;   // sokak lambaları kapalı (Serkan 30 Kas: "lazım değil"); lamba.js duruyor
    }
    adim('yol_son'); yield; olc = performance.now();
    if (yakin && this.binalar) {
      const b0 = kl.get('building');
      // OSM binaları + OSM'de olmayan ek binalar (Overture/Microsoft ML; ekbina.js) — ikisi aynı yoldan çizilir
      const ek = ekBinaOzellikleri(z, x, y, b0?.ozellikler, b0?.extent || 4096);
      const b = b0 ? (ek.length ? { ...b0, ozellikler: b0.ozellikler.concat(ek) } : b0) : (ek.length ? { extent: 4096, ozellikler: ek } : null);
      if (b) {
        // bölge: arazi kullanımı çokgenlerinden sanayi / ticaret alanı (bina türü çıkarımı için)
        const bolgeler = [];
        { const lu = kl.get('landuse'); if (lu) { const d = donusturUret(lu);
            for (const oz of lu.ozellikler) { const c = oz.ozellikler.class; const t = c === 'industrial' || c === 'garages' || c === 'railway' ? 'sanayi' : c === 'commercial' || c === 'retail' ? 'ticari' : null; if (!t || oz.tur !== 3) continue;
              for (const h of oz.geometri) { const pts = h.map((q) => d(q[0], q[1])); let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const q of pts) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < z0) z0 = q[1]; if (q[1] > z1) z1 = q[1]; } bolgeler.push({ t, pts, x0, z0, x1, z1 }); } } } }
        const bolge = bolgeler.length ? (px, pz) => { for (const g of bolgeler) { if (px < g.x0 || px > g.x1 || pz < g.z0 || pz > g.z1) continue; let ic = false; const q = g.pts; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > pz) !== (q[j][1] > pz) && px < (q[j][0] - q[i][0]) * (pz - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) ic = !ic; if (ic) return g.t; } return null; } : null;
        const gb = binaInsaAdim(b.ozellikler, donusturUret(b), extentOf(b), yuk, this.gece, rnd, dizin || [], (sx, sz) => this.yerel.geri(sx, sz), bolge, (h) => catiRengi(z, x, y, h, extentOf(b)));
        let rb;
        while (!(rb = gb.next()).done) { adim('bina'); yield; olc = performance.now(); }
        const s1 = rb.value;
        if (s1) { grup.add(s1.mesh); if (s1.pencereler) grup.add(s1.pencereler); if (s1.sera) grup.add(s1.sera); }
      }
    }
    adim('bina'); yield; olc = performance.now();
    if (yakin && this.agaclar) {
      const ag = agacInsa(kl, donusturUret(kl.get('landcover') || kl.get('park')), extentOf(kl.get('landcover')), yuk, this.gece, rnd);
      if (ag) grup.add(ag);
    }
    adim('agac'); yield; olc = performance.now();
    if (yakin) {
      const adlar = kl.get('transportation_name');
      if (adlar) { const g2 = yolAdlariInsa(adlar.ozellikler, donusturUret(adlar), extentOf(adlar), yuk, this.gece); if (g2) grup.add(g2); }
      const poi = kl.get('poi'), yer = kl.get('place');
      if (this.etiketler) {
        if (this.karolar.has(a)) this.etiketler.karoSil(a);   // yenileme: eski etiketler
        if (poi) this.etiketler.karoEkle(a, poi.ozellikler, donusturUret(poi), (sx, sz) => this.yerel.geri(sx, sz), yuk, 'poi');
        if (yer) this.etiketler.karoEkle(a, yer.ozellikler, donusturUret(yer), (sx, sz) => this.yerel.geri(sx, sz), yuk, 'yer');
        const kapi = kl.get('housenumber');   // adres: kapı numaraları (yalnız yakından görünür)
        if (kapi) this.etiketler.karoEkle(a + ':no', kapi.ozellikler, donusturUret(kapi), (sx, sz) => this.yerel.geri(sx, sz), yuk, 'no');
      }
      if (dizin && this.onYolDizini) this.onYolDizini(a, dizin);
      else if (zemin.duz.length && this.onYolDizini) this.onYolDizini(a, []);
    }
    const eski = this.karolar.get(a);   // yenileme: eski geometri yenisi hazır olunca kaldırılır (boşluk görünmez)
    if (eski) { this.grup.remove(eski.grup); eski.grup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.userData.doku) o.userData.doku.dispose(); }); }
    this.grup.add(grup);
    this._dizinOnb = null;
    this.karolar.set(a, { grup, z, x, y, halka, dizin, zeminDuz: zemin.duz.length ? zemin.duz : null, eksik: eksik.size ? eksik : null });
    if (eksik.size && this.arazi) for (const e of eksik) if (this.arazi.karolar.has(e)) { this._araziGeldi(e); break; }   // inşa sürerken gelen arazi
    if (yakin) this._yakinKutuGuncelle();
    adim('adlar'); tamam = true;
    const sure = performance.now() - t0;
    if (sure > 400) console.log('Karo inşa', a, sure.toFixed(0), 'ms (dilimli)');
    } finally {
      if (!tamam) { grup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.userData.doku) o.userData.doku.dispose(); }); if (!this.karolar.has(a)) this.etiketler?.karoSil(a); }
    }
  }

  // Arazi karosu (anahtar "x/y") yüklendi: o arazi olmadan (tahmini yükseklikle) inşa edilmiş vektör karolar yeniden inşa edilir
  _kopruKomsuYenile(a0, z, x, y, anahtarlar) {
    let var_ = false;
    for (const [an, q] of this.karolar) {
      if (an === a0 || q.z !== z || Math.abs(q.x - x) > 1 || Math.abs(q.y - y) > 1 || !q.dizin) continue;
      const eski = q.dizin.some((d) => d.kopru && !(d.kopruH > 0) && [d.ham[0], d.ham[d.ham.length - 1]].some((m) => { const bx = Math.round(m[0] / 2), bz = Math.round(m[1] / 2); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (anahtarlar.has((bx + i) + ',' + (bz + j))) return true; return false; }));
      if (eski) { this.yenile.add(an); var_ = true; }
    }
    if (!var_) return;
    clearTimeout(this._yenileZ);
    this._yenileZ = setTimeout(() => {
      for (const an of this.yenile) {
        const q = this.karolar.get(an);
        if (!q || this.bekleyen.has(an) || this.kuyruk.some(k => k.a === an)) continue;
        this.kuyruk.push({ a: an, z: q.z, x: q.x, y: q.y, halka: q.halka, d: (q.halka.ad === 'yakin' ? 0 : q.halka.ad === 'orta' ? 100 : 200) + 20 });
      }
      this.yenile.clear();
      this._kuyrukIsle();
    }, 700);
  }

  _araziGeldi(ak) {
    let var_ = false;
    for (const [an, q] of this.karolar) if (q.eksik?.has(ak)) { this.yenile.add(an); var_ = true; }
    if (!var_) return;
    clearTimeout(this._yenileZ);
    this._yenileZ = setTimeout(() => {
      for (const an of this.yenile) {
        const q = this.karolar.get(an);
        if (!q || this.bekleyen.has(an) || this.kuyruk.some(k => k.a === an)) continue;
        this.kuyruk.push({ a: an, z: q.z, x: q.x, y: q.y, halka: q.halka, d: (q.halka.ad === 'yakin' ? 0 : q.halka.ad === 'orta' ? 100 : 200) + 20 });
      }
      this.yenile.clear();
      this._kuyrukIsle();
    }, 700);
  }

  zeminGoster(goster) { for (const k of this.karolar.values()) for (const c of k.grup.children) if (c.userData.zeminOrtu) c.visible = !!goster; }

  _bosalt(a) {
    const k = this.karolar.get(a);
    if (!k) return;
    this.grup.remove(k.grup);
    k.grup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.userData.doku) o.userData.doku.dispose(); });
    this.karolar.delete(a); this._dizinOnb = null;
    this.etiketler?.karoSil(a);
    if (k.halka?.ad === 'yakin') this._yakinKutuGuncelle();
  }

  // Yakın halkanın TAMAMEN inşa edilmiş, araca merkezli en büyük kare bloğu → yakinKutu (orta/uzak yollar orada çizilmez).
  // Henüz inşa edilmemiş yakın karoda orta yol görünmeye devam eder (boşluk olmaz).
  _yakinKutuGuncelle() {
    const v = yakinKutu.value;
    const h = this.halkalar.find(q => q.ad === 'yakin');
    if (!h || !this.sonMerkez) { v.set(1e9, 1e9, -1e9, -1e9); return; }
    const zoom = Math.min(h.zoom, this.maksZoom);
    const [cx, cy] = this.yerel.karo(this.sonMerkez.x, this.sonMerkez.z, zoom);
    for (let r = h.yaricap; r >= 0; r--) {
      let tam = true;
      for (let dx = -r; dx <= r && tam; dx++) for (let dy = -r; dy <= r; dy++) if (!this.karolar.has(`${zoom}/${cx + dx}/${cy + dy}`)) { tam = false; break; }
      if (!tam) continue;
      const s0 = karoSinir(zoom, cx - r, cy - r), s1 = karoSinir(zoom, cx + r, cy + r);
      const [x0, z0] = this.yerel.mercYerel(s0.x0, s0.yUst), [x1, z1] = this.yerel.mercYerel(s1.x0 + s1.boyut, s1.yUst - s1.boyut);
      v.set(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1));
      return;
    }
    v.set(1e9, 1e9, -1e9, -1e9);
  }

  hepsiniBosalt() {
    for (const a of [...this.karolar.keys()]) this._bosalt(a);
    this.kopruIpucu = new Map();   // yerel konuma bağlı: yeniden merkezlemede sıfırlanır
    for (const ac of this.bekleyen.values()) ac.abort();
    this.bekleyen.clear(); this.kuyruk = []; this.sonKaro = null;
    if (this.sonMerkez) this.guncelle(this.sonMerkez.x, this.sonMerkez.z, true);
  }

  // Kameraya göre ayrıntı: yakın halkanın ince öğeleri (yol adları, ağaç, pencere) uzaktan gizlenir
  ayrinti(kameraYuk) {
    const goster = kameraYuk < 450;
    if (this._sonGoster === goster) return;
    this._sonGoster = goster;
    for (const k of this.karolar.values()) for (const c of k.grup.children) if (c.userData.yolAdi || c.userData.agac) c.visible = goster;
  }

  _durum() {
    if (!this.onDurum) return;
    const yuklenen = [...this.karolar.values()].filter(k => !k.bos).length;
    const bekleyen = this.bekleyen.size + this.kuyruk.length;
    if (this._sonDurum?.y === yuklenen && this._sonDurum?.b === bekleyen) return;
    this._sonDurum = { y: yuklenen, b: bekleyen };
    this.isKuyrugu.hizli = !this._ilkTamam;
    if (bekleyen === 0 && !this._ilkTamam && yuklenen > 0) { this._ilkTamam = true; console.log('[perf] ' + JSON.stringify({ ilkTamYuklemeMs: Math.round(performance.now()), karo: yuklenen })); }
    this.onDurum(yuklenen, bekleyen);
  }
}
