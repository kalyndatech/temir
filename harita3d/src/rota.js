import { cizgiKurali } from './ulke.js';
// Rota: zemine yapışık kalın kabartma şerit (üstü #2F80ED chevron dokusu ileri akar, kenarları koyu mavi),
// uzaklıkla hafif genişler (shader, ≥4 px kalır), geçilen kısım soluk ve alçalmış, önümüzdeki 500 m en parlak,
// hava durumuna göre parça rengi. Manevra: zemine kıvrımlı dönüş oku (nabız), havada 3D ok (150 m kala),
// şerit okları (doğru şerit yeşil-mavi), kavşakta rota dışı çıkışlar soluk. Hedef bayrağı, menzil halkası, hava direkleri.
import * as THREE from 'three';
import { Toplayici, temizle, gonyeler, serit, kesikliSerit, renkYaz, yayUzunluklari, ornekle, ornekleKoseli, noktaUz, donusAcisi } from './geom.js';
import { renk, rgb } from './renk.js';
import { mesafeM } from './koord.js';
import { yolDurumu, yolDurumRenk } from './hava.js';
import { ZC } from './zemincizim.js';
import { rotaEslestir } from './eslestir.js';

const Y_ROTA = 0.12;         // yol yüzeyinin 12 cm üstü + derinlik önceliği: arazi örnekleme farkında yolun altına girip kesik görünmesin
const Y_ROTA_GECILEN = -40;  // geçilen kısım zeminin altına iner: rota biz gittikçe kısalır (Serkan 30 Kas)
const PENCERE_M = 30000;   // 3D şerit penceresi (m)
const Y_DONUS_OK = 0.45;
const DONUS_TURLERI = new Set(['sol', 'sag', 'hafif_sol', 'hafif_sag', 'keskin_sol', 'keskin_sag', 'u', 'donel', 'donel_sol', 'donel_sag']);

// Uzaklıkla genişleme (m/m, 40 m'den sonra); 2d kipte 0
export const genisleme = { value: 0.012 };
function genislemeKancasi(m) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGenisleme = genisleme;
    sh.vertexShader = 'attribute vec2 yan;\nuniform float uGenisleme;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvec4 kdWp = modelMatrix * vec4(position, 1.0);\nfloat kdD = distance(kdWp.xyz, cameraPosition);\ntransformed.xz += yan * min(0.9, max(0.0, kdD - 60.0) * uGenisleme);');
  };
  return m;
}

// Chevron dokusu: gri zemin (0,55) + beyaz "^" (ileri = +v)
const _beyaz = new THREE.Color(0xFFFFFF);
let _chevron;
function chevronDoku() {
  if (_chevron) return _chevron;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = 'rgb(175,175,175)'; x.fillRect(0, 0, 64, 128);
  x.strokeStyle = '#FFFFFF'; x.lineWidth = 13; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(12, 92); x.lineTo(32, 56); x.lineTo(52, 92); x.stroke();
  const d = new THREE.CanvasTexture(c);
  d.wrapS = d.wrapT = THREE.RepeatWrapping; d.colorSpace = THREE.SRGBColorSpace;
  d.minFilter = THREE.LinearMipmapLinearFilter; d.anisotropy = 4;
  _chevron = d;
  return d;
}

const DONUS_SERIT_M = 400;   // dönüşten bu kadar önce rota çizgisi dönüş şeridine geçer
const ROTA_ON = 2.6;   // rota şeridi araç merkezinin bu kadar önünde başlar (ön tampon)
export class Rota {
  constructor(sahne, yerel) {
    this.sahne = sahne; this.yerel = yerel;
    this.grup = new THREE.Group(); sahne.add(this.grup);
    this.ustMesh = null; this.kenarMesh = null;
    this.noktalar = []; this.uz = []; this.cografi = []; this.durumlar = [];
    this.sp = []; this.spUz = [];   // ≤6 m adımla yeniden örneklenmiş şerit noktaları (chevron dokusu ve genişleme için)
    this.manevralar = [];
    this.gecilenIdx = 0;
    this.gece = false;
    this.havaNoktalari = [];
    this.direkler = new THREE.Group(); sahne.add(this.direkler);
    this.oklar = new THREE.Group(); sahne.add(this.oklar);          // şerit okları
    this.donusGrup = new THREE.Group(); sahne.add(this.donusGrup);  // zemin dönüş okları
    this.havaOk = null;                                              // havada 3D manevra oku
    this.aktifManevra = null;
    this.hedefGrup = null; this.menzilMesh = null; this.hedefKonum = null; this.menzilBilgi = null;
    this.genislik = 3.0;
    this.solgunMeshler = [];
    this.zaman = 0;
    this.yuk = () => 0;     // arazi yüksekliği (motor atar)
    this.enYakinYol = null; // (x,z,r) → yol bilgisi (motor atar): şerit yola kilitlenir
    this.enYakinYolYonlu = null; // (x,z,ux,uz,r) → yön uyumlu yol (motor atar)
    this.spY = [];
    this.ustM = genislemeKancasi(new THREE.MeshBasicMaterial({ vertexColors: true, map: chevronDoku(), side: THREE.DoubleSide, transparent: true, opacity: 0.97, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    // 1 Ara 2026: şerit kenarında parlayan açık mavi hat (şerit düzeyi navigasyon görünümü)
    this.parlakM = genislemeKancasi(new THREE.MeshBasicMaterial({ color: 0x9CCBFF, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 }));
    this.kenarM = genislemeKancasi(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    this.donusM = new THREE.MeshBasicMaterial({ color: renk('donusOk', false), transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  }

  tema(gece) {
    this.gece = gece;
    this._zemineGonder();
    this._renkle();
    this._direkler();
    if (this.menzilMesh) this.menzilMesh.material.color.set(renk('menzil', gece));
    this._hedefKenar();
  }

  // KD.rota {koordinatlar, manevralar, genislik?}
  ayarla(veri) {
    this.sil(false);
    const k = (veri?.koordinatlar || []).filter(c => Number.isFinite(c[0]) && Number.isFinite(c[1]));
    if (k.length < 2) return;
    this.cografi = k;
    this.noktalar = temizle(k.map(c => this.yerel.konum(c[0], c[1])));
    this.uz = yayUzunluklari(this.noktalar);
    // gerçek (yer üstü) kümülatif mesafe: sahne Mercator ölçeği enlemle değişir; uzun rotada (Isparta→Ankara) kalan mesafeden
    // konum hesabı ~%1,5 (6 km) kayıyordu → Flutter'ın gerçek metre "kalan"ı bu diziyle eşlenir (Serkan 2 Ara sürüş testi)
    this.uzGercek = [0];
    for (let i = 1; i < this.noktalar.length; i++) {
      const a = this.yerel.geri(this.noktalar[i - 1][0], this.noktalar[i - 1][1]), b = this.yerel.geri(this.noktalar[i][0], this.noktalar[i][1]);
      this.uzGercek.push(this.uzGercek[i - 1] + mesafeM(a[0], a[1], b[0], b[1]));
    }
    this.manevralar = (veri.manevralar || []).map(m => ({ ...m, idx: Math.max(0, Math.min(this.noktalar.length - 1, m.idx | 0)) }));
    this.genislik = Math.max(2.4, Math.min(3.6, Number(veri.genislik) || 3.0));
    this.gecilenIdx = 0; this.gecilenSs = null; this._sonRenkSs = null;
    this._pencereKur(0);
    this._direkler();
    this._donusOklari();
    this._duvarKur();
    this._hedefKenar();
  }

  // 3D şerit penceresi (Serkan 2 Ara "5 saate kadar 3D rota"): şerit rotanın tamamı için değil, aracın 300 m gerisinden
  // 30 km ilerisine kadar 6 m aralıkla kurulur; araç pencerenin %60'ını geçince yeniden kurulur. Uzun rotada (400+ km)
  // bellek/kurulum sabit kalır ve seyrek örneklemede şeridin yol yüzeyinin altına dalması (kesik kesik görünüm) olmaz.
  _pencereKur(bas) {
    const toplam = this.uz[this.uz.length - 1];
    this.spBas = Math.max(0, Math.min(bas, Math.max(0, toplam - 50)));
    this.spSon = Math.min(toplam, this.spBas + PENCERE_M);
    this.sp = ornekleKoseli(this.noktalar, this.uz, this.spBas, this.spSon, 6);
    if (this.sp.length < 2) { this.sp = this.noktalar.slice(); this.spBas = 0; this.spSon = toplam; }
    this.spUz = yayUzunluklari(this.sp);
    for (const m of [this.ustMesh, this.kenarMesh, this.parlakMesh]) if (m) { this.grup.remove(m); m.geometry.dispose(); }
    this.ustMesh = this.kenarMesh = this.parlakMesh = null; this._ozgun = null;
    this._yolaKilitle();
    this._durumlar();
    this._seritInsa();
    this._renkle();
    this._hedefCizgisi();
  }
  // hedefe kalan GERÇEK mesafe → sahne rota mesafesi
  _sahneS(kalanM) {
    const G = this.uzGercek, toplamG = G[G.length - 1], toplam = this.uz[this.uz.length - 1];
    const sg = Math.max(0, Math.min(toplamG, toplamG - kalanM));
    let lo = 0, hi = G.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (G[m] <= sg) lo = m; else hi = m - 1; }
    if (lo >= G.length - 1) return toplam;
    const t = G[lo + 1] > G[lo] ? (sg - G[lo]) / (G[lo + 1] - G[lo]) : 0;
    return Math.min(toplam, this.uz[lo] + (this.uz[lo + 1] - this.uz[lo]) * t);
  }
  // rota mesafesi (m) → pencere içi şerit mesafesi
  _spS(s) {
    const L = this.spSon - this.spBas, sT = this.spUz[this.spUz.length - 1] || 0;
    return L > 0 ? Math.max(0, Math.min(sT, (s - this.spBas) / L * sT)) : 0;
  }

  // Şerit noktalarını yola kilitle (Serkan 30 Kas: "yolun içinde değil, kesik kesik"):
  // Valhalla şekli zaten OSM yol merkez çizgisi → yalnız YÖN UYUMLU ve ≤6 m içindeki yola yapışır (yan sokak / karşı şerit yok).
  // Bulunamayan noktalar komşulardan doldurulur; yanal kayma ve genişlik yumuşatılır (zikzak ve tırtıklı genişlik olmaz).
  // Genişlik: tek yönlü taşıt yolunun tamamı, iki yönlüde gidiş yarısı (yolu doldurur). y = yol yüzeyi (yoksa arazi + 0,1).
  _yolaKilitle() {
    this.spYolY = null; this.spGen = null;
    if (this._eslestir()) return;
    const ara = this.enYakinYolYonlu || null;
    if (!ara) return;
    const n = this.sp.length;
    let sonY = null;
    const ox = new Array(n).fill(null), oz = new Array(n).fill(null), ys = new Array(n).fill(null), gen = new Array(n).fill(null), kay = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      const p = this.sp[i];
      const q = this.sp[Math.min(n - 1, i + 1)], o = this.sp[Math.max(0, i - 1)];
      const ux = q[0] - o[0], uz = q[1] - o[1], ul = Math.hypot(ux, uz) || 1;
      const yRef = sonY != null ? sonY : this.yuk(p[0], p[1]) + 0.1;
      const y = ara(p[0], p[1], ux, uz, 6, yRef);
      if (!y) continue;
      sonY = y.y;
      const sagX = -uz / ul, sagZ = ux / ul;
      // Serkan 1 Ara "yol göstergesi yolu tam kaplasın": şerit yol merkezinde, tüm genişlikte; araç gidiş şeridinde (kay)
      const ofset = 0;
      const ddx = y.px + sagX * ofset - p[0], ddz = y.pz + sagZ * ofset - p[1];
      // Valhalla şekli OSM merkez çizgisinde → gerçek düzeltme ≤4,5 m; daha büyüğü yanlış yol (kavşak ağzı) → yok say
      if (Math.hypot(ddx, ddz) > 4.5) continue;
      ox[i] = ddx; oz[i] = ddz;
      ys[i] = (ZC.acik && !y.ustte) ? this.yuk(p[0], p[1]) + 0.1 : y.y; gen[i] = Math.max(2.8, Math.min(16, y.yariGen * 2 - 0.15)); kay[i] = y.oneway ? 0 : (cizgiKurali.solTrafik ? -1 : 1) * y.yariGen / 2;   // sol trafik ülkesinde araç sol şeritte
    }
    // boşlukları doğrusal doldur (bulunan iki komşu arasında); uçlarda en yakın değer
    const doldur = (arr, vars) => {
      let son = -1;
      for (let i = 0; i < n; i++) {
        if (arr[i] == null) continue;
        if (son < 0) { for (let k = 0; k < i; k++) arr[k] = vars != null ? vars : arr[i]; }
        else if (i - son > 1) { for (let k = son + 1; k < i; k++) { const t = (k - son) / (i - son); arr[k] = arr[son] + (arr[i] - arr[son]) * t; } }
        son = i;
      }
      if (son < 0) return false;
      for (let k = son + 1; k < n; k++) arr[k] = vars != null ? vars : arr[son];
      return true;
    };
    if (!doldur(ox, 0)) return;   // hiç yol yok (karo yüklenmedi) → şekil olduğu gibi
    // 7 Ara: yol bulunamayan noktada genişlik komşu ana yoldan taşınmaz (dar sokakta şerit binalara taşıyordu) → varsayılan
    for (let i = 0; i < n; i++) if (gen[i] == null) gen[i] = this.genislik;
    doldur(oz, 0); doldur(kay, 0);
    // y: bulunamayan noktada araziden (yol yüzeyiyle aynı taban)
    // 7 Ara: boşluk yüksekliği komşu yol noktalarından (doğrusal) — ham arazi dik yokuşta (Tarlabaşı %11) yumuşatılmış yol
    // yüzeyinin metrelerce üstünde kalıyor, şerit havada süzülüp perspektifte geniş ve kaymış görünüyordu
    if (!doldur(ys, null)) for (let i = 0; i < n; i++) ys[i] = this.yuk(this.sp[i][0], this.sp[i][1]) + 0.1;
    // yumuşatma: yanal kayma 5'li, genişlik 9'lu hareketli ortalama
    const ort = (arr, w) => arr.map((_, i) => { let t = 0, c = 0; for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) { t += arr[k]; c++; } return t / c; });
    // genişlik: kısa pencere ve yerel genişliği en çok 1 m aşar (ana yoldan dar sokağa girişte şerit sokağı taşmaz)
    const sx = ort(ort(ox, 4), 4), sz = ort(ort(oz, 4), 4), sg = ort(gen.map((_, i) => { let m = 99; for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) m = Math.min(m, gen[k]); return m; }), 3);   // 7 Ara: pencere en küçüğü + yumuşatma — kavşakta yan sokağa kilitlenen tek nokta şeritte kanat/diş açmasın   // ~50 m pencere, çift geçiş: kavşakta dalga yok
    this.sp = this.sp.map((p, i) => [p[0] + sx[i], p[1] + sz[i]]);
    // Köşesiz dönüş (Serkan: "köşeli kavşak/döner istemiyorum"): uçlar sabit, 4 geçiş [1,2,1]/4 süzgeci → kavşak köşeleri
    // yuvarlanır; düz kısımlar değişmez. 7 Ara: 4 geçiş köşeyi ~5 m içeri çekip çizgiyi yoldan taşırıyordu → 2 geçiş (~2 m, yol içinde).
    for (let gec = 0; gec < 2; gec++) {
      const yeni = this.sp.map(q => q.slice());
      for (let i = 1; i < n - 1; i++) { yeni[i][0] = (this.sp[i - 1][0] + 2 * this.sp[i][0] + this.sp[i + 1][0]) / 4; yeni[i][1] = (this.sp[i - 1][1] + 2 * this.sp[i][1] + this.sp[i + 1][1]) / 4; }
      this.sp = yeni;
    }
    this.spYolY = ys; this.spGen = sg; this.spKay = ort(kay, 6);
    this.spUz = yayUzunluklari(this.sp);
  }
  // KURAL (7 Ara): rota önce HARİTA EŞLEŞTİRME ile yol ağına bütün olarak oturtulur (eslestir.js); şerit geometrisi karodaki
  // yolun kendi köşeleridir → zemine boyanan yolla birebir aynı. Nokta nokta itme (aşağıdaki eski yol) yalnız eşleşme
  // başarısızsa (karo yok, %60'tan az eşleşme) yedek olarak çalışır.
  _eslestir() {
    if (!this.yolDizini) return false;
    let e = null;
    try { e = rotaEslestir(this.sp, this.yolDizini()); } catch (h) { e = null; }
    if (!e || e.oran < 0.6) return false;
    const n = e.pts.length;
    const gen = e.yol.map((y) => y ? Math.max(2.8, Math.min(16, y.yariGen * 2 - 0.15)) : this.genislik);
    // KURAL (8 Ara, Serkan "şeritlerin yönü, ters şeritler doğru olsun"): gidiş ve karşı yön şerit sayısı yolun kendi kaydından
    // (OSM lanes:forward/backward; gidilen yön eslestir'den). Asimetrik yolda (2 gidiş + 1 geliş) orta çizgi ortada değildir:
    // gidiş yarısının merkezi = sağ kenar − gidiş genişliği/2. Tek yönde karşı yön 0.
    const gidis = e.yol.map((y, i) => !y ? 0 : (y.oneway === 1 || y.oneway === -1 || y.doner) ? Math.max(y.seritIleri || 0, y.seritGeri || 0) : ((e.yon?.[i] ?? 1) > 0 ? y.seritIleri : y.seritGeri) || 0);
    const karsi = e.yol.map((y, i) => !y || y.oneway === 1 || y.oneway === -1 || y.doner ? 0 : ((e.yon?.[i] ?? 1) > 0 ? y.seritGeri : y.seritIleri) || 0);
    const kay = e.yol.map((y, i) => {
      if (!y || y.oneway === 1 || y.oneway === -1 || y.doner) return 0;
      const g = gidis[i], k = karsi[i], w = y.yariGen;
      const gGen = g && k ? 2 * w * g / (g + k) : w;
      return (cizgiKurali.solTrafik ? -1 : 1) * (w - gGen / 2);
    });
    const ys = e.pts.map((p, i) => {
      const y = e.yol[i];
      if (y && y.ys && (y.kopru || y.rampa || !ZC.acik)) {   // zeminden ayrılan yol (köprü/rampa): yolun kendi yüksekliği
        let en = Infinity, ei = 0; for (let k = 0; k < y.pts.length; k++) { const d = (y.pts[k][0] - p[0]) ** 2 + (y.pts[k][1] - p[1]) ** 2; if (d < en) { en = d; ei = k; } }
        if (!ZC.acik || y.kopru || (y.rampa[ei] || 0) >= 0.5) return y.ys[ei];
      }
      return this.yuk(p[0], p[1]) + 0.1;
    });
    const ort = (arr, w) => arr.map((_, i) => { let t = 0, c = 0; for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) { t += arr[k]; c++; } return t / c; });
    this.sp = e.pts;
    this.spYolY = ys;
    this.spGen = ort(gen.map((_, i) => { let m = 99; for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) m = Math.min(m, gen[k]); return m; }), 2);
    this.spKay = ort(kay, 2);
    this.spSerit = gidis; this.spKarsi = karsi;
    this.spUz = yayUzunluklari(this.sp);
    return true;
  }

  // Yol yüklendikten sonra yeniden kilitle (motor çağırır)
  yenidenKilitle() {
    if (!this.cografi.length) return;
    // yalnız şerit penceresi yeniden kilitlenir (yeni yol karoları geldi); ilerleme, oklar ve direkler korunur
    this._pencereKur(this.spBas || 0);
  }

  // Kabartma şerit: üst yüz (uv+yan) ve iki yan yüz
  _seritInsa() {
    const pts = this.sp, g = gonyeler(pts), w = this.genislik / 2;
    this.spY = pts.map((p, i) => (this.spYolY && this.spYolY[i] != null) ? this.spYolY[i] : this.yuk(p[0], p[1]) + 0.1);
    const ust = new Toplayici(), kenar = new Toplayici(), parlak = new Toplayici();
    let oL = -1, oR = -1, oLa = -1, oRa = -1, oLb = -1, oRb = -1, oP = [-1, -1, -1, -1];
    // kenar noktaları önce hesaplanır; keskin dönüşün İÇ kenarında şerit kendi üstüne katlanmasın (Serkan 1 Ara "üst üste rota"):
    // iç kenar noktası ilerleme yönünde geri gidiyorsa bir önceki noktada tutulur (yarı saydam şerit iki kat görünmez)
    const kL = [], kR = [];
    for (let i = 0; i < pts.length; i++) {
      const [mx, mz, c] = g[i];
      // 7 Ara: gönye uzaması sınırlı — keskin dönüşte dış kenar yarı genişliğin 2,5 katına (geniş yolda 20 m) uzayıp kavşakta
      // sivri parça/zikzak çiziyordu; artık en çok 1,6 kat ve yarı genişlikten en çok 2,5 m fazla
      const yg = (this.spGen && this.spGen[i]) ? this.spGen[i] / 2 : w;
      const ww = Math.min(yg * Math.min(c, 1.35), yg + 1.5);
      kL.push([pts[i][0] + mx * ww, pts[i][1] + mz * ww]); kR.push([pts[i][0] - mx * ww, pts[i][1] - mz * ww]);
    }
    for (const k of [kL, kR]) {
      let son = k[0];
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1];
        if ((k[i][0] - son[0]) * dx + (k[i][1] - son[1]) * dz <= 0) k[i] = son.slice(); else son = k[i];
      }
    }
    for (let i = 0; i < pts.length; i++) {
      const [mx, mz, c] = g[i];
      const v = this.spUz[i] / 6;
      const lx = kL[i][0], lz = kL[i][1], rx = kR[i][0], rz = kR[i][1];
      const hy = this.spY[i];
      const L = ust.tepeUV(lx, hy + Y_ROTA, lz, 0, 0, v, mx, mz);
      const R = ust.tepeUV(rx, hy + Y_ROTA, rz, 0, 1, v, -mx, -mz);
      // yan yüzler: sol (üst, alt), sağ (üst, alt)
      const La = kenar.tepeUV(lx, hy + Y_ROTA, lz, 1, 0, 0, mx, mz, mx, 0, mz), Lb = kenar.tepeUV(lx, hy, lz, 1, 0, 0, mx, mz, mx, 0, mz);
      const Ra = kenar.tepeUV(rx, hy + Y_ROTA, rz, 1, 0, 0, -mx, -mz, -mx, 0, -mz), Rb = kenar.tepeUV(rx, hy, rz, 1, 0, 0, -mx, -mz, -mx, 0, -mz);
      // parlak kenar hatları: her iki kenarda 22 cm, üst yüzün hemen üstünde
      const pw = 0.22 * c, P = [
        parlak.tepe(lx, hy + Y_ROTA + 0.01, lz, 0), parlak.tepe(lx - mx * pw, hy + Y_ROTA + 0.01, lz - mz * pw, 0),
        parlak.tepe(rx + mx * pw, hy + Y_ROTA + 0.01, rz + mz * pw, 0), parlak.tepe(rx, hy + Y_ROTA + 0.01, rz, 0)];
      if (i > 0) {
        ust.ucgen(oL, R, oR); ust.ucgen(oL, L, R);
        kenar.dortgen(oLa, oLb, Lb, La); kenar.dortgen(oRa, Ra, Rb, oRb);
        parlak.dortgen(oP[0], P[0], P[1], oP[1]); parlak.dortgen(oP[2], P[2], P[3], oP[3]);
      }
      oL = L; oR = R; oLa = La; oLb = Lb; oRa = Ra; oRb = Rb; oP = P;
    }
    this.ustMesh = new THREE.Mesh(ust.geometri(() => 0xFFFFFF, this.gece), this.ustM);
    this.kenarMesh = new THREE.Mesh(kenar.geometri(() => renk('rotaKenar', this.gece), this.gece), this.kenarM);
    this.parlakMesh = new THREE.Mesh(parlak.geometri(() => 0x9CCBFF, this.gece), this.parlakM);
    this.ustMesh.renderOrder = 3; this.kenarMesh.renderOrder = 3; this.parlakMesh.renderOrder = 4;
    // geçilen bölümü gizlemek için özgün konumlar (_renkle geçilen tepeleri ilk geçilmemiş noktaya büzer)
    this._ozgun = [this.ustMesh, this.kenarMesh, this.parlakMesh].map(m => m.geometry.getAttribute('position').array.slice());
    this.ustMesh.frustumCulled = false; this.kenarMesh.frustumCulled = false; this.parlakMesh.frustumCulled = false;
    this.grup.add(this.ustMesh, this.kenarMesh, this.parlakMesh);
    this._zemineGonder();
  }

  // Şerit bilgisi (örnek noktası i): gidiş yönü şerit sayısı ≈ genişlik / 3,4 m; ofset(j) = dış kenardan j. şeridin ortasının
  // yol eksenine uzaklığı (+ sağ). motor._yanal ile aynı hesap.
  _seritBilgi(i) {
    const gen = (this.spGen && this.spGen[i]) ? this.spGen[i] : this.genislik, kay = this.spKay ? this.spKay[i] || 0 : 0;
    const ciftYon = Math.abs(kay) > 0.3, yon = ciftYon ? (kay < 0 ? -1 : 1) : (cizgiKurali.solTrafik ? -1 : 1);
    // şerit sayısı yolun kaydından (gidiş yönü); kayıt yoksa genişlikten (≈ 3,4 m'de bir)
    const g = this.spSerit?.[i] || 0, k = this.spKarsi?.[i] || 0;
    const yonGen = ciftYon ? (g && k ? gen * g / (g + k) : gen / 2) : gen;
    const seritSay = g ? Math.min(g, Math.max(1, Math.round(yonGen / 2.4))) : Math.max(1, Math.round(yonGen / 3.4)), sw = yonGen / seritSay;
    return { seritSay, sw, ofset: (j) => yon * (gen / 2 - sw / 2 - Math.min(seritSay - 1, j) * sw) };
  }
  // Dönüş manevraları: şerit (sp) mesafesi + dönüş tarafı dış kenar mı (sağ trafikte sağa dönüş = dış şerit)
  _donusSeritleri() {
    const out = [];
    for (const m of this.manevralar) {
      const tur = m.tur || '', aci = m.aci || 0;
      const sag = tur.includes('sag') || (!tur.includes('sol') && aci > 30), sol = tur.includes('sol') || (!tur.includes('sag') && aci < -30);
      if (!sag && !sol) continue;
      const sR = this.uz[m.idx]; if (sR < this.spBas || sR > this.spSon) continue;
      out.push({ s: this._spS(sR), sag, tarafDis: cizgiKurali.solTrafik ? sol : sag, idx: m.idx });
    }
    return out.sort((a, b) => a.s - b.s);
  }
  // Araç dönüş şeridinde değilse (dönüşe ≤ 600 m, yolda birden çok şerit): { yon: 'sag'|'sol', idx } — motor sürücüyü uyarır
  seritUyarisi() {
    if (this.gecilenSs == null || !this.sp.length) return null;
    for (const d of this._donusSeritleri()) {
      const once = d.s - this.gecilenSs;
      if (once < 40 || once > 600) continue;   // 8 Ara: daha erken (Serkan "daha önceden uyar")
      let lo = 0, hi = this.spUz.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.spUz[m] <= this.gecilenSs) lo = m; else hi = m - 1; }
      const b = this._seritBilgi(lo); if (b.seritSay < 2) return null;
      const hedef = d.tarafDis ? 0 : b.seritSay - 1;
      return (this.aracSeridi || 0) === hedef ? null : { yon: d.sag ? 'sag' : 'sol', idx: d.idx };
    }
    return null;
  }

  // KURAL (7 Ara): zemin çizimi açıkken rota 3B kabartma şerit olarak GÖSTERİLMEZ, yollar gibi zemine boyanır (zemincizim.js).
  // Kabartma şerit kavşakta sivri gönye/kanat, dik yokuşta havada süzülme ve binaya taşma yapıyordu. Genişlik yolun ~%60'ı
  // (1,3–3,2 m yarı): küçük hizalama farkında bile çizgi asfaltın içinde kalır.
  _zemineGonder() {
    const z = this.zeminCizim;
    const boya = !!(z && ZC.acik && this.sp.length > 1);
    for (const m of [this.ustMesh, this.kenarMesh, this.parlakMesh]) if (m) m.visible = !boya;
    if (!z) return;
    if (!boya) { z.rotaSil(); return; }
    // KURAL (7 Ara, Serkan "rota çizgisi kendi şeridinden göstersin"): çizgi yol ortasında değil, ARACIN ŞERİDİNDE ve şerit
    // genişliğinde boyanır; şerit = aracın GPS'le bulunan şeridi (this.aracSeridi, dış kenardan sıra; bilinmiyorsa en dış).
    // Şerit sayısı ≈ gidiş genişliği / 3,4 m (motor._yanal ile aynı hesap).
    // KURAL (8 Ara, Serkan "ileride sağa döneceksek sağa yaklaş; rota çizgisi ona göre"): dönüşten 400 m önce çizgi DÖNÜŞ
    // TARAFINDAKİ şeride geçer (40 m'lik çapraz geçişle); dönüşten sonra yine aracın şeridi.
    const n = this.sp.length, yari = [], noktalar = [], ofsetler = [], ofsOrt = [];
    const donusler = this._donusSeritleri();
    let farkli = false;
    for (let i = 0; i < n; i++) {
      const b = this._seritBilgi(i), s = this.spUz[i];
      const aracJ = Math.min(b.seritSay - 1, this.aracSeridi || 0);
      let ofset = b.ofset(aracJ);
      for (const d of donusler) {
        const once = d.s - s;
        if (once < -2 || once > DONUS_SERIT_M + 40) continue;
        const hedef = b.ofset(d.tarafDis ? 0 : b.seritSay - 1);
        let t = once <= DONUS_SERIT_M ? 1 : 1 - (once - DONUS_SERIT_M) / 40;
        // KURAL (8 Ara, Serkan "araba sağda ama çizgi sol şeritte"): çizgi ARACIN şeridinden başlar; araç dönüş şeridinde değilse
        // aracın 12–52 m önünde çapraz geçerek dönüş şeridine varır (şerit değiştirme yolu). Aracın yanında başka şeritte durmaz.
        if (Math.abs(hedef - ofset) > 0.5 && this.gecilenSs != null) { farkli = true; t *= Math.max(0, Math.min(1, (s - this.gecilenSs - 12) / 40)); }
        ofset += (hedef - ofset) * t;
        break;
      }
      yari.push(Math.max(1.15, Math.min(1.9, b.sw / 2 - 0.1)));   // 8 Ara: daha kalın (Serkan)
      ofsetler.push(ofset);
    }
    // şerit sayısı/genişlik değişen yerde ofset basamak yapmasın (çizgide diş/dalga): ±5 örnek (~30–60 m) hareketli ortalama
    for (let i = 0; i < n; i++) {
      // pencere yay uzunluğuyla (±30 m): sık köşeli yolda ±5 örnek yalnız birkaç metre ediyor, çizgi şeritler arasında dalgalanıyordu
      let t = 0, c = 0; const s0 = this.spUz[i];
      for (let k = i; k >= 0 && s0 - this.spUz[k] <= 30; k--) { t += ofsetler[k]; c++; }
      for (let k = i + 1; k < n && this.spUz[k] - s0 <= 30; k++) { t += ofsetler[k]; c++; }
      const ofset = t / c; ofsOrt.push(ofset);
      const q = this.sp[Math.min(n - 1, i + 1)], o = this.sp[Math.max(0, i - 1)], ux = q[0] - o[0], uz = q[1] - o[1], ul = Math.hypot(ux, uz) || 1;
      noktalar.push([this.sp[i][0] - uz / ul * ofset, this.sp[i][1] + ux / ul * ofset]);
    }
    // KURAL (8 Ara): bölünmüş yol ↔ tek gövde geçişinde (refüj başı/sonu) karodaki tek yön hattı gövde eksenine çapraz bağlanır;
    // araç o çaprazı sürmez. Geçişin ±16 m'si, yön değişmiyorsa (gerçek dönüş değil), iki ucu arasında DÜZ çizilir.
    { const cift = (i) => Math.abs(this.spKay ? this.spKay[i] || 0 : 0) > 0.3, U = this.spUz;
      for (let c = 1; c < n; c++) {
        if (cift(c) === cift(c - 1)) continue;
        let a = c, b = c; while (a > 0 && U[c] - U[a] < 16) a--; while (b < n - 1 && U[b] - U[c] < 16) b++;
        const a0 = Math.max(0, a - 2), b1 = Math.min(n - 1, b + 2);
        const ix = this.sp[a][0] - this.sp[a0][0], iz = this.sp[a][1] - this.sp[a0][1], ox = this.sp[b1][0] - this.sp[b][0], oz = this.sp[b1][1] - this.sp[b][1];
        const li = Math.hypot(ix, iz), lo = Math.hypot(ox, oz);
        if (li < 1 || lo < 1 || (ix * ox + iz * oz) / (li * lo) < 0.87 || b - a < 2) continue;
        const A = noktalar[a], B = noktalar[b];
        for (let k = a + 1; k < b; k++) { const t = (U[k] - U[a]) / (U[b] - U[a] || 1); noktalar[k] = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]; }
        c = b;
      }
    }
    // KURAL (8 Ara): refüj bitişinde/şerit değişiminde yolun kendi ekseni yana kayar, çizgi S çizerdi. Net yön değişimi küçük
    // Çizgi her yerde 1-2-3-2-1 ağırlıkla iki kez yumuşatılır: S kıvrımı düzelir, dönüş köşesi araç yayı gibi yuvarlanır
    // (Serkan 8 Ara: "virajlar smooth olsun, köşeli olmasın"; köşe en çok ~2,5 m içe kayar, asfaltta kalır).
    // KURAL (8 Ara, Serkan "kavşaklarda kayma yapma", görsel: rampada çizgi çimenin üstünden geçiyor): yumuşatma çizgiyi
    // asfalttan ÇIKARAMAZ. Her nokta yumuşatma öncesi yerinden en çok (yol yarı genişliği − ofset − çizgi yarı genişliği + 0,5 m)
    // kadar kayabilir (en az 1,2 m; kavşak köşesindeki yuvarlatılmış asfalt bunu karşılar). Araç da bu çizginin ÜSTÜNDEN gider.
    // Sınır asfaltın kendisidir: yumuşatılmış nokta herhangi bir taşıt yolunun yüzeyinde (çizgi yarı genişliğinin %70'i içeride)
    // değilse özgün yerine doğru geri çekilir. Kavşakta yollar örtüştüğü için köşe yine yay çizer; çimene/binaya taşmaz.
    const kok = noktalar.map((p) => [p[0], p[1]]);
    const asf = this._asfaltIzgarasi();
    const sinirla = () => { if (!asf) return; for (let i = 0; i < n; i++) {
      const p = noktalar[i], o = kok[i], pay = yari[i] * 0.7;
      if (asf(p[0], p[1]) >= pay || asf(o[0], o[1]) < pay) continue;   // asfaltta ya da özgün nokta zaten dışarıda (veri boşluğu)
      let lo = 0, hi = 1; for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (asf(o[0] + (p[0] - o[0]) * m, o[1] + (p[1] - o[1]) * m) >= pay) lo = m; else hi = m; }
      noktalar[i] = [o[0] + (p[0] - o[0]) * lo, o[1] + (p[1] - o[1]) * lo];
    } };
    for (let tur = 0; tur < 4; tur++) {
      if (tur) sinirla();
      const e = noktalar.map((p) => [p[0], p[1]]);
      for (let i = 4; i < n - 4; i++) {
        const ax = e[i][0] - e[i - 4][0], az = e[i][1] - e[i - 4][1], bx = e[i + 4][0] - e[i][0], bz = e[i + 4][1] - e[i][1];
        const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); if (la < 1 || lb < 1) continue;
        noktalar[i] = [(e[i - 2][0] + 2 * e[i - 1][0] + 3 * e[i][0] + 2 * e[i + 1][0] + e[i + 2][0]) / 9, (e[i - 2][1] + 2 * e[i - 1][1] + 3 * e[i][1] + 2 * e[i + 1][1] + e[i + 2][1]) / 9];
      }
    }
    sinirla();
    const renkler = this.sp.map((_, i) => rgb(yolDurumRenk((this.durumlar && this.durumlar[i]) || 'kuru', this.gece)));
    this._seritFarkli = farkli; this._sonSeritSs = this.gecilenSs;
    this._boyaNokta = noktalar; this._onOkGuncelle();
    // KURAL (8 Ara, Serkan "köprüde rota çizgisi yok"): zemine boyanan çizgi köprü/viyadük tabliyesinin ALTINDA kalıyordu.
    // Tabliye üstündeki kesim (yol yüksekliği araziden ≥ 0,4 m) zemine değil, tabliyeye YATIK boya şeridi olarak çizilir.
    const yuksek = noktalar.map((p, i) => this.spYolY && this.spYolY[i] != null && this.spYolY[i] - this.yuk(this.sp[i][0], this.sp[i][1]) > 0.4);
    z.rotaAyarla(noktalar, this.spUz, yari, renkler, renk('rotaKenar', this.gece), yuksek);
    this._kopruSeridi(noktalar, yari, yuksek, z.uGecilen);
    this._renkle();
  }

  // Yön oku (8 Ara, Serkan referans görsel: rota çizgisinin üstünde aracın önünde beyaz ok). Zemine YATIK, araziye oturur,
  // aracın 26 m önünde rota çizgisini izler; animasyon yok, havada durmaz (kural: 3B süs yok, zemine yatık işaret).
  _onOkGuncelle() {
    const P = this._boyaNokta, U = this.spUz;
    const gizle = () => { if (this.onOk) this.onOk.visible = false; };
    if (!ZC.acik || !P || P.length < 2 || this.gecilenSs == null || P.length !== U.length) return gizle();
    const s = this.gecilenSs + 26;
    if (s > U[U.length - 1] - 8) return gizle();
    const nokta = (ss) => { let lo = 0, hi = U.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (U[m] <= ss) lo = m; else hi = m - 1; }
      const j = Math.min(U.length - 1, lo + 1), t = U[j] > U[lo] ? (ss - U[lo]) / (U[j] - U[lo]) : 0; return [P[lo][0] + (P[j][0] - P[lo][0]) * t, P[lo][1] + (P[j][1] - P[lo][1]) * t]; };
    const a = nokta(s - 2.5), b = nokta(s + 2.5), c = nokta(s);
    if (!this.onOk) {
      const sk = new THREE.Shape();   // gövde + baş, +Y ileri (sonra yere yatırılır)
      sk.moveTo(-0.55, -2.4); sk.lineTo(0.55, -2.4); sk.lineTo(0.55, 0.3); sk.lineTo(1.35, 0.3); sk.lineTo(0, 2.4); sk.lineTo(-1.35, 0.3); sk.lineTo(-0.55, 0.3); sk.closePath();
      const g = new THREE.ShapeGeometry(sk); g.rotateX(-Math.PI / 2);   // XZ düzlemi, ileri = −Z
      this.onOk = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xFFFFFF, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      this.onOk.renderOrder = 12; this.onOk.rotation.order = 'YXZ';
      this.grup.add(this.onOk);
    }
    const ya = this.yuk(a[0], a[1]), yb = this.yuk(b[0], b[1]), dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    this.onOk.position.set(c[0], (ya + yb) / 2 + 0.14, c[1]);
    this.onOk.rotation.set(Math.atan2(yb - ya, l), Math.atan2(-dx, -dz), 0);
    this.onOk.visible = true;
  }

  // Rota sonu hedefe uzak (yol dışı) ise ince kesikli çizgi
  _hedefCizgisi() {
    if (this.hedefCizgi) { this.grup.remove(this.hedefCizgi); this.hedefCizgi.geometry.dispose(); this.hedefCizgi = null; }
    if (!this.hedefKonum || !this.sp.length || this.spSon < this.uz[this.uz.length - 1] - 1) return;   // pencere hedefe ulaşmıyorsa sonra
    const son = this.sp[this.sp.length - 1];
    const d = Math.hypot(this.hedefKonum.x - son[0], this.hedefKonum.z - son[1]);
    if (d < 20) return;
    const top = new Toplayici();
    const pts = [son, [this.hedefKonum.x, this.hedefKonum.z]];
    const y = (this.spY[this.spY.length - 1] || 0) + 0.05;
    kesikliSerit(top, pts, 0.35, y, 0, 4, 3);
    this.hedefCizgi = new THREE.Mesh(top.geometri(() => renk('rota', this.gece), this.gece), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.8, depthWrite: false }));
    this.hedefCizgi.renderOrder = 3;
    this.grup.add(this.hedefCizgi);
  }

  sil(hedefDahil = true) {
    for (const m of [this.ustMesh, this.kenarMesh, this.parlakMesh, this.hedefCizgi]) if (m) { this.grup.remove(m); m.geometry.dispose(); }
    this.hedefCizgi = null;
    this.ustMesh = this.kenarMesh = this.parlakMesh = null;
    this.zeminCizim?.rotaSil(); this._boyaNokta = null; if (this.onOk) this.onOk.visible = false;
    this.noktalar = []; this.uz = []; this.cografi = []; this.manevralar = []; this.durumlar = []; this.sp = []; this.spUz = [];
    this._oklariTemizle();
    this._direkleriTemizle();
    this._donusTemizle();
    if (this.kopruSerit) { this.grup.remove(this.kopruSerit); this.kopruSerit.geometry.dispose(); this.kopruSerit = null; }
    this.solgunSifirla();
    this.aktifManevra = null;
    if (hedefDahil) this.hedef(null);
  }

  // Nokta başına hava durumu: en yakın hava noktası (≤ 15 km)
  _durumlar() {
    const hn = this.havaNoktalari;
    this.durumlar = this.sp.map(([x, z]) => {
      let enIyi = null, enKisa = 15000 ** 2;
      for (const h of hn) { const d = (h.x - x) ** 2 + (h.z - z) ** 2; if (d < enKisa) { enKisa = d; enIyi = h; } }
      return enIyi ? yolDurumu(enIyi) : 'kuru';
    });
  }

  // Renk + yükseklik: geçilen soluk/alçak, önümüzdeki 500 m en parlak, ötesi biraz sönük
  // Ekrandaki araç GPS noktasının önünde/gerisinde olabilir (ara kare öngörüsü): şerit başlangıcı GÖRÜNEN araca göre kayar
  aracOnde(ds) {
    if (!this.ustMesh || this.gecilenSs == null) return;
    ds = Math.max(-30, Math.min(30, ds));
    if (Math.abs(ds - (this._onEk || 0)) > 0.5) { this._onEk = ds; this._renkle(); }
  }
  _renkle() {
    if (!this.ustMesh) return;
    const ustR = this.ustMesh.geometry.getAttribute('color'), ustP = this.ustMesh.geometry.getAttribute('position');
    const kenR = this.kenarMesh.geometry.getAttribute('color'), kenP = this.kenarMesh.geometry.getAttribute('position');
    const n = this.sp.length;
    const soluk = rgb(renk('rotaGecilen', this.gece)), solukKenar = rgb(renk('rotaGecilenKenar', this.gece)), kenar = rgb(renk('rotaKenar', this.gece));
    const s0 = (this.gecilenSs != null ? this.gecilenSs : this._spS(this.uz[Math.min(this.gecilenIdx, this.uz.length - 1)])) + (this._onEk || 0);
    for (let i = 0; i < n; i++) {
      const ileri = this.spUz[i] - s0;
      const gecilen = ileri < ROTA_ON;
      const parlak = gecilen ? 1.0 : ileri <= 500 ? 1.7 : 1.25;
      const taban = gecilen ? soluk : rgb(yolDurumRenk(this.durumlar[i], this.gece));
      const c = [taban[0] * parlak, taban[1] * parlak, taban[2] * parlak];
      ustR.setXYZ(i * 2, c[0], c[1], c[2]); ustR.setXYZ(i * 2 + 1, c[0], c[1], c[2]);
      const y = (this.spY[i] || 0) + (gecilen ? Y_ROTA_GECILEN : Y_ROTA);
      ustP.setY(i * 2, y); ustP.setY(i * 2 + 1, y);
      const k = gecilen ? solukKenar : kenar;
      for (let j = 0; j < 4; j++) kenR.setXYZ(i * 4 + j, k[0], k[1], k[2]);
      const kt = gecilen ? y : (this.spY[i] || 0);
      kenP.setY(i * 4, y); kenP.setY(i * 4 + 2, y); kenP.setY(i * 4 + 1, kt); kenP.setY(i * 4 + 3, kt);
    }
    // Geçilen bölüm (Serkan 1 Ara "üst üste rota"): eskiden yalnız üst yüz 40 m aşağı iniyordu — parlak kenar hatları yolda
    // kalıyor, vadide/viyadük altında aşağı inen şerit ikinci bir rota gibi görünüyordu. Artık üç ağın geçilen tepeleri ilk
    // geçilmemiş noktaya büzülür (sıfır alan → hiç çizilmez); geri dönüşte özgün konumlar geri yazılır.
    if (this._ozgun) {
      // şerit aracın ÖN tamponunda başlar (Serkan 2 Ara: "arabanın önünde bitecek, arkasına yapmışsın"): geçilen tepeler,
      // iki örnek noktası arasında aracın önüne denk gelen ARA noktaya büzülür → başlangıç 6 m'lik adımlarla zıplamaz
      let ilk = 0; while (ilk < n - 1 && this.spUz[ilk] - s0 < ROTA_ON) ilk++;
      const ara = ilk > 0 && this.spUz[ilk] > this.spUz[ilk - 1] ? Math.max(0, Math.min(1, (s0 + ROTA_ON - this.spUz[ilk - 1]) / (this.spUz[ilk] - this.spUz[ilk - 1]))) : 1;
      this.zeminCizim?.rotaIlerle(s0 + ROTA_ON);
      const ag = [this.ustMesh, this.kenarMesh, this.parlakMesh], adet = [2, 4, 4];
      for (let m = 0; m < 3; m++) {
        const P = ag[m].geometry.getAttribute('position'), O = this._ozgun[m], k = adet[m];
        for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) {
          const v = i * k + j, kaynak = (i < ilk ? ilk * k + j : v) * 3;
          if (v * 3 + 2 >= P.array.length || kaynak + 2 >= O.length) continue;
          if (i < ilk && ilk > 0 && ara < 1) {
            const onceki = ((ilk - 1) * k + j) * 3;
            P.array[v * 3] = O[onceki] + (O[kaynak] - O[onceki]) * ara; P.array[v * 3 + 2] = O[onceki + 2] + (O[kaynak + 2] - O[onceki + 2]) * ara;
            P.array[v * 3 + 1] = O[onceki + 1] + (O[kaynak + 1] - O[onceki + 1]) * ara;
            continue;
          }
          P.array[v * 3] = O[kaynak]; P.array[v * 3 + 2] = O[kaynak + 2];
          if (m === 2 || i < ilk) P.array[v * 3 + 1] = O[kaynak + 1];
        }
        P.needsUpdate = true;
      }
    }
    ustR.needsUpdate = ustP.needsUpdate = kenR.needsUpdate = kenP.needsUpdate = true;
  }

  // KD.hava noktaları
  hava(noktalar) {
    this.havaNoktalari = (noktalar || []).filter(n => Number.isFinite(n.lat) && Number.isFinite(n.lng)).map(n => {
      const [x, z] = this.yerel.konum(n.lat, n.lng);
      return { ...n, x, z };
    });
    this._durumlar(); this._zemineGonder(); this._direkler();
  }

  // Rota yakınındaki hava noktalarına küçük renkli direk (yolun sağ kenarı)
  _direkler() {
    this._direkleriTemizle();
    if (!this.noktalar.length) return;
    const gov = new THREE.CylinderGeometry(0.10, 0.14, 2.2, 6); gov.translate(0, 1.1, 0);
    const bas = new THREE.SphereGeometry(0.32, 8, 6); bas.translate(0, 2.45, 0);
    const bas0 = this.noktalar[0];
    for (const h of this.havaNoktalari) {
      // Rota başındaki (aracın dibindeki) hava noktası direk olmaz: kamerayı kapatır, bilgi zaten panelde
      if (Math.hypot(h.x - bas0[0], h.z - bas0[1]) < 150) continue;
      let enKisa = 400 ** 2, enIdx = -1;
      for (let i = 0; i < this.noktalar.length; i++) {
        const p = this.noktalar[i]; const d = (p[0] - h.x) ** 2 + (p[1] - h.z) ** 2;
        if (d < enKisa) { enKisa = d; enIdx = i; }
      }
      if (enIdx < 0) continue;
      const p = this.noktalar[enIdx], q = this.noktalar[Math.min(this.noktalar.length - 1, enIdx + 1)], o = this.noktalar[Math.max(0, enIdx - 1)];
      const dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1;
      const kx = -dz / l, kz = dx / l;
      const x = p[0] + kx * (this.genislik / 2 + 3), z = p[1] + kz * (this.genislik / 2 + 3);
      const g1 = new THREE.Mesh(gov, new THREE.MeshLambertMaterial({ color: 0xC9D1E6 }));
      const g2 = new THREE.Mesh(bas, new THREE.MeshLambertMaterial({ color: yolDurumRenk(yolDurumu(h), this.gece) }));
      const hy = this.yuk(x, z); g1.position.set(x, hy, z); g2.position.set(x, hy, z);
      this.direkler.add(g1, g2);
    }
  }
  _direkleriTemizle() { for (const c of [...this.direkler.children]) { this.direkler.remove(c); c.material.dispose(); } }

  // Araç konumuna göre geçilen kısım: önce ileri pencere, bulunamazsa tüm rota (geri sıçrama / yeniden rota)
  ilerle(x, z) {
    if (!this.noktalar.length) return;
    const ara = (bas, son) => {
      let enIyi = -1, enKisa = Infinity;
      for (let i = bas; i < son; i++) {
        const p = this.noktalar[i]; const d = (p[0] - x) ** 2 + (p[1] - z) ** 2;
        if (d < enKisa) { enKisa = d; enIyi = i; }
      }
      return [enIyi, enKisa];
    };
    let [enIyi, enKisa] = ara(Math.max(0, this.gecilenIdx - 2), Math.min(this.noktalar.length, this.gecilenIdx + 60));
    if (enKisa > 60 ** 2) [enIyi, enKisa] = ara(0, this.noktalar.length);
    if (enKisa < 120 ** 2 && enIyi >= 0 && enIyi !== this.gecilenIdx) { this.gecilenIdx = enIyi; this._renkle(); }
  }

  // Navigasyon ilerlemesi hedefe KALAN mesafeden (Flutter navigasyon servisi rotaya eşlenmiş değer gönderir):
  // en-yakın-nokta eşlemesi bölünmüş yolda U dönüşünde paralel kola atlıyordu (önü "geçildi" diye griye boyanıyordu).
  // Döner: aracın oturacağı şerit noktası [x, z, y, yonRad] (araç her zaman mavi şeridin içinde gider).
  // Rota boyunca mutlak mesafe s'deki araç konumu (2 Ara 2026: araç kareler arasında düz çizgide değil ROTA EĞRİSİ üzerinde
  // ilerler → kavşakta yolu izleyerek döner, köşeyi kesmez/taşmaz). Köşe 7 m'lik pencereyle yuvarlanır (gerçek araç yayı).
  // Dönüş: [eksenX, eksenZ, yön, şerit kayması, yol genişliği]
  konumS(s) {
    if (!this.sp || this.sp.length < 2) return null;
    const sT = this.spUz[this.spUz.length - 1], ss = this._spS(s);
    const a = noktaUz(this.sp, this.spUz, Math.max(0, ss - 3.5)), b = noktaUz(this.sp, this.spUz, ss), c = noktaUz(this.sp, this.spUz, Math.min(sT, ss + 3.5));
    const x = (a[0] + 2 * b[0] + c[0]) / 4, z = (a[1] + 2 * b[1] + c[1]) / 4;
    let dx = c[0] - a[0], dz = c[1] - a[1];
    if (Math.hypot(dx, dz) < 0.2) { dx = c[0] - b[0] || b[0] - a[0]; dz = c[1] - b[1] || b[1] - a[1]; }
    let lo = 0, hi = this.spUz.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.spUz[m] <= ss) lo = m; else hi = m - 1; }
    return [x, z, Math.atan2(dx, -dz), this.spKay ? (this.spKay[lo] ?? 0) : 0, (this.spGen && this.spGen[lo]) || 0];
  }

  _kopruSeridi(P, yari, yuksek, uGecilen) {
    if (this.kopruSerit) { this.grup.remove(this.kopruSerit); this.kopruSerit.geometry.dispose(); this.kopruSerit = null; }
    const n = P.length; if (!yuksek.some(Boolean)) return;
    const pos = [], sA = [], tip = [], idx = []; let v = 0;
    const katman = [[0.6, 0, 0.13], [-0.32, 1, 0.15]];   // [genişlik farkı, tip (0 kenar, 1 dolgu), yükseklik]
    for (const [dw, t, dy] of katman) {
      let onceki = -1;
      for (let i = 0; i < n; i++) {
        const ic = yuksek[i] || (i > 0 && yuksek[i - 1]) || (i < n - 1 && yuksek[i + 1]);
        if (!ic) { onceki = -1; continue; }
        const q = P[Math.min(n - 1, i + 1)], o = P[Math.max(0, i - 1)], ux = q[0] - o[0], uz = q[1] - o[1], ul = Math.hypot(ux, uz) || 1;
        const nx = -uz / ul, nz = ux / ul, w = yari[i] + dw, y = (this.spYolY[i] ?? this.yuk(P[i][0], P[i][1])) + dy;
        pos.push(P[i][0] + nx * w, y, P[i][1] + nz * w, P[i][0] - nx * w, y, P[i][1] - nz * w);
        sA.push(this.spUz[i], this.spUz[i]); tip.push(t, t);
        if (onceki >= 0) idx.push(onceki, onceki + 1, v, onceki + 1, v + 1, v);
        onceki = v; v += 2;
      }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aS', new THREE.Float32BufferAttribute(sA, 1));
    g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: { uGecilen: uGecilen || { value: -1e9 }, uKenar: { value: new THREE.Color(renk('rotaKenar', this.gece)) }, uDolgu: { value: new THREE.Color(renk('rota', this.gece)) } },
      vertexShader: 'attribute float aS; attribute float aTip; varying float vS; varying float vTip; void main(){ vS = aS; vTip = aTip; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uGecilen; uniform vec3 uKenar; uniform vec3 uDolgu; varying float vS; varying float vTip; void main(){ if (vS < uGecilen) discard; gl_FragColor = vec4(vTip > 0.5 ? uDolgu : uKenar, 1.0); }',
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.kopruSerit = new THREE.Mesh(g, m); this.kopruSerit.renderOrder = 11; this.kopruSerit.frustumCulled = false;
    this.grup.add(this.kopruSerit);
  }

  // Pencere çevresindeki taşıt yollarının ızgarası → asf(x,z) = noktanın yol kenarına içeriden uzaklığı (m; dışarıdaysa < 0)
  _asfaltIzgarasi() {
    if (this._asfKey === this.sp && this._asf !== undefined) return this._asf;
    this._asfKey = this.sp; this._asf = null;
    const diz = this.yolDizini ? this.yolDizini() : null; if (!diz || !diz.length || !this.sp.length) return null;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of this.sp) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    x0 -= 40; z0 -= 40; x1 += 40; z1 += 40;
    const H = 20, izg = new Map(), DISI = new Set(['path', 'pedestrian', 'rail', 'transit', 'aerialway', 'ferry']);
    for (const y of diz) {
      if (!y.pts || y.pts.length < 2 || y.hayalet || y.tunel || DISI.has(y.sinif)) continue;
      const w = y.yariGen || 3;
      for (let i = 1; i < y.pts.length; i++) {
        const a = y.pts[i - 1], b = y.pts[i];
        const ax0 = Math.min(a[0], b[0]) - w, ax1 = Math.max(a[0], b[0]) + w, az0 = Math.min(a[1], b[1]) - w, az1 = Math.max(a[1], b[1]) + w;
        if (ax1 < x0 || ax0 > x1 || az1 < z0 || az0 > z1) continue;
        for (let gx = Math.floor(ax0 / H); gx <= Math.floor(ax1 / H); gx++) for (let gz = Math.floor(az0 / H); gz <= Math.floor(az1 / H); gz++) {
          const k = gx * 100003 + gz; let l = izg.get(k); if (!l) izg.set(k, l = []); l.push(a[0], a[1], b[0], b[1], w);
        }
      }
    }
    if (!izg.size) return null;
    this._asf = (x, z) => {
      const l = izg.get(Math.floor(x / H) * 100003 + Math.floor(z / H)); if (!l) return -99;
      let en = -99;
      for (let j = 0; j < l.length; j += 5) {
        const ax = l[j], az = l[j + 1], dx = l[j + 2] - ax, dz = l[j + 3] - az, l2 = dx * dx + dz * dz;
        let t = l2 > 1e-9 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
        const v = l[j + 4] - Math.hypot(x - ax - dx * t, z - az - dz * t); if (v > en) en = v;
      }
      return en;
    };
    return this._asf;
  }

  // Aracın izlediği eğri = zemine boyanan rota çizgisi (8 Ara, Serkan "araba bir yerden, çizgi başka yerden dönüyor"):
  // araç ham köşeden, çizgi yumuşatılmış yaydan dönüyordu; kavşakta araç çizginin 3–8 m yanında kalıyordu.
  boyaKonumS(s) {
    const P = this._boyaNokta, U = this.spUz;
    if (!P || P.length < 2 || P.length !== U.length) return null;
    const sT = U[U.length - 1], ss = this._spS(s);
    const nokta = (q) => { let lo = 0, hi = U.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (U[m] <= q) lo = m; else hi = m - 1; }
      const j = Math.min(U.length - 1, lo + 1), t = U[j] > U[lo] ? Math.max(0, Math.min(1, (q - U[lo]) / (U[j] - U[lo]))) : 0; return [P[lo][0] + (P[j][0] - P[lo][0]) * t, P[lo][1] + (P[j][1] - P[lo][1]) * t]; };
    const a = nokta(Math.max(0, ss - 3.5)), b = nokta(ss), c = nokta(Math.min(sT, ss + 3.5));
    let dx = c[0] - a[0], dz = c[1] - a[1];
    if (Math.hypot(dx, dz) < 0.2) return null;
    // 4. öğe: rotanın bu noktadaki yol yüzeyi yüksekliği (araç her karede rampa/köprü yüzeyine oturur; 8 Ara "araç yolun içine çöktü")
    let yY = NaN; const Y = this.spY;
    if (Y && Y.length === U.length) { let lo = 0, hi = U.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (U[m] <= ss) lo = m; else hi = m - 1; }
      const j = Math.min(U.length - 1, lo + 1), t = U[j] > U[lo] ? Math.max(0, Math.min(1, (ss - U[lo]) / (U[j] - U[lo]))) : 0; yY = Y[lo] + (Y[j] - Y[lo]) * t; }
    return [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4, Math.atan2(dx, -dz), yY];
  }

  // Rota üzerinde süzülen 3B yön okları (Serkan 6 Ara 2026: "yön rotaları 3d, derinlikli, animasyonlu oklarla"): aracın önündeki
  // 15–85 m'de beş kabartma ok, rota boyunca ileri akar; uçlarda belirip kaybolur. Rota yokken gizli.
  _yonOklari(hizMs) {
    const N = 5, ARA = 14, ILK = 15;
    // 7 Ara (Serkan "animasyonlu rota ağırlaştırıyor, sade yap"): zemine boyalı rotada süzülen akan oklar yok
    if (!this.sp.length || ZC.acik) { if (this._oklar) this._oklar.visible = false; return; }
    if (!this._oklar) {
      const sk = new THREE.Shape();   // "^" biçimli ok, ileri = +y (sonra yatırılır)
      sk.moveTo(0, 0.95); sk.lineTo(1.25, -0.45); sk.lineTo(1.25, -1.0); sk.lineTo(0, 0.25); sk.lineTo(-1.25, -1.0); sk.lineTo(-1.25, -0.45); sk.closePath();
      const geo = new THREE.ExtrudeGeometry(sk, { depth: 0.28, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2 });
      geo.rotateX(-Math.PI / 2);          // yere paralel, uç -z (ileri)
      geo.rotateX(0.5);                   // ucu hafif yukarı: derinlik
      this._oklar = new THREE.Group(); this._okM = [];
      for (let i = 0; i < N; i++) {
        const ust = new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
        const m = new THREE.Mesh(geo, ust); m.renderOrder = 6; m.scale.setScalar(1.5); m.frustumCulled = false;
        this._okM.push(ust); this._oklar.add(m);
      }
      this.sahne.add(this._oklar);
    }
    const son = this.spUz[this.spUz.length - 1];
    const akis = (this.zaman * Math.max(7, (hizMs || 0) * 0.6)) % ARA;
    let gorunen = 0;
    for (let i = 0; i < N; i++) {
      const d = ILK + i * ARA + akis, s = (this.gecilenSs ?? 0) + d, m = this._oklar.children[i];
      if (s > son - 6) { m.visible = false; continue; }
      const p = noktaUz(this.sp, this.spUz, s), q = noktaUz(this.sp, this.spUz, Math.min(son, s + 3));
      const ux = q[0] - p[0], uz = q[1] - p[1], ul = Math.hypot(ux, uz) || 1;
      let j = 1; while (j < this.spUz.length - 1 && this.spUz[j] < s) j++;
      const k = this.spKay ? (this.spKay[j - 1] ?? 0) : 0;
      const x = p[0] - uz / ul * k, z = p[1] + ux / ul * k;
      const y = Math.max(this.spY[j - 1] ?? 0, this.spY[j] ?? 0);
      m.visible = true; gorunen++;
      m.position.set(x, y + 2.2 + Math.sin(this.zaman * 3 + i) * 0.12, z);
      m.rotation.y = -Math.atan2(ux, -uz);
      const uc = ILK + N * ARA;
      this._okM[i].opacity = 0.92 * Math.min(1, (d - ILK) / 8, (uc - d) / 12);
      this._okM[i].color.setHex(renk('rota', false)).lerp(_beyaz, 0.12);
    }
    this._oklar.visible = gorunen > 0;
  }

  ilerleKalan(kalanM) {
    if (!this.noktalar.length || !this.sp.length) return null;
    const toplam = this.uz[this.uz.length - 1];
    const s = this._sahneS(kalanM);
    this.sonS = s;
    // pencere: araç %60'ı geçtiyse (ya da pencerenin gerisinde kaldıysa — yeniden rota) yeniden kur
    if ((this.spSon < toplam && s > this.spBas + (this.spSon - this.spBas) * 0.6) || s < this.spBas) { this._pencereKur(s - 300); this._sonRenkSs = null; }
    const sToplam = this.spUz[this.spUz.length - 1];
    let lo = 0, hi = this.uz.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.uz[m] <= s) lo = m; else hi = m - 1; }
    const ss = this._spS(s);
    // geçilen bölüm aracın GERÇEK ilerlemesine göre (önceki köşe noktasına göre değil): 8 m geride biter; 5 m'de bir yenilenir
    this.gecilenSs = ss;
    this._onOkGuncelle();
    if (this._seritFarkli && Math.abs(ss - (this._sonSeritSs ?? -1e9)) > 10) this._zemineGonder();   // şerit değiştirme yolu araçla birlikte ilerler
    if (lo !== this.gecilenIdx || Math.abs(ss - (this._sonRenkSs ?? -1e9)) > 0.8) { this.gecilenIdx = lo; this._sonRenkSs = ss; this._renkle(); }
    const p0 = noktaUz(this.sp, this.spUz, ss), q = noktaUz(this.sp, this.spUz, Math.min(sToplam, ss + 4));
    let i = 1; while (i < this.spUz.length - 1 && this.spUz[i] < ss) i++;
    // araç şeridin ortasında değil gidiş şeridinde: iki yönlü yolda yol yarı genişliğinin yarısı kadar sağa
    const ux = q[0] - p0[0], uz = q[1] - p0[1], ul = Math.hypot(ux, uz) || 1;
    const k = this.spKay ? (this.spKay[i - 1] ?? 0) : 0;
    const p = [p0[0] - uz / ul * k, p0[1] + ux / ul * k];
    const t = this.spUz[i] > this.spUz[i - 1] ? (ss - this.spUz[i - 1]) / (this.spUz[i] - this.spUz[i - 1]) : 0;
    const y = (this.spY[i - 1] ?? 0) + ((this.spY[i] ?? 0) - (this.spY[i - 1] ?? 0)) * Math.max(0, Math.min(1, t));
    // [x, z, y, yön, eksenX, eksenZ, şerit kayması, yol genişliği]: motor GPS'in eksene dik ofsetini bu eksene göre uygular
    return [p[0], p[1], y, Math.atan2(ux, -uz), p0[0], p0[1], k, (this.spGen && this.spGen[i - 1]) || 0, this.spSerit?.[i - 1] || 0, this.spKarsi?.[i - 1] || 0];
  }

  // Araçtan ileri (m) rota noktası (rota kamera kipi)
  ileriNokta(ileri) {
    if (!this.noktalar.length) return null;
    const s = Math.min(this.uz[this.uz.length - 1], this.uz[Math.min(this.gecilenIdx, this.uz.length - 1)] + ileri);
    return noktaUz(this.noktalar, this.uz, s);
  }
  // Rota sınır kutusu (genel kip)
  sinir() {
    if (!this.noktalar.length) return null;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of this.noktalar) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; }
    return { x0, z0, x1, z1 };
  }

  // Her kare: chevron akışı (hıza orantılı, en az 2 m/sn) ve nabız
  adim(dt, hizMs) {
    this.zaman += dt;
    // 7 Ara (Serkan "animasyonlu rota ağırlaştırıyor, sade yap"): akan chevron ve panodaki akan oklar kaldırıldı
    this.donusM.opacity = 0.9;
    this._yonOklari(hizMs);
    this._duvarAdim(dt, hizMs);
    if (this.havaOk && this.havaOk.visible) {
      this.havaOk.rotation.z = Math.sin(this.zaman * 1.6) * 0.14;
      this.havaOk.position.y = (this.havaOkTaban || 0) + 4 + Math.sin(this.zaman * 2.2) * 0.3;
    }
    if (!ZC.acik) for (const o of this.oklar.children) if (o.userData.dogru) o.material.color.lerpColors(o.userData.renk, o.userData.parlak, 0.5 + 0.5 * Math.sin(this.zaman * 5));
  }

  // ---------- Dönüş okları (zemin, kıvrımlı) ----------
  _donusOklari() {
    this._donusTemizle();
    const pts = this.noktalar, uz = this.uz, n = pts.length;
    // zemine boyalı rotada kabartma beyaz dönüş oku yok (kavşakta rotanın üstünde havada duruyordu); dönüşü pano gösterir
    if (n < 3 || ZC.acik) return;
    const top = new Toplayici();
    const manevraS = this.manevralar.filter(m => DONUS_TURLERI.has(m.tur) || Math.abs(m.aci || 0) > 25).map(m => uz[m.idx]);
    for (const s of manevraS) kivrimliOk(top, pts, uz, s - 10, s + 14, 0.7, Y_DONUS_OK, this.yuk);
    // manevra olmayan keskin yön değişimleri (>25°)
    for (let i = 1; i < n - 1; i++) {
      const a = donusAcisi(pts[i - 1], pts[i], pts[i + 1]);
      if (Math.abs(a) <= 25) continue;
      if (manevraS.some(s => Math.abs(s - uz[i]) < 15)) continue;
      kivrimliOk(top, pts, uz, uz[i] - 6, uz[i] + 7, 0.45, Y_DONUS_OK - 0.05, this.yuk);
    }
    if (top.bosMu()) return;
    const mesh = new THREE.Mesh(top.geometri(() => renk('donusOk', this.gece), this.gece), this.donusM);
    mesh.renderOrder = 5; mesh.frustumCulled = false;
    this.donusGrup.add(mesh);
  }
  _donusTemizle() { for (const c of [...this.donusGrup.children]) { this.donusGrup.remove(c); c.geometry.dispose(); } this._duvarTemizle(); }

  // ---------- Dönüş duvarı (Serkan 6 Ara 2026: "araç içinden bakınca karşında duvar gibi, okla yönlendiren, turuncu") ----------
  // Her dönüşün karşısına (yaklaşma yönünde kavşağın ötesine) sürücüye dönük dik bir pano: turuncu oklar dönüş yönüne akar.
  // Yalnız dönüşe 220 m kala belirir, geçilince kaybolur; her şeyin üstünde çizilir (bina kesmez).
  _duvarKur() {
    this._duvarTemizle();
    return;   // KURAL (8 Ara, Serkan "hiçbir 3D şey bırakma"): kavşaktaki dik dönüş panosu (turuncu oklu) yok; dönüşü üst panel söyler
    const pts = this.noktalar, uz = this.uz, n = pts.length;
    if (n < 3) return;
    const son = uz[n - 1], aday = [];
    for (const m of this.manevralar) if (DONUS_TURLERI.has(m.tur) || Math.abs(m.aci || 0) > 25) aday.push(uz[m.idx]);
    for (let i = 1; i < n - 1; i++) if (Math.abs(donusAcisi(pts[i - 1], pts[i], pts[i + 1])) > 30) aday.push(uz[i]);
    aday.sort((a, b) => a - b);
    let onceki = -1e9;
    for (const sd of aday) {
      if (sd - onceki < 30 || sd < 8 || sd > son - 6) continue;
      const a = noktaUz(pts, uz, Math.max(0, sd - 14)), p = noktaUz(pts, uz, sd), c = noktaUz(pts, uz, Math.min(son, sd + 14));
      let ux = p[0] - a[0], uzz = p[1] - a[1]; const ul = Math.hypot(ux, uzz) || 1; ux /= ul; uzz /= ul;
      let ex = c[0] - p[0], ez = c[1] - p[1]; const el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el;
      const capraz = ux * ez - uzz * ex;                      // > 0: sağa dönüş
      if (Math.abs(capraz) < 0.4) continue;                   // ≈ 24°'den küçük sapma: duvar yok
      onceki = sd;
      const mat = new THREE.MeshBasicMaterial({ map: duvarDoku(), transparent: true, opacity: 0, toneMapped: false, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false });
      // 7 Ara: pano 15×3,9 m'den 8×2,1 m'ye; kavşağın ötesinde, yolun üstünde değil bina hizasında (görüşü kapatıyordu)
      const mesh = new THREE.Mesh(_duvarGeo || (_duvarGeo = new THREE.PlaneGeometry(8, 2.1)), mat);
      const x = p[0] + ux * 12, z = p[1] + uzz * 12;
      mesh.position.set(x, this.yuk(p[0], p[1]) + 2.4, z);
      mesh.rotation.y = Math.atan2(-ux, -uzz);                // yüzü yaklaşan sürücüye
      if (capraz < 0) mesh.scale.x = -1;                      // sola dönüş: oklar sola
      mesh.renderOrder = 40; mesh.frustumCulled = false; mesh.visible = false;   // etiketlerin de üstünde
      mesh.userData.s = sd;
      this.duvarGrup.add(mesh);
    }
  }
  _duvarTemizle() { if (!this.duvarGrup) { this.duvarGrup = new THREE.Group(); this.sahne.add(this.duvarGrup); } for (const c of [...this.duvarGrup.children]) { this.duvarGrup.remove(c); c.material.dispose(); } }
  _duvarAdim(dt, hizMs) {
    if (!this.duvarGrup || !this.duvarGrup.children.length) return;
    // gecilenSs yeniden örneklenmiş rota (sp) üzerindedir; duvar konumu ham rota (uz) üzerinde — oranla
    const g = (this.gecilenSs ?? 0) * (this.uz[this.uz.length - 1] / (this.spUz[this.spUz.length - 1] || 1));
    const nabiz = 0.95;   // 7 Ara: nabız yok (sade)
    for (const m of this.duvarGrup.children) {
      const d = m.userData.s - g;
      const gor = d > -4 && d < 220;
      m.visible = gor;
      if (gor) { m.material.opacity = nabiz * Math.min(1, (220 - d) / 40, (d + 4) / 8); const b = Math.max(1, Math.min(2.2, d / 50));   /* uzaktan da okunur; en çok 2,2 kat (eskiden 6 kata çıkıp yolu kapatıyordu) */ m.scale.set(Math.sign(m.scale.x) * b, b, 1); }
    }
  }

  // ---------- Manevra: KD.manevra {idx, kalanM} ----------
  manevra(m) {
    this._oklariTemizle();
    this.aktifManevra = m;
    if (this.havaOk) { this.sahne.remove(this.havaOk); this.havaOk = null; }
    if (!m || !this.noktalar.length) { this.solgunSifirla(); return; }
    const man = this.manevralar.find(q => q.idx === m.idx) || this.manevralar[m.idx];
    if (!man) { this.solgunSifirla(); return; }
    const idx = Math.max(1, Math.min(this.noktalar.length - 1, man.idx));
    const p = this.noktalar[idx], o = noktaUz(this.noktalar, this.uz, Math.max(0, this.uz[idx] - 8));
    const dx = p[0] - o[0], dz = p[1] - o[1], l = Math.hypot(dx, dz) || 1;
    const ux = dx / l, uz_ = dz / l;         // yaklaşma yönü
    const nx = uz_, nz = -ux;                // sol
    const yon = Math.atan2(ux, -uz_);
    const kalan = m.kalanM ?? 0;
    const tur = man.tur || (man.aci > 25 ? 'sag' : man.aci < -25 ? 'sol' : 'duz');

    // Havada 3D ok (300 m kala: dönüşten ÖNCE nereye gidileceği görünsün — Serkan 2 Ara)
    // KURAL (8 Ara): zemin çiziminde havada 3B ok ve yolda kabartma şerit oku YOK (yolun üstünde blok gibi duruyordu); şeridi üst panel gösterir
    if (kalan <= 300 && !ZC.acik) {
      this.havaOk = havaOkMesh(tur);
      this.havaOkTaban = this.yuk(p[0], p[1]);
      this.havaOk.position.set(p[0], this.havaOkTaban + 4, p[1]);
      this.havaOk.rotation.y = -yon;
      this.sahne.add(this.havaOk);
    }

    // Şerit okları (450 m kala)
    const seritler = man.serit;
    if (seritler && seritler.length && kalan <= 450 && !ZC.acik) {
      const gidilecek = new Set((man.gidilecek_serit || []).map(Number));
      const geri = Math.min(14, l * 0.8);
      const cx = p[0] - ux * geri, cz = p[1] - uz_ * geri;
      const nS = seritler.length;
      seritler.forEach((s, i) => {
        const y = typeof s === 'string' ? s : (s?.yon || 'duz');
        const dogru = gidilecek.size ? gidilecek.has(i) : (typeof s === 'string' ? true : !!s?.aktif);
        const ofset = ((nS - 1) / 2 - i) * 3.2;
        const ok = seritOkMesh(y, dogru, this.gece);
        ok.position.set(cx + nx * ofset, this.yuk(cx, cz) + Y_ROTA + 0.12, cz + nz * ofset);
        ok.rotation.y = -yon;
        this.oklar.add(ok);
      });
    }
    this._solgunBilgi = kalan <= 150 && tur !== 'duz' ? { J: p, inX: ux, inZ: uz_, outX: 0, outZ: 0, idx } : null;
    if (this._solgunBilgi) {
      const q = noktaUz(this.noktalar, this.uz, Math.min(this.uz[this.uz.length - 1], this.uz[idx] + 12));
      const ox = q[0] - p[0], oz = q[1] - p[1], ol = Math.hypot(ox, oz) || 1;
      this._solgunBilgi.outX = ox / ol; this._solgunBilgi.outZ = oz / ol;
    }
  }
  _oklariTemizle() { for (const c of [...this.oklar.children]) { this.oklar.remove(c); c.geometry.dispose(); c.material.dispose(); } }

  // Kavşakta rota dışı çıkışları soluklaştır: yol meshlerinin 'solgun' niteliği (tamamen geometrik)
  solgunUygula(yolMeshleri) {
    this.solgunSifirla();
    const b = this._solgunBilgi;
    if (!b) return;
    const [jx, jz] = b.J;
    for (const mesh of yolMeshleri) {
      const g = mesh.geometry;
      const bs = g.boundingSphere;
      if (bs && Math.hypot(bs.center.x - jx, bs.center.z - jz) > bs.radius + 70) continue;
      const poz = g.getAttribute('position'), sol = g.getAttribute('solgun');
      if (!sol) continue;
      let degisti = false;
      for (let i = 0; i < poz.count; i++) {
        const vx = poz.getX(i) - jx, vz = poz.getZ(i) - jz;
        const d = Math.hypot(vx, vz);
        if (d < 6 || d > 65) continue;
        const rx = vx / d, rz = vz / d;
        const cikis = rx * b.outX + rz * b.outZ, geris = -(rx * b.inX + rz * b.inZ);
        if (cikis > 0.8 || geris > 0.8) continue;
        sol.setX(i, Math.min(1, (65 - d) / 12));
        degisti = true;
      }
      if (degisti) { sol.needsUpdate = true; this.solgunMeshler.push(mesh); }
    }
  }
  solgunSifirla() {
    for (const mesh of this.solgunMeshler) {
      const sol = mesh.geometry?.getAttribute('solgun');
      if (sol) { sol.array.fill(0); sol.needsUpdate = true; }
    }
    this.solgunMeshler = [];
  }

  // Kavşak kamera görünümü için dönüş işareti: -1 sol, +1 sağ, 0 yok
  kavsakYonu() {
    const m = this.aktifManevra;
    if (!m) return 0;
    const man = this.manevralar.find(q => q.idx === m.idx) || this.manevralar[m.idx];
    if (!man) return 0;
    const t = man.tur || '';
    if (t.includes('sol')) return -1;
    if (t.includes('sag')) return 1;
    if (t === 'u') return -1;
    if (Number.isFinite(man.aci) && Math.abs(man.aci) > 25) return man.aci > 0 ? 1 : -1;
    return 0;
  }

  // ---------- Hedef ----------
  hedef(h) {
    if (this.hedefGrup) { this.sahne.remove(this.hedefGrup); this.hedefGrup = null; this.hedefTaban = null; }
    this.hedefKonum = null;
    if (!h || !Number.isFinite(h.lat)) return;
    const [x, z] = this.yerel.konum(h.lat, h.lng);
    this.hedefKonum = { x, z, lat: h.lat, lng: h.lng, ad: h.ad };
    const g = new THREE.Group();
    // 8 Ara (Serkan: "nereye gittiğimiz belli olsun"): ince bayrak yerine büyük harita iğnesi (damla + beyaz göbek), tabanında halka;
    // her karede kameraya uzaklığa göre büyür (uzaktan da seçilir), kameraya döner. Ad etiketi isletme etiketi olarak ayrıca çizilir.
    const dm = new THREE.Shape(); dm.moveTo(0, 0); dm.bezierCurveTo(-0.5, 1.6, -2.2, 2.6, -2.2, 4.4); dm.absarc(0, 4.4, 2.2, Math.PI, 0, true); dm.bezierCurveTo(2.2, 2.6, 0.5, 1.6, 0, 0);
    this.bayrakM = new THREE.MeshBasicMaterial({ color: renk('hedef', this.gece), side: THREE.DoubleSide, depthTest: false, transparent: true });
    const direk = new THREE.Mesh(new THREE.ShapeGeometry(dm, 24), this.bayrakM); direk.renderOrder = 30;
    const bayrak = new THREE.Mesh(new THREE.CircleGeometry(0.85, 24), new THREE.MeshBasicMaterial({ color: 0xFFFFFF, depthTest: false, transparent: true }));
    bayrak.position.set(0, 4.4, 0.02); bayrak.renderOrder = 31;
    const igne = new THREE.Group(); igne.add(direk, bayrak); this.hedefIgne = igne;
    const taban = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.4, 24), new THREE.MeshBasicMaterial({ color: renk('hedef', this.gece), side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
    taban.rotation.x = -Math.PI / 2; taban.position.y = Y_ROTA + 0.05;
    g.add(igne, taban);
    g.position.set(x, this.yuk(x, z), z);
    this.sahne.add(g);
    this.hedefGrup = g; this.hedefTaban = taban;
    this._hedefKenar();
    this._hedefCizgisi();
  }

  // ---------- Menzil ----------
  menzil(m) {
    if (this.menzilMesh) { this.sahne.remove(this.menzilMesh); this.menzilMesh.geometry.dispose(); this.menzilMesh = null; }
    this.menzilBilgi = null;
    if (!m || !Number.isFinite(m.km) || m.km <= 0) return;
    const [x, z] = this.yerel.konum(m.lat, m.lng);
    const r = m.km * 1000;
    this.menzilBilgi = { x, z, r };
    const g = new THREE.RingGeometry(r * 0.985, r, 128);
    this.menzilMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: renk('menzil', this.gece), transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
    this.menzilMesh.rotation.x = -Math.PI / 2;
    this.menzilMesh.position.set(x, 0.2, z);
    const ic = new THREE.Mesh(new THREE.CircleGeometry(r * 0.985, 96), new THREE.MeshBasicMaterial({ color: renk('menzil', this.gece), transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
    ic.position.z = -0.01;
    this.menzilMesh.add(ic);
    this.menzilMesh.renderOrder = 2;
    this.sahne.add(this.menzilMesh);
    this._hedefKenar();
  }

  _hedefKenar() {
    if (!this.hedefTaban) return;
    let disarida = false;
    if (this.menzilBilgi && this.hedefKonum) {
      disarida = Math.hypot(this.hedefKonum.x - this.menzilBilgi.x, this.hedefKonum.z - this.menzilBilgi.z) > this.menzilBilgi.r;
    }
    const c = disarida ? renk('hedef', this.gece) : renk('rota', this.gece);
    this.hedefTaban.material.color.set(c);
    this.hedefTaban.scale.setScalar(disarida ? 1.6 : 1);
    if (this.bayrakM) this.bayrakM.color.set(c);
  }
}

// Rota geometrisini izleyen kıvrımlı ok: s0..s1 arası şerit + uçta ok başı
function kivrimliOk(top, pts, uz, s0, s1, yariGen, y0, yuk) {
  const orn = ornekle(pts, uz, s0, s1 - 3, 1);
  if (orn.length < 2) return;
  const o = orn[Math.floor(orn.length / 2)];
  const y = y0 + (yuk ? yuk(o[0], o[1]) : 0);
  serit(top, orn, yariGen, y, 0);
  // ok başı: son yön boyunca 3,5 m, taban genişliği 2,4×yarıGen
  const a = orn[orn.length - 2], b = orn[orn.length - 1];
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
  const ux = dx / l, uz_ = dz / l, nx = uz_, nz = -ux, w = yariGen * 2.4;
  const i0 = top.tepe(b[0] + nx * w, y, b[1] + nz * w, 0);
  const i1 = top.tepe(b[0] - nx * w, y, b[1] - nz * w, 0);
  const i2 = top.tepe(b[0] + ux * 3.5, y, b[1] + uz_ * 3.5, 0);
  top.ucgen(i0, i1, i2); top.ucgen(i0, i2, i1);
}

// Şerit oku (zemin, düz): gövde + yöne çevrilmiş baş
function seritOkMesh(yon, dogru, gece) {
  const s = new THREE.Shape();
  s.moveTo(-0.3, 0); s.lineTo(0.3, 0); s.lineTo(0.3, 2.0); s.lineTo(0.9, 2.0); s.lineTo(0, 3.3); s.lineTo(-0.9, 2.0); s.lineTo(-0.3, 2.0); s.closePath();
  const bas = new THREE.ShapeGeometry(s); bas.rotateX(-Math.PI / 2);
  const aci = yonAcisi(yon);
  bas.rotateY(aci);
  const govde = new THREE.Shape(); govde.moveTo(-0.3, -1.2); govde.lineTo(0.3, -1.2); govde.lineTo(0.3, 0.3); govde.lineTo(-0.3, 0.3); govde.closePath();
  const gg = new THREE.ShapeGeometry(govde); gg.rotateX(-Math.PI / 2);
  const poz = [...gg.getAttribute('position').array, ...bas.getAttribute('position').array];
  const ind = [...gg.getIndex().array, ...Array.from(bas.getIndex().array, i => i + gg.getAttribute('position').count)];
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(poz, 3));
  out.setIndex(ind);
  gg.dispose(); bas.dispose();
  const r = new THREE.Color(dogru ? renk('seritDogru', gece) : renk('seritYanlis', gece));
  const m = new THREE.MeshBasicMaterial({ color: r.clone(), side: THREE.DoubleSide, transparent: true, opacity: dogru ? 1 : 0.55 });
  const mesh = new THREE.Mesh(out, m);
  mesh.userData.dogru = dogru; mesh.userData.renk = r; mesh.userData.parlak = r.clone().lerp(new THREE.Color(0xFFFFFF), 0.45);
  mesh.renderOrder = 4;
  return mesh;
}

function yonAcisi(yon) {
  switch (yon) {
    case 'sol': case 'keskin_sol': case 'donel_sol': return Math.PI / 2;
    case 'sag': case 'keskin_sag': case 'donel_sag': return -Math.PI / 2;
    case 'u': return Math.PI;
    case 'hafif_sol': return Math.PI / 4;
    case 'hafif_sag': return -Math.PI / 4;
    default: return 0;
  }
}

// Havada 3D manevra oku: ekstrüde gövde + dönüş kolu + baş (model ileri = -z)
function havaOkMesh(tur) {
  const grup = new THREE.Group();
  const m = new THREE.MeshLambertMaterial({ color: 0x2F80ED, emissive: 0x1B4FA0, emissiveIntensity: 0.6 });
  const kalin = 0.5, en = 1.1;
  const govde = new THREE.Mesh(new THREE.BoxGeometry(en, kalin, 5), m); govde.position.z = 0;
  grup.add(govde);
  const aci = yonAcisi(tur);
  const bas = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-1.6, 0), new THREE.Vector2(1.6, 0), new THREE.Vector2(0, 2.6)]), { depth: kalin, bevelEnabled: false }), m);
  bas.geometry.rotateX(-Math.PI / 2); // +y → -z ileri; derinlik y'ye
  bas.geometry.translate(0, -kalin / 2, 0);
  if (aci === 0) {
    bas.position.set(0, 0, -2.5);
  } else {
    // kol: gövde ucundan dönüş yönüne 2,5 m
    const kol = new THREE.Mesh(new THREE.BoxGeometry(en, kalin, 2.5), m);
    kol.position.set(0, 0, -2.5); kol.rotation.y = aci; kol.translateZ(-1.25 + en / 2);
    grup.add(kol);
    bas.position.copy(kol.position); bas.rotation.y = aci; bas.translateZ(-1.25 - en / 2 + 0.3);
  }
  grup.add(bas);
  grup.scale.setScalar(1.6);
  grup.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return grup;
}

// Dönüş duvarı dokusu: saydam turuncu zemin üstünde sağa bakan üç parlak turuncu ok; yatayda yinelenir (akış için)
let _duvarDoku = null, _duvarGeo = null;
function duvarDoku() {
  if (_duvarDoku) return _duvarDoku;
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(255, 128, 0, 0.62)'; x.fillRect(0, 0, 256, 256);
  x.fillStyle = 'rgba(255, 196, 120, 0.95)'; x.fillRect(0, 0, 256, 10); x.fillRect(0, 246, 256, 10);
  x.lineJoin = 'miter'; x.lineCap = 'butt';
  const ok = (renk, kal) => { x.strokeStyle = renk; x.lineWidth = kal; x.beginPath(); x.moveTo(70, 44); x.lineTo(176, 128); x.lineTo(70, 212); x.stroke(); };
  ok('#FFFFFF', 64); ok('#FF6A00', 40);
  _duvarDoku = new THREE.CanvasTexture(c);
  _duvarDoku.colorSpace = THREE.SRGBColorSpace; _duvarDoku.wrapS = THREE.RepeatWrapping; _duvarDoku.repeat.set(3.8, 1); _duvarDoku.anisotropy = 4;
  return _duvarDoku;
}
