import { cizgiKurali } from './ulke.js';
// Yollar (Google/liberty görünümü): transportation katmanının TÜM sınıfları; kenar çizgili (casing) dolgu, sınıfa göre
// milimetrik katmanlama (z-savaşı yok), karo sınırında kırpma (dikişsiz; kenarda uç kapağı çizilmez), uçlarda yuvarlak
// kapak, köprü (yükseltili + ayak) / tünel (yarı saydam), araziye oturma (≤20 m alt bölme + yükseklik örnekleme).
// Ayrıca yol dizini (ad/sınıf/çizgi) döner: yol adları ve yaya geçidi yönü için.
import * as THREE from 'three';
import { Toplayici, temizle, gonyeler, ofsetle, daire, renkYaz, cizgiKirp, kenarBol } from './geom.js';
import { renk } from './renk.js';
import { ZC } from './zemincizim.js';
import { yolDokusuEkle, kameraYakiniGizle } from './doku.js';

import { SINIF, BORDUR, yolGenisligi, yolSinifi, yonSeritleri } from './yolsinif.js';
import { binaSaydam } from './bina.js';
export { BORDUR, yolGenisligi };
const ROLLER = ['otoyol', 'anayol', 'ikincil', 'sokak', 'servis', 'patika', 'rayli', 'tunel', 'otoyolKenar', 'anayolKenar', 'yolKenar', 'seritCizgi', 'kopruAyak', 'refuj', 'refujKenar', 'ortaCizgi', 'cali', 'toprak', 'stabilize', 'otoyolBanket'];
// Kaplama (OSM surface; OpenFreeMap'te yalnız paved/unpaved): toprak / stabilize / asfalt. track sınıfı etiketsizse toprak.
const TOPRAK = new Set(['dirt', 'earth', 'ground', 'mud', 'sand', 'grass', 'unpaved']), STABILIZE = new Set(['gravel', 'fine_gravel', 'compacted', 'pebblestone', 'rock']);
function kaplama(p, sinif) {
  const s = p.surface;
  if (s && STABILIZE.has(s)) return 'stabilize';
  if (s && TOPRAK.has(s)) return 'toprak';
  if (sinif === 'track' && (!s || s === 'unpaved')) return p.tracktype === 'grade1' || p.tracktype === 'grade2' ? 'stabilize' : 'toprak';
  return null;
}
const rolNo = (ad) => ROLLER.indexOf(ad);
const ROL_RENK = (rol, gece) => renk(ROLLER[rol] || 'sokak', gece);
const ZEBRA = false;   // 8 Ara: yaya geçidi zebraları kapalı (yanlış yerde, tırtıklı görünüyordu)
export const Y_YOL = 0.10;   // zeminden
const KOPRU_YUK = 2.6;

/**
 * @param ozellikler transportation özellikleri (karo koordinatı)
 * @param donustur (px,py) → [x,z]
 * @param extent karo genişliği (4096)
 * @param yuk (x,z) → arazi yüksekliği
 * @param seviye 'yakin' (tam) | 'orta' (orta çizgi yok) | 'uzak' (yalnız motorway/trunk/primary, kenar yok)
 * @returns {mesh, tunel, dizin}
 */
// Senkron sarmalayıcı (eski çağrılar için)
export function yolInsa(...a) { const g = yolInsaAdim(...a); let r; while (!(r = g.next()).done); return r.value; }

// Zaman dilimli yol inşası (1 Ara 2026, telefon hızı): yoğun z14 karoda tek seferde 100–300 ms sürüp kareyi donduruyordu.
// ~4 ms'de bir yield → karo iş kuyruğu kalan işi sonraki karelere yayar. Sonuç generator'ın dönüş değeri.
export function* yolInsaAdim(ozellikler, donustur, extent, yuk, gece, seviye = 'yakin', komsuUclar = [], gecitler = null, kopruIpucu = null) {
  const top = new Toplayici(), tun = new Toplayici(), ken = new Toplayici(), bit = new Toplayici();   // bit: refüj bitkileri (ayrı malzeme: kameraya yakını gizlenir)   // ken: kenar çizgileri (ayrı katman)
  const kaydir = (p) => { let en = null, ed = 1.5; for (const q of komsuUclar) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < ed) { ed = d; en = q; } } return en ? [en[0], en[1]] : p; };
  const dizin = [];
  const cop = new Toplayici();   // zemin çizimi açıkken zemindeki yolların 3D parçaları buraya gider (kullanılmaz)
  const cizgiIsleri = [];
  const bordurIsleri = [];
  const ayakIsleri = [];   // köprü ayakları (döngü sonunda, alttaki yollar bilinince)
  const zincir = zincirle(ozellikler);
  const katli = katliYollar(zincir, donustur, yuk, kopruIpucu);   // üst geçit yükseklikleri + yaklaşma rampaları (1 Ara 2026)
  // viraj yuvarlamada sabit kalacak noktalar: yol uçları ve iki ayrı yolun ortak noktası (kavşak) — yollar birbirinden kopmasın
  const korunan = new Set();
  {
    const sayac = new Map();
    for (const oz of zincir) {
      if (oz.tur !== 2) continue;
      const gor = new Set();
      for (const c of oz.geometri) {
        if (c.length < 2) continue;
        korunan.add(yKey(donustur(c[0][0], c[0][1]))); korunan.add(yKey(donustur(c[c.length - 1][0], c[c.length - 1][1])));
        for (const q of c) { const k = q[0] + ',' + q[1]; if (gor.has(k)) continue; gor.add(k); sayac.set(k, (sayac.get(k) || 0) + 1); }
      }
    }
    for (const [k, n] of sayac) if (n > 1) { const [x, y] = k.split(',').map(Number); korunan.add(yKey(donustur(x, y))); }
  }
  // Alt geçit (Serkan 6 Ara 2026: "alt geçitler 3D olsun"): kısa tünel olarak işaretli taşıt yolu (≤ 350 m) zeminin altına
  // 5 m iner; uçlarına bağlanan yollar 80 m'lik rampayla iner (arazi bu yolların koridorunda oyulur → çukur kendiliğinden
  // oluşur, zemine çizilen yol çukurun içine serilir). Çukurun üstünden geçen yollara zemin hizasında 3D tabliye kurulur.
  const ALT_D = 5.0, ALT_R = 80;
  const altG = { hatlar: [], inen: new Set(), tunel: new Set() };
  // KAPALI (Serkan 6 Ara 2026, Konak İskele: "sürekli hata yapacaksan yapma"): alt geçit çukuru ve üst tabliye kurulmaz;
  // tünel işaretli yol haritadaki gibi zeminde soluk iz olarak kalır.
  const ALT_GECIT = false;
  if (ALT_GECIT && seviye === 'yakin') {
    const yolMu = (o) => o.tur === 2 && yolSinifi(o.ozellikler) && !['rail', 'transit', 'path', 'pedestrian'].includes(o.ozellikler.class);
    const uc = new Map();   // "x,y" (karo pikseli) → alt geçit hattı
    // Yalnız GERÇEK alt geçit çukur olarak açılır (Serkan 6 Ara, Konak İskele: meydanın altından geçen üstü kapalı tünel açık
    // çukur gibi çizilmiş, üstündeki yaya yolları ve binalar havada kalmıştı): uç uca tünel zinciri toplam ≤ 150 m VE üstünden
    // bir taşıt yolu geçiyor. Üstü meydan/bina/park olan kapalı tünel haritadaki gibi kalır (yüzey bozulmaz, tünel izi soluk).
    const aday = [], ucSay = new Map();
    for (const o of zincir) {
      if (!yolMu(o) || o.ozellikler.brunnel !== 'tunnel') continue;
      for (const c of o.geometri) {
        if (c.length < 2) continue;
        const m = c.map((q) => donustur(q[0], q[1]));
        let L = 0; for (let i = 1; i < m.length; i++) L += Math.hypot(m[i][0] - m[i - 1][0], m[i][1] - m[i - 1][1]);
        const h = { m, px: c, L, o, k: [c[0][0] + ',' + c[0][1], c[c.length - 1][0] + ',' + c[c.length - 1][1]] };
        aday.push(h); for (const k of h.k) { if (!ucSay.has(k)) ucSay.set(k, []); ucSay.get(k).push(h); }
      }
    }
    const gorulen = new Set();
    for (const h0 of aday) {
      if (gorulen.has(h0)) continue;
      const grup = [], yigin = [h0]; gorulen.add(h0);
      while (yigin.length) { const h = yigin.pop(); grup.push(h); for (const k of h.k) for (const d of ucSay.get(k)) if (!gorulen.has(d)) { gorulen.add(d); yigin.push(d); } }
      const top = grup.reduce((t, h) => t + h.L, 0);
      if (top < 8 || top > 150) continue;
      let ustYol = false;
      for (const o of zincir) {
        if (ustYol) break;
        if (!yolMu(o) || o.ozellikler.brunnel === 'tunnel' || ['service', 'track'].includes(o.ozellikler.class)) continue;
        for (const c of o.geometri) { if (ustYol) break; if (c.length < 2) continue;
          const m = c.map((q) => donustur(q[0], q[1]));
          for (const h of grup) { if (ustYol) break; for (let i = 1; i < m.length && !ustYol; i++) for (let j = 1; j < h.m.length && !ustYol; j++) ustYol = kesisir(m[i - 1], m[i], h.m[j - 1], h.m[j]); } }
      }
      if (!ustYol) continue;
      for (const h of grup) { altG.hatlar.push(h); altG.tunel.add(h.o); altG.inen.add(h.o); for (const k of h.k) uc.set(k, h); }
    }
    if (altG.hatlar.length) for (const o of zincir) {
      if (!yolMu(o) || altG.tunel.has(o) || o.ozellikler.brunnel) continue;
      if (o.geometri.some((c) => c.length > 1 && (uc.has(c[0][0] + ',' + c[0][1]) || uc.has(c[c.length - 1][0] + ',' + c[c.length - 1][1])))) altG.inen.add(o);
    }
  }
  // noktanın alt geçit hatlarına uzaklığına göre iniş (m): hat üstünde tam derinlik, ALT_R ötede 0 (yumuşak)
  const altInis = (x, z) => {
    let ed = ALT_R;
    for (const h of altG.hatlar) for (let i = 1; i < h.m.length; i++) {
      const a = h.m[i - 1], b = h.m[i], vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / l2));
      const d = Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t); if (d < ed) ed = d;
    }
    const k = 1 - ed / ALT_R; return ed >= ALT_R ? 0 : ALT_D * k * k * (3 - 2 * k);
  };
  yield;
  let dilim = performance.now();
  for (const oz of zincir) {
    if (performance.now() - dilim > 4) { yield; dilim = performance.now(); }
    if (oz.tur !== 2) continue;
    const p = oz.ozellikler;
    const sinif = yolSinifi(p);
    if (!sinif) continue;
    // KURAL (8 Ara, Serkan "yaya şeritlerini kaldır, hatalı; tırtıklı tırtıklı şeyler var"): yaya yolu/kaldırım/merdiven ('path')
    // HİÇ çizilmez ve dizine girmez; yaya geçidi zebraları da yok. Yaya caddesi/meydan ('pedestrian') kalır.
    if (sinif === 'path') continue;
    // KURAL (8 Ara, Serkan "tırtıklı tırtıklı şeyler"): yer altındaki raylı hat (metro, füniküler, tüneldeki tren/tramvay) ÇİZİLMEZ;
    // traversleri sokağın üstünde merdiven gibi görünüyordu (Tarlabaşı M2, Tünel). Yüzeydeki tren/tramvay rayı kalır.
    if ((sinif === 'rail' || sinif === 'transit') && (p.brunnel === 'tunnel' || p.subclass === 'subway' || p.subclass === 'funicular' || +p.layer < 0)) continue;
    if (p.footway === 'crossing' && sinif === 'pedestrian') continue;   // yaya geçidi yolu asfalta çizilmez; zebra çizilir
    const insaat = /_construction$/.test(p.class);
    if (seviye === 'uzak' && !(sinif === 'motorway' || sinif === 'trunk' || sinif === 'primary')) continue;
    const tanim = SINIF[sinif] || SINIF.minor;
    const [dolguAd0, kenarAd0, , , , katman] = tanim;
    const kap = (sinif === 'path' || sinif === 'pedestrian' || sinif === 'rail' || sinif === 'transit') ? null : kaplama(p, sinif);
    const dolguAd = kap || dolguAd0;
    const kenarAd = seviye === 'uzak' || kap ? null : kenarAd0;   // kaplamasız yolda bordür/banket çizgisi yok
    const genislikT = yolGenisligi(sinif, p);
    // döner kavşak halkası (kapalı küçük halka, tek yön): 1 şerit 3,5 m
    const halkaMi = (c) => c.length > 3 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1] && (() => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const q of c) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; } return Math.max(x1 - x0, y1 - y0) < 180; })();
    const altGecit = altG.tunel.has(oz);
    const tunel = p.brunnel === 'tunnel' && !altGecit;
    const kopru = p.brunnel === 'bridge';
    const katmanNo = Number.isFinite(+p.layer) ? +p.layer : 0;
    const genislik = insaat ? Math.max(2, genislikT * 0.5) : genislikT;
    const hedefTop = tunel ? tun : top;
    const dolguRol = rolNo(tunel ? 'tunel' : dolguAd);
    const kenarRol = kenarAd ? rolNo(kenarAd) : -1;
    const kopruYuk = kopru ? KOPRU_YUK + Math.max(0, katmanNo) * 1.5 : 0;
    const yTaban = Y_YOL + katman * 0.01 + Math.max(0, katmanNo) * 0.03   // sınıf başına 1 cm: kavşakta üst sınıf net üstte - (tunel ? 0.05 : 0) - (seviye === 'yakin' ? 0 : seviye === 'orta' ? 0.02 : 0.04);

    for (const cizgi of oz.geometri) {
      // OpenFreeMap döner kavşak halkasında oneway taşımıyor (Dalaman 30 Kas): kapalı, küçük (<~105 m), taşıt yolu halkası yeter
      const donerKavsak = halkaMi(cizgi) && sinif !== 'path' && sinif !== 'pedestrian' && sinif !== 'track';
      // döner kavşak halkası karo sınırında BÖLÜNMEZ (2 Ara: bölünen halkada orta ada çizilmiyor, iki yarı farklı biçimde
      // yuvarlanıyordu): halkanın tamamı, merkezinin düştüğü karoda çizilir; öteki karo bu halkayı atlar
      let parcalar;
      if (donerKavsak) {
        let mx = 0, my = 0; for (let i = 0; i < cizgi.length - 1; i++) { mx += cizgi[i][0]; my += cizgi[i][1]; } mx /= cizgi.length - 1; my /= cizgi.length - 1;
        const sahip = mx >= 0 && mx < extent && my >= 0 && my < extent;
        parcalar = sahip ? [{ pts: cizgi, basKenar: false, sonKenar: false }] : [];
        if (!sahip) {
          // komşu karo halkayı çizmez ama DİZİNE koyar: refüj dolgusu, çizgi ve bordür halkanın yüzeyine taşmasın
          const hp = temizle(cizgi.map(c => donustur(c[0], c[1])));
          if (hp.length > 3) { const o2 = halkaOlcu(hp), hy = hp.map(q => yukYumusak(yuk, q[0], q[1]) + yTaban); dizin.push({ doner: true, hayalet: true, pts: hp, ham: hp, hamOrj: hp, ys: hy, zy: null, sinif, ad: p.name || p.ref || null, yariGen: Math.max(4.5, Math.min(Number.isFinite(parseInt(p.lanes, 10)) ? Math.min(4, parseInt(p.lanes, 10)) * 3.5 : 7, o2.r * 0.9)) / 2, oneway: 1, kopru: false, tunel: false }); }
        }
      } else parcalar = cizgiKirp(cizgi, extent);
      // KURAL (8 Ara, Serkan "üst üste iki yol çizmişsin, araç çöküyor"): köprüye bağlanan uzun yol parçasının yalnız köprüye yakın
      // ucu yükselir. Eskiden parçanın TAMAMI 3D kuruluyordu: yerdeki kısmı hem zemine boyanıyor hem de 3D kopyası (yumuşatılmış
      // arazi yüksekliğinde) üstünde duruyordu; araç zemindekini izleyip 3D kopyanın içinde kalıyordu. Parça, yükselen kısım
      // (rampa ≥ 0,5 m + bir komşu köşe) ve yerdeki kısımlar olarak bölünür; bölme köşesi iki parçada ortaktır (dikiş yok).
      const ksR = !kopru && !tunel && !donerKavsak ? katli.kaynak.get(oz) : null;
      if (ksR) {
        const bol = [];
        for (const parca of parcalar) {
          const c = parca.pts, n = c.length;
          const yuk5 = c.map((q) => rampaYuksekligi(donustur(q[0], q[1]), ksR) >= 0.5);
          const ic = yuk5.map((v, i) => v || (i > 0 && yuk5[i - 1]) || (i < n - 1 && yuk5[i + 1]));
          if (ic.every(Boolean) || !ic.some(Boolean)) { bol.push(parca); continue; }
          const kosu = []; let bas = 0;
          for (let i = 1; i <= n; i++) if (i === n || ic[i] !== ic[bas]) { kosu.push([bas, i - 1, ic[bas]]); bas = i; }
          // yükselen koşular olduğu gibi; yerdeki koşu komşu yükselen koşuların uç köşelerini paylaşır
          for (let k = 0; k < kosu.length; k++) {
            let [a0, a1, yukari] = kosu[k];
            if (!yukari) { if (k > 0) a0 -= 1; if (k < kosu.length - 1) a1 += 1; }
            if (a1 - a0 < 1) continue;
            bol.push({ pts: c.slice(a0, a1 + 1), basKenar: a0 === 0 && parca.basKenar, sonKenar: a1 === n - 1 && parca.sonKenar });
          }
        }
        parcalar = bol;
      }
      for (const parca of parcalar) {
        const ham0 = temizle(parca.pts.map(c => donustur(c[0], c[1])));
        if (ham0.length < 2) continue;
        // Yumuşak eğri (Serkan 30 Kas "köşeli döner kavşak"): OSM seyrek noktalı eğrilerde (döner kavşak, viraj)
        // açısı ≤70° ve komşu parçaları ≤35 m olan iç köşeler Chaikin ile yuvarlanır; uçlar ve keskin gerçek köşeler korunur.
        // döner kavşak: OSM halkası (8–16 nokta) yerine gerçek daire — merkez = ağırlık merkezi, yarıçap = ortalama uzaklık
        // 2 Ara 2026 (Serkan: "döner kavşakları doğru çizmiyor"): halka artık GERÇEK biçiminde (oval/damla kavşak daireye
        // zorlanmaz; yalnız zaten daireye çok yakınsa tam daire) ve gerçek genişliğinde (eskiden hep 3,5 m tek şerit).
        const hKapali = ham0.length > 4 && Math.hypot(ham0[0][0] - ham0[ham0.length - 1][0], ham0[0][1] - ham0[ham0.length - 1][1]) < 0.5;
        const ho = donerKavsak && ham0.length > 4 ? halkaOlcu(ham0) : null;
        const vR = VIRAJ_R[sinif] ?? 40;
        const ham = ho ? (hKapali ? (ho.sapma < 0.06 ? daireHalka(ham0) : chaikinKapali(ham0)) : yumusat(ham0, false, 25, korunan)) : chaikinAcik(yumusat(yumusat(ham0, cizgi.length > 2 && cizgi[0][0] === cizgi[cizgi.length - 1][0] && cizgi[0][1] === cizgi[cizgi.length - 1][1], vR, korunan), false, vR, korunan), korunan);
        if (parca.basKenar) ham[0] = kaydir(ham[0]);
        if (parca.sonKenar) ham[ham.length - 1] = kaydir(ham[ham.length - 1]);
        const pts = kenarBol(ham, 20);
        const g = gonyeler(pts);
        // Katlı yol (Serkan 1 Ara "üst köprüler, üst geçitler, çok katlı kavşaklar"): üst geçit gerçek yüksekliğinde (kat × 6,8 m),
        // tabliye iki ucu arasında düz (vadiyi izlemez); yaklaşma yolları ~%6 eğimle yükselir (katliYollar ön hesabı)
        let rampa = null;
        const uz = [0]; for (let i = 1; i < pts.length; i++) uz.push(uz[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const Ltop = uz[uz.length - 1] || 1;
        if (kopru) {
          const H = katli.kopruH.get(oz) || 0;
          // uçlar bağlanan yolla aynı (konuma göre yumuşatılmış) yükseklikte; arada tabliye düz, araziye gömülmez
          const y0 = yukYumusak(yuk, pts[0][0], pts[0][1]), y1 = yukYumusak(yuk, pts[pts.length - 1][0], pts[pts.length - 1][1]);
          const son = pts.length - 1;
          rampa = pts.map((q, i) => { const duz = y0 + (y1 - y0) * uz[i] / Ltop, fark = duz - yuk(q[0], q[1]); return (i === 0 || i === son ? fark : Math.max(0, fark)) + H; });
        } else if (!tunel && katli.kaynak.has(oz)) {
          const ks = katli.kaynak.get(oz);
          rampa = pts.map(q => rampaYuksekligi(q, ks));
          /* 6 Ara: döner kavşak halkası yaklaşma rampası olmaz; 0,6 m'yi aşmayan 'rampa' zemindir (zemine çizilir, 3B kopya üst üste binmez) */
          // alt geçiş: rampalı kol başka köprünün altından geçiyorsa geçişte tabliyenin 5 m altında kalır (yumuşak geçiş, 60 m)
          const ag = katli.altNokta.get(oz);
          if (ag) for (const gp of ag) {
            if (!(gp.H > 0)) continue;
            const gm = donustur(gp[0], gp[1]), tavan = Math.max(0, gp.H - 5);
            for (let i = 0; i < pts.length; i++) {
              const d = Math.hypot(pts[i][0] - gm[0], pts[i][1] - gm[1]); if (d >= 60 || rampa[i] <= tavan) continue;
              const w = yumus(1 - d / 60); rampa[i] = rampa[i] * (1 - w) + tavan * w;
            }
          }
          if (donerKavsak || rampa.every(v => v < 0.6)) rampa = null;
        }
        // Alt geçit düzlemesi (2 Ara 2026): yükseklik verisi (DEM) üst geçidin dolgusunu arazi sayar → altından geçen yol o
        // "tümseğe" tırmanıp basamak yapıyor, arazi yolu örtüyordu (Isparta D685). Köprünün altından geçen yol, geçiş noktasının
        // 130 m öncesi ile sonrası arasında DÜZ tutulur (gerçek alt geçit gibi); arazi de bu düz profile oyulur.
        // Zemin yumuşatma (2 Ara 2026): yol, yükseklik verisindeki gürültüyü (20 m'de 1–2 m çukur/tümsek) aynen izleyince
        // 30 m aralıklı arazi ağı o çukuru temsil edemiyor, arazi üçgeni yolun ÜSTÜNDEN geçiyordu ("yol kopuk").
        // Yumuşatma KONUMA göredir (her nokta, çevresindeki 40 m'lik 9 noktalı arazi ortalamasını alır), yol boyunca değil:
        // aynı noktadan geçen bütün yollar aynı yüksekliği alır → kavşakta yollar altlı üstlü kalmaz (ilk sürümde yol boyunca
        // kayan ortalama, birleşen yolları farklı yükseklikte bırakıyordu — Serkan, 0.2.4).
        let duz = null;
        if (!kopru && !tunel) duz = pts.map(q => yukYumusak(yuk, q[0], q[1]));
        if (duz && altG.inen.has(oz)) for (let i = 0; i < pts.length; i++) duz[i] -= altInis(pts[i][0], pts[i][1]);
        const gecisler = !kopru && !tunel ? katli.altNokta.get(oz) : null;
        if (gecisler) {
          if (!duz) duz = pts.map(q => yuk(q[0], q[1]));
          const yS = (sx) => { let i = 1; while (i < uz.length - 1 && uz[i] < sx) i++; const t = uz[i] > uz[i - 1] ? Math.max(0, Math.min(1, (sx - uz[i - 1]) / (uz[i] - uz[i - 1]))) : 0; return duz[i - 1] + (duz[i] - duz[i - 1]) * t; };
          for (const gp of gecisler) {
            const gm = donustur(gp[0], gp[1]);
            let en = -1, ed = 30; for (let i = 0; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - gm[0], pts[i][1] - gm[1]); if (d < ed) { ed = d; en = i; } }
            if (en < 0) continue;
            const s0 = Math.max(0, uz[en] - 130), s1 = Math.min(Ltop, uz[en] + 130); if (s1 - s0 < 5) continue;
            const y0 = yS(s0), y1 = yS(s1);
            for (let i = 0; i < pts.length; i++) if (uz[i] > s0 && uz[i] < s1) duz[i] = y0 + (y1 - y0) * (uz[i] - s0) / (s1 - s0);
          }
        }
        const ys = pts.map((q, i) => (duz ? duz[i] : yuk(q[0], q[1])) + yTaban + (rampa ? rampa[i] : 0));
        // döner kavşak halkası: şerit kaydı varsa o, yoksa 2 şerit (7 m); küçük halkada yarıçapa göre sınırlı
        const halkaGen = Number.isFinite(parseInt(p.lanes, 10)) ? Math.min(4, parseInt(p.lanes, 10)) * 3.5 : 7;
        const yariGen = (ho ? Math.max(4.5, Math.min(halkaGen, ho.r * 0.9)) : donerKavsak ? 4.5 : genislik) / 2;
        const kapali = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
        // Zemin çizimi (zemincizim.js): zemine değen yol 3D kurulmaz (dokuya çizilir); yalnız köprü, rampa, tünel 3D kalır
        const zcDuz = ZC.acik && seviye === 'yakin' && !kopru && !tunel && !rampa;
        const kenC = zcDuz ? cop : ken, dolC = zcDuz ? cop : hedefTop;
        // kenar (casing): TÜM sınıflar için tek alt katman (dolguların altında → kavşakta koyu dikiş olmaz)
        const kenarY = (y) => y - yTaban + Y_YOL - 0.02;
        if (kenarRol >= 0 && !tunel) {
          seritY(kenC, pts, ys.map(kenarY), yariGen + BORDUR, kenarRol, g);
          if (!kapali && !kopru && !parca.basKenar) daireY(kenC, pts[0], kenarY(ys[0]), yariGen + BORDUR, kenarRol);
          if (!kapali && !kopru && !parca.sonKenar) daireY(kenC, pts[pts.length - 1], kenarY(ys[ys.length - 1]), yariGen + BORDUR, kenarRol);
        }
        seritY(dolC, pts, ys, yariGen, dolguRol, g);
        // 1 Ara 2026: ana yollarda kabartma bordür (12 cm) — şerit düzeyi navigasyon görünümündeki beyaz kenar bariyeri
        if (!zcDuz && seviye === 'yakin' && !tunel && !kopru && !donerKavsak && (sinif === 'motorway' || sinif === 'trunk' || sinif === 'primary' || sinif === 'secondary')) bordurIsleri.push({ pts, ys, yariGen, dizinIdx: dizin.length, kopru });   // döngü sonunda, kavşaklar bilinince
        if (!kapali && !kopru && !parca.basKenar) daireY(dolC, pts[0], ys[0], yariGen, dolguRol);   // köprü ucu bağlanan yola biner: kapak yok
        if (!kapali && !kopru && !parca.sonKenar) daireY(dolC, pts[pts.length - 1], ys[ys.length - 1], yariGen, dolguRol);
        // döner kavşak orta adası: kapalı halkanın iç kenarına kadar yeşil ada (0,15 m) + bordür
        if (donerKavsak && kapali && !tunel && seviye !== 'uzak' && !zcDuz) ortaAda(top, pts, ys, yariGen);
        // raylı: traversler
        if (dolguAd === 'rayli') kesikliY(dolC, pts, ys, g, 0, 0.5, yariGen + 0.3, rolNo('yolKenar'), 0.4, 1.6);
        // yol çizgileri döngü sonunda (kavşak noktaları bilinince) çizilir → cizgiIsleri
        if (!zcDuz && seviye === 'yakin' && !tunel && !kap && dolguAd !== 'rayli' && dolguAd !== 'patika' && sinif !== 'service' && sinif !== 'track' && yariGen >= 2.2)
          cizgiIsleri.push({ dizinIdx: dizin.length, kopru, p, hedefTop, pts, ys, g, sinif, yariGen, tekYon: p.oneway === 1 || p.oneway === -1 || donerKavsak, ters: p.oneway === -1, donerKavsak });
        // köprü ayakları
        // 8 Ara (Serkan "köprü bacakları yollarda"): ayaklar bütün yollar kurulduktan sonra dikilir; altındaki yolun üstüne düşen atlanır
        if (kopru) ayakIsleri.push({ top, pts, ys, yariGen, dizinIdx: dizin.length });
        // köprü korkuluğu + tabliye yanı; yükselen rampada zemine inen dolgu duvarı
        if ((kopru || rampa) && seviye !== 'uzak') kopruYanlari(top, pts, ys, g, yariGen, rampa, kopru, yuk);
        // zy: yolun oturduğu zemin profili (arazi oyma için; rampa/köprü bölümü NaN)
        // zy: yolun altındaki ZEMİN profili (rampalı bölümde yol yüzeyi − rampa). Rampada da arazi merkez hattı zeminine
        // eşitlenir → yanlardaki doğal tümsek alçak rampanın üstüne çıkamaz (2 Ara 2026; eskiden rampada oyma yoktu). Köprüde NaN.
        // alt geçidin üstünden geçen yol: kesişme noktasının iki yanında 45 m'lik zemin hizası 3D tabliye + korkuluk
        if (altG.hatlar.length && !altG.inen.has(oz) && !kopru && !tunel && seviye === 'yakin') {
          for (const h of altG.hatlar) for (let i = 1; i < pts.length; i++) {
            let kes = false; for (let j = 1; j < h.m.length && !kes; j++) kes = kesisir(pts[i - 1], pts[i], h.m[j - 1], h.m[j]);
            if (!kes) continue;
            const mx = (pts[i - 1][0] + pts[i][0]) / 2, mz = (pts[i - 1][1] + pts[i][1]) / 2;
            // tabliye yalnız çukurun ÜSTÜNDE (iniş > 0,4 m olan kesim): zemin hizasındaki bölümde yol zaten zeminde, korkuluk/yan duvar olmaz
            const tp = [], ty = [];
            for (let k = 1; k < pts.length; k++) {
              const a = pts[k - 1], b = pts[k], uz = Math.hypot(b[0] - a[0], b[1] - a[1]), ad = Math.max(1, Math.ceil(uz / 4));
              for (let q = (k === 1 ? 0 : 1); q <= ad; q++) {
                const t = q / ad, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
                if (Math.hypot(x - mx, z - mz) > 40 || altInis(x, z) < 0.4) continue;
                tp.push([x, z]); ty.push(ys[k - 1] + (ys[k] - ys[k - 1]) * t + 0.04);
              }
            }
            if (tp.length >= 2) {
              const tg = gonyeler(tp);
              seritY(top, tp, ty, yariGen + BORDUR, rolNo(kenarAd || 'yolKenar'), tg);
              seritY(top, tp, ty.map((v) => v + 0.02), yariGen, dolguRol, tg);
              kopruYanlari(top, tp, ty, tg, yariGen, null, true, yuk);
            }
            break;
          }
        }
        const zy = ys.map((y, i) => kopru ? NaN : y - yTaban - (rampa ? rampa[i] : 0));
        const ys2 = yonSeritleri(sinif, p);
        dizin.push({ seritIleri: ys2.ileri, seritGeri: ys2.geri, seritKesin: ys2.kesin, dar: !!ys2.dar, dolgu: dolguAd, kenar: kenarAd, kap: !!kap, rampa, doner: donerKavsak, rampa1: p.ramp === 1, kopruH: kopru ? (katli.kopruH.get(oz) || 0) : 0, pts, ham, hamOrj: ham0, ys, zy, sinif, ad: p.name || p.ref || null, yariGen, oneway: p.oneway, kopru, tunel, basKenar: parca.basKenar, sonKenar: parca.sonKenar });
      }
    }
  }
  for (const a of ayakIsleri) kopruAyaklari(a.top, a.pts, a.ys, a.yariGen, yuk, (x, z, yUst, r) => altindaYol(dizin, x, z, yUst, r, a.dizinIdx));
  yield;
  // refüj açıklığı göbekleri (bölünmüş yolda karşıya geçiş/U dönüşü): asfalt açıklık + oval ada; refüj dolgusu oraya girmez
  const gobekler = seviye === 'yakin' ? gobekBul(dizin) : [];
  for (const g of gobekler) gobekCiz(top, g);
  if (seviye === 'yakin') yield* refujDoldur(top, dizin, yuk, bit, gobekler);   // orta halkada refüj dolgusu tek adımda 4-20 sn sürüyordu (kare donuyordu); 1 km öteden zaten seçilmez
  yield;
  if (cizgiIsleri.length) yolCizgileri(cizgiIsleri, dizin);
  if (ZEBRA && gecitler?.length && seviye === 'yakin') gecitInsa(top, gecitler, dizin, donustur, extent);
  yield;
  if (bordurIsleri.length) {
    // kabartma bordür kavşakta kesilir (Serkan 1 Ara: "yolun içine giren diğer yolun şeritleri olmasın, tüm yol kesişimleri")
    const baskaYolda = yuzeyDizini(dizin);
    for (const b of bordurIsleri) bordurKabartma(top, b.pts, b.ys, b.yariGen, (x, z, dx, dz) => !baskaYolda(x, z, dx, dz, b.dizinIdx, !!b.kopru));
    yield;
  }
  const out = { mesh: null, tunel: null, kenar: null, bitki: null, dizin, kopruYeni: katli.yeni || [] };
  if (!bit.bosMu()) {
    const g = bit.geometri(ROL_RENK, gece);
    const mesh = new THREE.Mesh(g, bitkiMalzeme());
    mesh.userData.tema = (gc) => renkYaz(mesh.geometry, ROL_RENK, gc);
    out.bitki = mesh;
  }
  // Kenar katmanı derinliğe YAZMAZ ve dolgulardan ÖNCE çizilir (renderOrder 1 < 2): dolgu her zaman kenarın üstünü örter —
  // yan yolun kenarı ana yol yüzeyinin altında kalır (arazi örnekleme farkı birkaç cm olsa bile yüzeye çıkmaz).
  if (!ken.bosMu()) {
    const g = ken.geometri(ROL_RENK, gece);
    const mesh = new THREE.Mesh(g, kenarMalzeme(seviye !== 'yakin'));
    mesh.renderOrder = 1;
    mesh.userData.tema = (gc) => renkYaz(mesh.geometry, ROL_RENK, gc);
    out.kenar = mesh;
  }
  if (!top.bosMu()) {
    const g = top.geometri(ROL_RENK, gece);
    g.setAttribute('solgun', new THREE.Float32BufferAttribute(new Float32Array(top.n), 1));
    const mesh = new THREE.Mesh(g, yolMalzeme(seviye !== 'yakin'));
    mesh.receiveShadow = true;
    mesh.userData.tema = (gc) => renkYaz(mesh.geometry, ROL_RENK, gc);
    mesh.userData.yol = true;
    mesh.renderOrder = 2;
    out.mesh = mesh;
  }
  if (!tun.bosMu()) {
    const g = tun.geometri(ROL_RENK, gece);
    const mesh = new THREE.Mesh(g, tunelMalzeme(seviye !== 'yakin'));
    mesh.userData.tema = (gc) => renkYaz(mesh.geometry, ROL_RENK, gc);
    out.tunel = mesh;
  }
  return out;
}

// Bölünmüş yol refüjü: aynı adlı/sınıflı, tek yönlü, 4–25 m aralıkla karşıt yönde paralel iki taşıt yolu arasını
// 0,15 m yüksek yeşil refüj + beton bordürle doldur (Serkan 30 Kas: iki yön tek bulvar görünsün; D555 iç boşluk ~17 m, ağızlarda 40 m'ye kadar).
// Zaman dilimli (generator): çift taraması 4 ms'de bir kareye döner; sınır kutusu ön elemesiyle uzak çiftler atlanır.
function* refujDoldur(top, dizin, yuk, bit = top, gobekler = []) {
  const rol = rolNo('refuj'), rolK = rolNo('refujKenar');
  const tek = dizin.filter(y => (y.oneway === 1 || y.oneway === -1) && !y.tunel && !y.kopru && !y.doner && y.sinif !== 'service' && y.sinif !== 'path');   // döner kavşak halkası refüj çifti sayılmaz (ada içine dolgu giriyordu)   // köprüde refüj yok (rampa farkı duvar yapar)
  // Serkan 1 Ara (kavşakta yola giren refüj bordürü): A ≤4 m parçalara bölünür → kavşak ağzında uzun dörtgen köşeleri dışarıda
  // kalırken ortası ana yola taşmaz; her parça başka yolun yüzeyine (0,3 m pay) değiyorsa çizilmez.
  const incelt = (A) => {
    const pts = [A.pts[0]], ys = [A.ys[0]];
    for (let k = 1; k < A.pts.length; k++) {
      const a = A.pts[k - 1], b = A.pts[k], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
      for (let t = 1; t <= n; t++) { pts.push([a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]); ys.push(A.ys[k - 1] + (A.ys[k] - A.ys[k - 1]) * t / n); }
    }
    return { pts, ys };
  };
  const kutu = tek.map((y) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const q of y.pts) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < z0) z0 = q[1]; if (q[1] > z1) z1 = q[1]; } return [x0, x1, z0, z1]; });
  let dilim = performance.now();
  for (let i = 0; i < tek.length; i++) {
    const A = tek[i], kA = kutu[i];
    let Ai = null;
    for (let j = i + 1; j < tek.length; j++) {
      const B = tek[j], kB = kutu[j];
      if (A.sinif !== B.sinif && !(A.ad && A.ad === B.ad)) continue;
      if (A.ad && B.ad && A.ad !== B.ad) continue;
      const pay = 41 + A.yariGen + B.yariGen;
      if (kA[0] - pay > kB[1] || kA[1] + pay < kB[0] || kA[2] - pay > kB[3] || kA[3] + pay < kB[2]) continue;
      if (performance.now() - dilim > 4) { yield; dilim = performance.now(); }
      if (!Ai) Ai = incelt(A);
      for (let k = 1; k < Ai.pts.length; k++) {
        const a0 = Ai.pts[k - 1], a1 = Ai.pts[k];
        if (a0[0] < kB[0] - pay || a0[0] > kB[1] + pay || a0[1] < kB[2] - pay || a0[1] > kB[3] + pay) continue;
        const dx = a1[0] - a0[0], dz = a1[1] - a0[1], l = Math.hypot(dx, dz) || 1;
        // B üzerinde en yakın izdüşümler
        const p0 = enYakinNokta(B.pts, a0[0], a0[1], B.ys), p1 = enYakinNokta(B.pts, a1[0], a1[1], B.ys);
        if (!p0 || !p1) continue;
        // 2 Ara 2026: iki yol farklı yükseklikteyse (üst geçit rampası ile alttaki yol, ya da iki rampa) arada refüj yok —
        // dolgu rampa yüksekliğinde levha olup alttaki yolu kapatıyordu (Isparta D685 üst geçidi: "yol kopuk")
        if (Math.abs(p0.y - Ai.ys[k - 1]) > 1.0 || Math.abs(p1.y - Ai.ys[k]) > 1.0) continue;
        const d0 = p0.d - A.yariGen - B.yariGen, d1 = p1.d - A.yariGen - B.yariGen;
        if (d0 < 0.3 || d0 > 40 || d1 < 0.3 || d1 > 40) continue;
        if (Math.abs(d0 - d1) > 0.35 * l + 1.5) continue;   // aralık hızla açılıyor/kapanıyor → kavşak ağzı kaması, refüj değil
        // karşıt yön (antiparalel): B'nin KENDİ parça yönüyle karşılaştır (izdüşüm noktaları her zaman A yönünde ilerler —
        // eski kontrol bu yüzden refüjü hiç çizmiyordu). oneway -1 ise çizim yönü tersine çevrilir.
        const yA = A.oneway === -1 ? -1 : 1, yB = B.oneway === -1 ? -1 : 1;
        const bl = Math.hypot(p0.dx, p0.dz) || 1;
        if ((dx * p0.dx + dz * p0.dz) / (l * bl) * yA * yB > -0.85) continue;
        // A'nın iç kenarı ve B'nin iç kenarı arasındaki dörtgen
        const nx = dz / l, nz = -dx / l;                           // A sol normali
        const isaret = ((p0.x - a0[0]) * nx + (p0.z - a0[1]) * nz) > 0 ? 1 : -1; // B hangi tarafta
        const ax0 = a0[0] + nx * isaret * (A.yariGen + BORDUR), az0 = a0[1] + nz * isaret * (A.yariGen + BORDUR);
        const ax1 = a1[0] + nx * isaret * (A.yariGen + BORDUR), az1 = a1[1] + nz * isaret * (A.yariGen + BORDUR);
        const bx0 = p0.x - nx * isaret * (B.yariGen + BORDUR), bz0 = p0.z - nz * isaret * (B.yariGen + BORDUR);
        const bx1 = p1.x - nx * isaret * (B.yariGen + BORDUR), bz1 = p1.z - nz * isaret * (B.yariGen + BORDUR);
        // refüj başka bir yolun (A ve B dışında) yüzeyine biniyorsa çizme (kavşak ağzı / döner kavşak halkası)
        // dörtgenin dört köşesinden biri başka yolun taşıt yüzeyindeyse (kenar payı yok) çizme → refüj halka/kol kenarına kadar uzanır
        if (yolUstunde(dizin, ax0, az0, A, B, 0.3) || yolUstunde(dizin, ax1, az1, A, B, 0.3) || yolUstunde(dizin, bx0, bz0, A, B, 0.3) || yolUstunde(dizin, bx1, bz1, A, B, 0.3)
            || yolUstunde(dizin, (ax0 + bx0) / 2, (az0 + bz0) / 2, A, B, 0.3) || yolUstunde(dizin, (ax1 + bx1) / 2, (az1 + bz1) / 2, A, B, 0.3)) continue;
        // refüj açıklığı (göbek) bölgesinde dolgu yok: orası asfalt açıklık ve oval ada olarak ayrıca çizilir
        { let icinde = false; const mxq = (ax0 + ax1 + bx0 + bx1) / 4, mzq = (az0 + az1 + bz0 + bz1) / 4; for (const g of gobekler) if (Math.hypot(mxq - g.cx, mzq - g.cz) < g.yasak) { icinde = true; break; } if (icinde) continue; }
        // geniş refüjde (≥ 8 m) enine 4 m'de bir ara nokta: arada başka yol geçiyorsa (köşeler dışarıda kalsa da) çizme
        { const gen = Math.hypot(bx0 - ax0, bz0 - az0); let carpti = false;
          for (let w = 4; w < gen - 1 && !carpti; w += 4) { const f = w / gen; carpti = yolUstunde(dizin, ax0 + (bx0 - ax0) * f, az0 + (bz0 - az0) * f, A, B, 0.3) || yolUstunde(dizin, ax1 + (bx1 - ax1) * f, az1 + (bz1 - az1) * f, A, B, 0.3); }
          if (carpti) continue; }
        const yA0 = Ai.ys[k - 1] + 0.15, yA1 = Ai.ys[k] + 0.15;
        const i0 = top.tepe(ax0, yA0, az0, rol), i1 = top.tepe(ax1, yA1, az1, rol);
        const i2 = top.tepe(bx1, yA1, bz1, rol), i3 = top.tepe(bx0, yA0, bz0, rol);
        ustDortgen(top, [i0, i1, i2, i3], [[ax0, az0], [ax1, az1], [bx1, bz1], [bx0, bz0]]);   // yukarı bakan sarım (arka yüz koyulaşmasın)
        // refüj bitkileri (uydu görüntüsündeki gibi çalı/ağaç sırası): refüj ≥ 2,5 m ise her ~9 m'de bir, boyu konumdan türetilen sözde rastgele
        // refüj bitkileri KALDIRILDI (2 Ara 2026, Serkan: "haritada neyse o"): eskiden her geniş refüje 9 m'de bir çalı/ağaç
        // uyduruluyordu. Artık yalnız haritada kayıtlı ağaçlar (tek ağaç ve ağaç sırası — nokta katmanı) çizilir.
        // beton bordür: refüjün iki uzun kenarında 0,35 m genişlik + yan yüz; iç yön açık vektörle (A'dan B'ye) → hep refüjün içine
        const ix = nx * isaret, iz = nz * isaret;
        const bordur = (x0, z0, x1, z1, yx, yz) => {
          const kx = yx * 0.35, kz = yz * 0.35;
          const u0 = top.tepe(x0, yA0 + 0.01, z0, rolK), u1 = top.tepe(x1, yA1 + 0.01, z1, rolK);
          const u2 = top.tepe(x1 + kx, yA1 + 0.01, z1 + kz, rolK), u3 = top.tepe(x0 + kx, yA0 + 0.01, z0 + kz, rolK);
          ustDortgen(top, [u0, u1, u2, u3], [[x0, z0], [x1, z1], [x1 + kx, z1 + kz], [x0 + kx, z0 + kz]]);
          const a0y = top.tepe(x0, yA0 - 0.2, z0, rolK), a1y = top.tepe(x1, yA1 - 0.2, z1, rolK);
          top.dortgen(a0y, a1y, u1, u0);
        };
        bordur(ax0, az0, ax1, az1, ix, iz);
        bordur(bx0, bz0, bx1, bz1, -ix, -iz);
      }
    }
  }
}
// Tek yönlü, aynı sınıflı parçaları uç uca zincirle (döner kavşak halkası OSM'de kollarla bölünmüş: birleşim uçlarında
// köşe kalıyordu). Bağlantı açısı ≤ 60° olan ardışık parçalar tek çizgi olur; özellikler ilk parçadan alınır.
// Refüj açıklığı göbeği (Serkan 2 Ara 2026, Çavdır–Burdur–Fethiye yolu uydu görüntüsü: "ortada göbek var, haritada neyse öyle
// yap"). OSM'de göbek kayıtlı değildir; bölünmüş yolun refüjünü karşıdan karşıya geçen, birbirine 15–70 m uzaklıkta, yan yana
// duran İKİ kısa tek yönlü bağlantı yolu (trunk_link vb.) olarak çizilir. Bu çift bulununca: iki bağlantı arasındaki refüj
// alanı asfalt açıklık olur, ortasına bordürlü oval yeşil ada konur (gerçekteki göbek). Ölçüler bağlantıların boyundan ve
// aralığından türetilir; ada, bağlantı yollarının ve ana yol şeritlerinin yüzeyine taşmaz.
function gobekBul(dizin) {
  const kisa = [];
  dizin.forEach((d) => {
    if (d.hayalet || d.doner || d.tunel || d.kopru || !(d.oneway === 1 || d.oneway === -1)) return;
    const a = d.pts[0], b = d.pts[d.pts.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let yol = 0; for (let i = 1; i < d.pts.length; i++) yol += Math.hypot(d.pts[i][0] - d.pts[i - 1][0], d.pts[i][1] - d.pts[i - 1][1]);
    if (L < 12 || L > 70 || yol > L * 1.25) return;   // kısa ve düze yakın
    kisa.push({ d, a, b, L, ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L, mx: (a[0] + b[0]) / 2, mz: (a[1] + b[1]) / 2 });
  });
  const out = [], kullanildi = new Set();
  for (let i = 0; i < kisa.length; i++) for (let j = i + 1; j < kisa.length; j++) {
    const A = kisa[i], B = kisa[j]; if (kullanildi.has(A) || kullanildi.has(B)) continue;
    if (Math.abs(A.ux * B.ux + A.uz * B.uz) < 0.8) continue;                     // aynı doğrultuda
    const sx = B.mx - A.mx, sz = B.mz - A.mz, ara = Math.hypot(sx, sz); if (ara < 15 || ara > 70) continue;
    if (Math.abs(sx * A.ux + sz * A.uz) / ara > 0.45) continue;                   // yan yana (ayrım vektörü bağlantıya dik)
    if (Math.abs(A.L - B.L) > Math.max(8, A.L * 0.35)) continue;                  // benzer boy (aynı refüjü geçiyorlar)
    // B'nin uçlarını A ile aynı tarafa hizala
    const duz = Math.hypot(A.a[0] - B.a[0], A.a[1] - B.a[1]) + Math.hypot(A.b[0] - B.b[0], A.b[1] - B.b[1]) <= Math.hypot(A.a[0] - B.b[0], A.a[1] - B.b[1]) + Math.hypot(A.b[0] - B.a[0], A.b[1] - B.a[1]);
    const Ba = duz ? B.a : B.b, Bb = duz ? B.b : B.a, n = B.d.pts.length;
    const yA0 = A.d.ys[0], yA1 = A.d.ys[A.d.ys.length - 1], yB0 = duz ? B.d.ys[0] : B.d.ys[n - 1], yB1 = duz ? B.d.ys[n - 1] : B.d.ys[0];
    const L = (A.L + B.L) / 2, gA = A.d.yariGen, gB = B.d.yariGen;
    out.push({ A: A.d, B: B.d, kose: [A.a, A.b, Bb, Ba], koseY: [yA0, yA1, yB1, yB0], cx: (A.mx + B.mx) / 2, cz: (A.mz + B.mz) / 2, cy: (yA0 + yA1 + yB0 + yB1) / 4,
      ux: A.ux, uz: A.uz, vx: sx / ara, vz: sz / ara, ara, L, gA, gB, sinif: A.d.sinif, yasak: Math.max(ara / 2 + gA + gB, L / 2) + 2 });
    kullanildi.add(A); kullanildi.add(B);
  }
  return out;
}
function gobekCiz(top, g) {
  const asfalt = rolNo((SINIF[g.sinif] || SINIF.minor)[0]), yesil = rolNo('refuj'), bordur = rolNo('refujKenar');
  // asfalt açıklık: iki bağlantının dış kenarlarına kadar, refüj eninde
  const dis = (p, isaret, gen) => [p[0] + g.vx * isaret * gen, p[1] + g.vz * isaret * gen];
  const q = [dis(g.kose[0], -1, g.gA), dis(g.kose[1], -1, g.gA), dis(g.kose[2], 1, g.gB), dis(g.kose[3], 1, g.gB)];
  ustDortgen(top, q.map((v, i) => top.tepe(v[0], g.koseY[i] - 0.015, v[1], asfalt)), q);
  // oval ada: boyuna (yol boyunca) yarı eksen = aralığın yarısı − bağlantı yarı genişliği; enine = refüj eninin yarısı
  const rv = g.ara / 2 - Math.max(g.gA, g.gB) - 0.9, ru = g.L / 2 - 4.2 - 1.0;   // 4,2 m: ana yol şeridinin yarı genişliği (bağlantı ana yol eksenine bağlanır)
  if (rv < 1.6 || ru < 1.6) return;
  // ada, açıklığın eğimli düzlemine oturur (dört köşe yüksekliğinden çift doğrusal): düz çizilince eğimli zeminde yarısı asfaltın altında kalıyordu
  const yD = (s2, t2) => { const tu = Math.max(0, Math.min(1, s2 / g.L + 0.5)), tv = Math.max(0, Math.min(1, t2 / g.ara + 0.5)); return (1 - tv) * (g.koseY[0] + (g.koseY[1] - g.koseY[0]) * tu) + tv * (g.koseY[3] + (g.koseY[2] - g.koseY[3]) * tu) + 0.15; };
  const N = 28, ic = [], kn = [];
  const m = top.tepe(g.cx, yD(0, 0), g.cz, yesil);
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const px = g.cx + g.ux * c * ru + g.vx * s * rv, pz = g.cz + g.uz * c * ru + g.vz * s * rv;
    const kx = g.cx + g.ux * c * (ru + 0.35) + g.vx * s * (rv + 0.35), kz = g.cz + g.uz * c * (ru + 0.35) + g.vz * s * (rv + 0.35);
    const yy = yD(c * ru, s * rv);
    ic.push([px, pz, top.tepe(px, yy, pz, yesil), yy]); kn.push([kx, kz]);
  }
  for (let i = 0; i < N; i++) { const a = ic[i][2], b = ic[(i + 1) % N][2]; top.ucgen(m, a, b); top.ucgen(m, b, a); }
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, p0 = [ic[i][0], ic[i][1]], p1 = [ic[j][0], ic[j][1]], y0 = ic[i][3], y1 = ic[j][3];
    ustDortgen(top, [top.tepe(p0[0], y0 + 0.01, p0[1], bordur), top.tepe(p1[0], y1 + 0.01, p1[1], bordur), top.tepe(kn[j][0], y1 + 0.01, kn[j][1], bordur), top.tepe(kn[i][0], y0 + 0.01, kn[i][1], bordur)], [p0, p1, kn[j], kn[i]]);
    const a0 = top.tepe(kn[i][0], y0 - 0.2, kn[i][1], bordur), a1 = top.tepe(kn[j][0], y1 - 0.2, kn[j][1], bordur), u0 = top.tepe(kn[i][0], y0 + 0.01, kn[i][1], bordur), u1 = top.tepe(kn[j][0], y1 + 0.01, kn[j][1], bordur);
    top.dortgen(a0, a1, u1, u0); top.dortgen(u0, u1, a1, a0);
  }
}
// Halkanın ortalama yarıçapı ve daireden sapması (yarıçap standart sapması / ortalama)
function halkaOlcu(p) {
  const n = p.length - 1; let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += p[i][0]; cz += p[i][1]; }
  cx /= n; cz /= n;
  let r = 0; const d = []; for (let i = 0; i < n; i++) { const u = Math.hypot(p[i][0] - cx, p[i][1] - cz); d.push(u); r += u; } r /= n;
  let v = 0; for (const u of d) v += (u - r) ** 2;
  return { r, sapma: Math.sqrt(v / n) / (r || 1) };
}
// Kapalı halka için Chaikin (2 geçiş): köşeler yuvarlanır, biçim korunur; ilk = son nokta
function chaikinKapali(p0) {
  let p = p0.slice(0, -1);
  for (let gec = 0; gec < 2; gec++) {
    const out = [];
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; out.push([a[0] + (b[0] - a[0]) * 0.25, a[1] + (b[1] - a[1]) * 0.25], [a[0] + (b[0] - a[0]) * 0.75, a[1] + (b[1] - a[1]) * 0.75]); }
    p = out;
  }
  p.push(p[0].slice());
  return p;
}
// Konuma göre yumuşatılmış arazi yüksekliği: merkez (ağırlık 4) + 40 m'de 4 ana yön (2) + 4 çapraz (1)
const YS = 40, YC = YS * 0.7071;
function yukYumusak(yuk, x, z) {
  return (yuk(x, z) * 4 + (yuk(x + YS, z) + yuk(x - YS, z) + yuk(x, z + YS) + yuk(x, z - YS)) * 2
    + yuk(x + YC, z + YC) + yuk(x - YC, z + YC) + yuk(x + YC, z - YC) + yuk(x - YC, z - YC)) / 16;
}
function daireHalka(p) {
  const n = p.length - 1; let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += p[i][0]; cz += p[i][1]; }
  cx /= n; cz /= n;
  let r = 0; for (let i = 0; i < n; i++) r += Math.hypot(p[i][0] - cx, p[i][1] - cz); r /= n;
  // yön OSM'deki gibi kalsın (alanın işaretine göre)
  let alan = 0; for (let i = 0; i < n; i++) alan += p[i][0] * p[i + 1][1] - p[i + 1][0] * p[i][1];
  const yon = alan >= 0 ? 1 : -1, a0 = Math.atan2(p[0][1] - cz, p[0][0] - cx), N = 56, out = [];
  for (let k = 0; k <= N; k++) { const a = a0 + yon * k / N * Math.PI * 2; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  out[N] = out[0].slice();
  return out;
}

function ortaAda(top, pts, ys, yariGen) {
  const rol = rolNo('refuj'), rolK = rolNo('refujKenar');
  let cx = 0, cz = 0, cy = 0; const n = pts.length - 1;
  for (let i = 0; i < n; i++) { cx += pts[i][0]; cz += pts[i][1]; cy += ys[i]; }
  cx /= n; cz /= n; cy = cy / n + 0.15;
  const ic = (p, ek) => { const dx = p[0] - cx, dz = p[1] - cz, d = Math.hypot(dx, dz) || 1, k = Math.max(0, d - yariGen - ek) / d; return [cx + dx * k, cz + dz * k]; };
  const m = top.tepe(cx, cy, cz, rol);
  const halka = [], kenar = [];
  for (let i = 0; i < n; i++) { const q = ic(pts[i], BORDUR + 0.35), r = ic(pts[i], BORDUR); halka.push(top.tepe(q[0], cy, q[1], rol)); kenar.push([q, r]); }
  // sarım: yukarı bakan üçgenler
  const p0 = ic(pts[0], 1), p1 = ic(pts[1 % n], 1);
  const ny = (p0[1] - cz) * (p1[0] - cx) - (p0[0] - cx) * (p1[1] - cz);
  // iki sarım birden: ada hangi yönde çizilmiş olursa olsun üstten görünür (2 Ara: bazı kavşaklarda ada görünmüyordu)
  for (let i = 0; i < n; i++) { const a = halka[i], b = halka[(i + 1) % n]; top.ucgen(m, a, b); top.ucgen(m, b, a); }
  void ny;
  // bordür şeridi (iç kenar → yol kenarı)
  for (let i = 0; i < n; i++) {
    const [q0, r0] = kenar[i], [q1, r1] = kenar[(i + 1) % n];
    ustDortgen(top, [top.tepe(q0[0], cy + 0.01, q0[1], rolK), top.tepe(q1[0], cy + 0.01, q1[1], rolK), top.tepe(r1[0], cy + 0.01, r1[1], rolK), top.tepe(r0[0], cy + 0.01, r0[1], rolK)], [q0, q1, r1, r0]);
  }
}

export function zincirle(ozellikler) {
  const tek = [], diger = [];
  for (const oz of ozellikler) {
    const p = oz.ozellikler;
    // 2 Ara 2026: KAPALI halka (döner kavşak) zincire girmez — giriş/çıkış koluyla birleşince halka tanınmıyor,
    // orta ada çizilmiyor ve halka tek şerit sıradan yol gibi kalıyordu (Isparta 246. Cadde kavşağı)
    const g0 = oz.geometri[0], kapaliHalka = g0 && g0.length > 3 && g0[0][0] === g0[g0.length - 1][0] && g0[0][1] === g0[g0.length - 1][1];
    if (oz.tur === 2 && p.oneway === 1 && !p.brunnel && oz.geometri.length === 1 && g0.length >= 2 && !kapaliHalka) tek.push(oz); else diger.push(oz);
  }
  const anahtar = (q) => q[0] + ',' + q[1];
  const basla = new Map();
  for (const oz of tek) { const k = anahtar(oz.geometri[0][0]); if (!basla.has(k)) basla.set(k, []); basla.get(k).push(oz); }
  const kullanildi = new Set(), oncul = new Set();
  const yonAcisi = (a, b, c) => { const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]); return Math.acos(Math.max(-1, Math.min(1, ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / ((l1 * l2) || 1)))) * 180 / Math.PI; };
  const ardil = (oz) => {
    const g = oz.geometri[0], son = g[g.length - 1], onceki = g[g.length - 2];
    const aday = (basla.get(anahtar(son)) || []).filter(o => o !== oz && !kullanildi.has(o) && o.ozellikler.class === oz.ozellikler.class);
    // çatallanmada (döner kavşakta halka devamı + çıkış kolu) en düz devamı seç; ≤ 50° değilse zincirleme yok
    // Türkiye'de döner kavşak saat yönünün tersine döner (karo koordinatında y aşağı → sola dönüş = çapraz < 0):
    // halka devamı sola, çıkış kolu sağa döner → sola dönen adayı öncele (yoksa en düz)
    let en = null, enAci = 60, sol = null, solAci = 60;
    for (const o of aday) {
      const c = o.geometri[0][1], a = yonAcisi(onceki, son, c);
      const capraz = (son[0] - onceki[0]) * (c[1] - son[1]) - (son[1] - onceki[1]) * (c[0] - son[0]);
      if (a <= enAci) { enAci = a; en = o; }
      if (capraz < 0 && a <= solAci) { solAci = a; sol = o; }
    }
    return sol || en;
  };
  for (const oz of tek) { const a = ardil(oz); if (a) oncul.add(a); }
  const out = [...diger];
  const zincir = (bas) => {
    let g = bas.geometri[0].slice(); kullanildi.add(bas);
    let s = ardil(bas);
    while (s && !kullanildi.has(s)) { kullanildi.add(s); g = g.concat(s.geometri[0].slice(1)); s = ardil(s); }
    out.push({ tur: 2, ozellikler: bas.ozellikler, geometri: [g] });
  };
  for (const oz of tek) if (!oncul.has(oz) && !kullanildi.has(oz)) zincir(oz);
  for (const oz of tek) if (!kullanildi.has(oz)) zincir(oz);   // kapalı halka (öncülsüz başlangıç yok)
  return out;
}

// Viraj yuvarlama (Serkan 2 Ara 2026 "yollar köşeli"): harita karosunda seyreltilmiş yol çizgisi virajda 100–300 m aralıklı
// noktalardan oluşur, kırık çizgi gibi görünür. Her iç köşe gerçek viraj yarıçapıyla (sınıfa göre R) teğet uzunluğu
// T = R·tan(θ/2) kadar geriden başlayan bir eğriyle (ikinci dereceden Bézier, köşe denetim noktası) yuvarlanır;
// T komşu parçaların %45'ini geçmez. Korunanlar: uçlar, başka yolun bağlandığı kavşak noktaları (korunan kümesi) ve
// 100°'den keskin köşeler (gerçek dönüş). Eğri noktası köşeden en çok ~T·(1−cos(θ/2))/2 uzaklaşır.
const yKey = (q) => Math.round(q[0] * 4) + ',' + Math.round(q[1] * 4);
function yumusat(pts, kapali, R = 60, korunan = null) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (l1 < 0.5 || l2 < 0.5) { out.push(b); continue; }
    const cos = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (l1 * l2);
    const aci = Math.acos(Math.max(-1, Math.min(1, cos)));
    if (aci < 2 * Math.PI / 180 || aci > 125 * Math.PI / 180 || (korunan && korunan.has(yKey(b)))) { out.push(b); continue; }
    const T = Math.min(R * Math.tan(aci / 2), l1 * 0.45, l2 * 0.45);
    const p0 = [b[0] + (a[0] - b[0]) * T / l1, b[1] + (a[1] - b[1]) * T / l1], p2 = [b[0] + (c[0] - b[0]) * T / l2, b[1] + (c[1] - b[1]) * T / l2];
    const n = Math.max(2, Math.min(16, Math.ceil(aci / (5 * Math.PI / 180)), Math.ceil(T / 3)));
    for (let k = 0; k <= n; k++) {
      const t = k / n, u = 1 - t;
      out.push([u * u * p0[0] + 2 * u * t * b[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * b[1] + t * t * p2[1]]);
    }
  }
  out.push(pts[pts.length - 1]);
  if (kapali) out[out.length - 1] = out[0].slice();
  return out;
}
// KURAL (8 Ara, Serkan "köşeli viraj mı olur, oval olur"): yay ekleme (yumusat) kısa parçalı çizgide köşeyi parça boyunun
// %45'iyle sınırlı yuvarlayabiliyordu (karo nicemlemesi → art arda kısa kırıklar, rampada çokgen görünüm). Ardından iki tur
// Chaikin köşe kesme: her iç köşe %25/%75 noktalarıyla değiştirilir → eğri sürekli oval. Kavşak düğümleri (korunan) ve
// 125°'den keskin dönüş (U, çıkmaz uç) yerinde kalır; uçlar sabit.
function chaikinAcik(pts, korunan = null, tur = 2) {
  let p = pts;
  for (let t = 0; t < tur && p.length >= 3; t++) {
    const out = [p[0]];
    for (let i = 1; i < p.length - 1; i++) {
      const a = p[i - 1], b = p[i], c = p[i + 1];
      const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const cos = l1 > 1e-6 && l2 > 1e-6 ? ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (l1 * l2) : 1;
      if (cos > 0.9998 || cos < -0.57 || (korunan && korunan.has(yKey(b))) || l1 < 0.3 || l2 < 0.3) { out.push(b); continue; }
      const k1 = Math.min(0.25, 8 / l1), k2 = Math.min(0.25, 8 / l2);   // kesme en çok 8 m (uzun düzlükte viraj yeri kaymasın)
      out.push([b[0] + (a[0] - b[0]) * k1, b[1] + (a[1] - b[1]) * k1], [b[0] + (c[0] - b[0]) * k2, b[1] + (c[1] - b[1]) * k2]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}
const VIRAJ_R = { motorway: 400, trunk: 250, primary: 160, secondary: 110, tertiary: 80, minor: 45, service: 20, track: 25, path: 8, pedestrian: 8, busway: 30, raceway: 60 };

// Yatay dörtgeni yukarı bakan sarımla ekle: dortgen(a,b,c,d) → (a,b,c),(a,c,d); ön yüz normali +y olmalı
// (tüm tepeler normal (0,1,0) taşır; ters sarımda DoubleSide arka yüz normali aşağı çevirir → koyu görünür).
function ustDortgen(top, ids, p) {
  const ny = (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]);
  if (ny >= 0) top.dortgen(ids[0], ids[1], ids[2], ids[3]); else top.dortgen(ids[3], ids[2], ids[1], ids[0]);
}
// Basit bitki: 6 kenarlı koni (çalı) ya da uzun koni (ağaç); normal yaklaşık yukarı-dışa
// Yuvarlak taçlı bitki (1 Ara 2026 palet): düşük çokgen küre — üst tepe, iki halka (8'er), alt tepe; normaller dışa
function bitki(top, x, y, z, r, h, rol) {
  const R = Math.max(r, h * 0.32), cy = y + h - R, n = 8;
  const ust = top.tepe(x, cy + R, z, rol, 0, 1, 0);
  const h1 = top.n; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a), s2 = Math.sin(a); top.tepe(x + c * R * 0.92, cy + R * 0.38, z + s2 * R * 0.92, rol, c * 0.92, 0.38, s2 * 0.92); }
  const h2 = top.n; for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * Math.PI * 2, c = Math.cos(a), s2 = Math.sin(a); top.tepe(x + c * R * 0.9, cy - R * 0.42, z + s2 * R * 0.9, rol, c * 0.9, -0.42, s2 * 0.9); }
  const alt = top.tepe(x, Math.max(y + 0.2, cy - R * 0.9), z, rol, 0, -1, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    top.ucgen(ust, h1 + j, h1 + i);
    top.ucgen(h1 + i, h1 + j, h2 + i); top.ucgen(h1 + j, h2 + j, h2 + i);
    top.ucgen(alt, h2 + i, h2 + j);
  }
}
function yolUstunde(dizin, x, z, A, B, pay = BORDUR + 0.5) {
  for (const y of dizin) {
    if (y === A || y === B || y.tunel) continue;
    const p = y.pts, r = y.yariGen + pay;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i];
      if (Math.min(a[0], b[0]) - r > x || Math.max(a[0], b[0]) + r < x || Math.min(a[1], b[1]) - r > z || Math.max(a[1], b[1]) + r < z) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9;
      let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
      if (Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < r) return true;
    }
  }
  return false;
}
function enYakinNokta(pts, x, z, ys = null) {
  let enIyi = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9;
    let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
    const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(px - x, pz - z);
    if (!enIyi || d < enIyi.d) enIyi = { d, x: px, z: pz, dx, dz, y: ys ? ys[i - 1] + (ys[i] - ys[i - 1]) * t : 0 };
  }
  return enIyi;
}

// Nokta başına yükseklikli şerit
function seritY(top, pts, ys, yariGen, rol, g) {
  let oL = -1, oR = -1;
  for (let i = 0; i < pts.length; i++) {
    const [mx, mz, c] = g[i];
    const w = yariGen * c;
    const L = top.tepe(pts[i][0] + mx * w, ys[i], pts[i][1] + mz * w, rol);
    const R = top.tepe(pts[i][0] - mx * w, ys[i], pts[i][1] - mz * w, rol);
    if (i > 0) { top.ucgen(oL, oR, R); top.ucgen(oL, R, L); }
    oL = L; oR = R;
  }
}
// Kabartma bordür: yol kenarında ±(yariGen .. yariGen+BORDUR) arası, 12 cm yüksek; üst yüz + iç dikey yüz
function bordurKabartma(top, pts0, ys0, yariGen, disari = null) {
  const rol = rolNo('refujKenar'), H = 0.12;
  // ≤2 m adımla örnekle → kavşakta kesim kavşak kenarına yakın olur
  const pts = [], ys = [];
  for (let i = 0; i < pts0.length; i++) {
    if (i > 0) { const a = pts0[i - 1], b = pts0[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)); for (let k = 1; k < n; k++) { pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); ys.push(ys0[i - 1] + (ys0[i] - ys0[i - 1]) * k / n); } }
    pts.push(pts0[i]); ys.push(ys0[i]);
  }
  const g = gonyeler(pts);
  for (const yon of [1, -1]) {
    let oA = -1, oB = -1, oC = -1;
    for (let i = 0; i < pts.length; i++) {
      const [mx, mz, c] = g[i];
      const w0 = yariGen * c * yon, w1 = (yariGen + BORDUR) * c * yon;
      if (disari) {
        const o = pts[Math.max(0, i - 1)], n = pts[Math.min(pts.length - 1, i + 1)];
        const wm = (yariGen + BORDUR / 2) * c * yon;
        if (!disari(pts[i][0] + mx * wm, pts[i][1] + mz * wm, n[0] - o[0], n[1] - o[1])) { oA = oB = oC = -1; continue; }
      }
      const A = top.tepe(pts[i][0] + mx * w0, ys[i] + 0.005, pts[i][1] + mz * w0, rol, -mx * yon, 0, -mz * yon);   // iç alt
      const B = top.tepe(pts[i][0] + mx * w0, ys[i] + H, pts[i][1] + mz * w0, rol, -mx * yon, 0, -mz * yon);       // iç üst
      const C = top.tepe(pts[i][0] + mx * w1, ys[i] + H, pts[i][1] + mz * w1, rol, 0, 1, 0);                        // dış üst
      if (oA >= 0) { if (yon > 0) { top.dortgen(oA, A, B, oB); top.dortgen(oB, B, C, oC); } else { top.dortgen(oB, B, A, oA); top.dortgen(oC, C, B, oB); } }
      oA = A; oB = B; oC = C;
    }
  }
}
// Kapak dairesi (ön yüz yukarı)
function daireY(top, p, y, r, rol) {
  const m = top.tepe(p[0], y, p[1], rol), ilk = top.n, dilim = 12;
  for (let i = 0; i < dilim; i++) { const a = i / dilim * Math.PI * 2; top.tepe(p[0] + Math.cos(a) * r, y, p[1] + Math.sin(a) * r, rol); }
  // yukarı bakan sarım (a: x=cos, z=sin artan açı ekranda saat yönü) → (m, i+1, i); ters sarım arka yüz = koyu leke
  for (let i = 0; i < dilim; i++) top.ucgen(m, ilk + (i + 1) % dilim, ilk + i);
}

// ---------- Yol çizgileri (kavşakta kesilir) + dur çizgileri ----------
// Kavşak noktası: iki ya da daha fazla farklı yol parçasının paylaştığı tepe (OSM düğümü). Yarıçap = orada buluşan
// en geniş yolun yarı genişliği + 1,2 m: şerit/kenar/orta çizgiler bu dairenin içine girmez (gerçek yolda kavşak kutusunda çizgi yok).
const SIRA = { motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5, minor: 4, service: 3, track: 2 };
function kavsakNoktalari(dizin) {
  const harita = new Map();
  const k = (q) => Math.round(q[0] * 5) + ',' + Math.round(q[1] * 5);   // 20 cm ızgara
  dizin.forEach((d, i) => { if (d.tunel) return; for (const q of (d.hamOrj || d.ham)) { const a = k(q); let e = harita.get(a); if (!e) { e = { x: q[0], z: q[1], set: new Set() }; harita.set(a, e); } e.set.add(i); } });
  const out = [];
  for (const e of harita.values()) {
    if (e.set.size < 2) continue;
    let r = 0, enUst = 0; for (const i of e.set) { r = Math.max(r, dizin[i].yariGen); enUst = Math.max(enUst, SIRA[dizin[i].sinif] || 0); }
    out.push({ x: e.x, z: e.z, r: r + 1.2, enUst, set: e.set });
  }
  return out;
}
// Başka yolun asfaltı (Serkan 1 Ara: "kavşaklarda yolun içine giren diğer yolun şeritleri olmasın, tüm yol kesişimleri"):
// ortak OSM düğümü olmasa da bir yolun çizgisi başka yolun yüzeyine düştüğü yerde silinir. Aynı doğrultudaki devam parçası
// (|sin açı| < 0,42 ≈ 25°) silmez; köprü ile alttaki yol birbirini etkilemez. 30 m ızgarada parça dizini.
function yuzeyDizini(dizin) {
  const H = 30, hucre = new Map();
  dizin.forEach((d, idx) => {
    if (d.tunel) return;
    const pts = d.pts;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], r = d.yariGen;
      const p = { a, b, r, idx, kopru: !!d.kopru };
      for (let gx = Math.floor((Math.min(a[0], b[0]) - r) / H); gx <= Math.floor((Math.max(a[0], b[0]) + r) / H); gx++)
        for (let gz = Math.floor((Math.min(a[1], b[1]) - r) / H); gz <= Math.floor((Math.max(a[1], b[1]) + r) / H); gz++) {
          const k = gx * 100003 + gz; let l = hucre.get(k); if (!l) hucre.set(k, l = []); l.push(p);
        }
    }
  });
  return (x, z, dx, dz, kendi, kopru) => {
    const l = hucre.get(Math.floor(x / H) * 100003 + Math.floor(z / H));
    if (!l) return false;
    const dl = Math.hypot(dx, dz) || 1;
    for (const p of l) {
      if (p.idx === kendi || p.kopru !== kopru) continue;
      const ux = p.b[0] - p.a[0], uz = p.b[1] - p.a[1], ul2 = ux * ux + uz * uz || 1;
      const t = Math.max(0, Math.min(1, ((x - p.a[0]) * ux + (z - p.a[1]) * uz) / ul2));
      const ex = p.a[0] + ux * t - x, ez = p.a[1] + uz * t - z;
      if (ex * ex + ez * ez >= p.r * p.r) continue;
      const sin = Math.abs(ux * dz - uz * dx) / (Math.sqrt(ul2) * dl);
      if (sin > 0.42) return true;   // kesişen / bağlanan yol → çizgi yok
    }
    return false;
  };
}

// OSM turn:lanes → ok türleri (soldan sağa). tekYon: turn_lanes; çift yönde gidiş (çizgi yönü) = :forward, geliş = :backward.
// kavsagaGiden: bu uç çizginin sonu mu (gidiş yönü) — çift yönde başlangıç ucunda geliş şeritleri kullanılır.
function donusSeritleri(p, tekYon, kavsagaGiden) {
  if (!p) return null;
  const ham = tekYon ? p.turn_lanes : (kavsagaGiden ? p.turn_lanes_fw : p.turn_lanes_bw);
  if (!ham || typeof ham !== 'string') return null;
  return ham.split('|').map(s => {
    const t = s.split(';');
    if (t.includes('through') && t.includes('right')) return 'duz';
    if (t.includes('through') && t.includes('left')) return 'duz';
    if (t.includes('left') || t.includes('slight_left') || t.includes('sharp_left')) return 'sol';
    if (t.includes('right') || t.includes('slight_right') || t.includes('sharp_right')) return 'sag';
    if (t.includes('through')) return 'duz';
    return null;   // boş / none: ok yok
  });
}

// Gerçek yaya geçitleri (kendi verimiz, 'gecit' katmanı): footway=crossing çizgisi ya da highway=crossing düğümü →
// yolun tam eninde, yola dik beyaz zebra (0,5 m şerit / 0,5 m aralık, 3 m derinlik)
export function gecitInsa(top, gecitler, dizin, donustur, extent) {
  const beyaz = rolNo('seritCizgi');
  const enYakin = (x, z) => {
    let en = null, ed = 12;
    for (const d of dizin) {
      if (d.tunel || d.sinif === 'path' || d.sinif === 'pedestrian') continue;
      for (let i = 1; i < d.pts.length; i++) {
        const a = d.pts[i - 1], b = d.pts[i], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
        const px = a[0] + dx * t, pz = a[1] + dz * t, dd = Math.hypot(px - x, pz - z);
        if (dd < ed) { ed = dd; const y = d.ys[i - 1] + (d.ys[i] - d.ys[i - 1]) * t; en = { px, pz, y, ux: dx / Math.sqrt(l2), uz: dz / Math.sqrt(l2), yariGen: d.yariGen }; }
      }
    }
    return en;
  };
  const yapildi = [];
  for (const g of gecitler) {
    const noktalar = [];
    for (const c of g.geometri) {
      if (g.tur === 1) { for (const q of c) if (q[0] >= 0 && q[0] <= extent && q[1] >= 0 && q[1] <= extent) noktalar.push(donustur(q[0], q[1])); }
      else if (c.length >= 2) { const a = donustur(c[0][0], c[0][1]), b = donustur(c[c.length - 1][0], c[c.length - 1][1]); noktalar.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }
    }
    for (const n of noktalar) {
      if (g.ozellikler.highway && g.ozellikler.highway !== 'crossing') continue;   // ışık/dur düğümü: zebra değil
      const y = enYakin(n[0], n[1]);
      if (!y || yapildi.some(q => Math.hypot(q[0] - y.px, q[1] - y.pz) < 6)) continue;
      yapildi.push([y.px, y.pz]);
      const sagX = -y.uz, sagZ = y.ux, yz = y.y + 0.03;
      for (let a = -y.yariGen + 0.3; a + 0.5 <= y.yariGen - 0.3; a += 1.0) {
        const q = [[a, -1.5], [a + 0.5, -1.5], [a + 0.5, 1.5], [a, 1.5]].map(([yan, il]) => [y.px + y.ux * il + sagX * yan, y.pz + y.uz * il + sagZ * yan]);
        ustDortgen(top, q.map(v => top.tepe(v[0], yz, v[1], beyaz)), q);
      }
    }
  }
}

function kavsakIcinde(kv, x, z) { for (const j of kv) { const dx = j.x - x, dz = j.z - z; if (dx * dx + dz * dz < j.r * j.r) return true; } return false; }

function yolCizgileri(isler, dizin) {
  const kv = kavsakNoktalari(dizin);
  const baskaYolda = yuzeyDizini(dizin);
  // orta çizgi rengi ülkeye göre: varsayılan beyaz (Viyana düzeni), ABD/Kanada sarı (ulke.js)
  const beyaz = rolNo('seritCizgi'), sari = cizgiKurali.ortaSari ? rolNo('ortaCizgi') : beyaz;
  for (const is of isler) {
    const { hedefTop: t, pts, ys, g, sinif, yariGen, tekYon } = is;
    const yakin = kv.filter(j => { for (const q of pts) if (Math.abs(q[0] - j.x) < j.r + 30 && Math.abs(q[1] - j.z) < j.r + 30) return true; return false; });
    const disari = (x, z, dx = 0, dz = 0) => !kavsakIcinde(yakin, x, z) && !baskaYolda(x, z, dx, dz, is.dizinIdx, !!is.kopru);
    const lanes = Math.max(1, Math.round((yariGen * 2) / (SINIF[sinif] || SINIF.minor)[4]));
    const icKenar = yariGen - 0.35;
    // 1 Ara 2026 (referans: şerit düzeyi navigasyon görseli): çizgiler 20 cm (kenar) / 15 cm (şerit), yüksek kontrast
    const kw = sinif === 'minor' ? 0.06 : 0.10;
    surekliY(t, pts, ys, g, icKenar, 0.02, kw, beyaz, disari); surekliY(t, pts, ys, g, -icKenar, 0.02, kw, beyaz, disari);
    if (tekYon) {
      for (let k = 1; k < lanes; k++) kesikliY(t, pts, ys, g, -yariGen + k * (2 * yariGen / lanes), 0.02, 0.075, beyaz, 3, 4.5, disari);
    } else {
      if (sinif === 'minor') kesikliY(t, pts, ys, g, 0, 0.02, 0.07, sari, 3, 5, disari);
      else { surekliY(t, pts, ys, g, 0.12, 0.02, 0.06, sari, disari); surekliY(t, pts, ys, g, -0.12, 0.02, 0.06, sari, disari); }
      const yon = Math.max(1, Math.round(lanes / 2));
      for (let k = 1; k < yon; k++) { const o = k * (yariGen / yon); kesikliY(t, pts, ys, g, o, 0.02, 0.075, beyaz, 3, 4.5, disari); kesikliY(t, pts, ys, g, -o, 0.02, 0.075, beyaz, 3, 4.5, disari); }
    }
    // dur çizgisi: bu yol daha üst sınıflı bir yola bağlanıyorsa, kavşak dairesinin kenarında, kavşağa GELEN şerit(ler) boyunca
    if (is.donerKavsak) continue;
    const sira = SIRA[sinif] || 0;
    for (const uc of [0, pts.length - 1]) {
      const p = pts[uc];
      const j = yakin.find(j => Math.hypot(j.x - p[0], j.z - p[1]) < 0.6);
      if (!j) continue;
      const q = pts[uc === 0 ? 1 : pts.length - 2];
      let ux = p[0] - q[0], uz = p[1] - q[1]; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;   // kavşağa doğru
      if (tekYon && ((uc === 0) !== !!is.ters)) continue;   // tek yönde yalnız kavşağa giden uç
      // şerit yön okları: kavşağa 14 m kala, kavşağa gelen her şeridin ortasında beyaz düz ok (ana yollar)
      if (sinif !== 'minor') {
        let topUz = 0; for (let i = 1; i < pts.length; i++) topUz += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (topUz > j.r + 40) {
          // gerçek dönüş şeritleri (OSM turn:lanes): kavşağa giden yöndeki şeritler soldan sağa
          const gercek = donusSeritleri(is.p, tekYon, uc === pts.length - 1);
          const gelen = gercek ? gercek.length : tekYon ? lanes : Math.max(1, Math.round(lanes / 2));
          const sol = cizgiKurali.solTrafik;
          const bas = tekYon ? -yariGen : (sol ? -yariGen : 0), genS = (tekYon ? 2 * yariGen : yariGen) / gelen;
          const kollu = j.set.size >= 3;   // dönüş olanağı: ≥3 kollu kavşak
          const yy = ys[uc] + 0.025;
          for (const mesafe of [14, 30]) {
            if (topUz < j.r + mesafe + 10) continue;
            const ox = j.x - ux * (j.r + mesafe), oz = j.z - uz * (j.r + mesafe);
            for (let k = 0; k < gelen; k++) {
              const o = bas + (k + 0.5) * genS;
              // gidiş yönünde sağ = (-uz, ux); k=0 en soldaki gelen şerit (çift yönde orta çizgiye bitişik), k=gelen-1 en sağ
              const tur = gercek ? gercek[k] : !kollu ? 'duz' : (gelen === 1 ? 'duz' : k === 0 ? 'sol' : k === gelen - 1 ? 'sag' : 'duz');
              if (!tur) continue;
              yonOku(t, ox + (-uz) * o, yy, oz + ux * o, ux, uz, beyaz, tur);
            }
          }
        }
      }
      // yaya geçidi: ≥3 kollu kavşakta (otoyol/trunk hariç, kavşak yarıçapı ≥4 m) dur çizgisinin kavşak tarafında zebra
      if (ZEBRA && !is.p?.osm && j.set.size >= 3 && j.r >= 4 && sinif !== 'motorway' && sinif !== 'trunk' && sinif !== 'track') {   // kendi verimizde gerçek geçitler ayrı çizilir
        const sagX = -uz, sagZ = ux, yz = ys[uc] + 0.03;
        const a0 = tekYon ? -yariGen + 0.3 : -yariGen + 0.3, a1 = yariGen - 0.3;   // yolun tam eni (iki yön birlikte)
        const d0 = j.r - 0.6, d1 = j.r - 3.2;                                        // kavşağa doğru 2,6 m derinlik
        for (let a = a0; a + 0.5 <= a1; a += 1.0) {
          const q = [[a, d0], [a + 0.5, d0], [a + 0.5, d1], [a, d1]].map(([yan, il]) => [j.x - ux * il + sagX * yan, j.z - uz * il + sagZ * yan]);
          ustDortgen(t, q.map(v => t.tepe(v[0], yz, v[1], beyaz)), q);
        }
      }
      if (j.enUst <= sira) continue;
      const cx = j.x - ux * j.r, cz = j.z - uz * j.r;
      const sagX = -uz, sagZ = ux;                           // gidiş yönünün sağı (x doğu, z güney)
      const a0 = tekYon ? -yariGen + 0.3 : 0.15, a1 = yariGen - 0.3;
      const y = ys[uc] + 0.025, w = 0.25;
      const p0 = [cx + sagX * a0, cz + sagZ * a0], p1 = [cx + sagX * a1, cz + sagZ * a1];
      const i0 = t.tepe(p0[0] - ux * w, y, p0[1] - uz * w, beyaz), i1 = t.tepe(p1[0] - ux * w, y, p1[1] - uz * w, beyaz);
      const i2 = t.tepe(p1[0] + ux * w, y, p1[1] + uz * w, beyaz), i3 = t.tepe(p0[0] + ux * w, y, p0[1] + uz * w, beyaz);
      ustDortgen(t, [i0, i1, i2, i3], [[p0[0] - ux * w, p0[1] - uz * w], [p1[0] - ux * w, p1[1] - uz * w], [p1[0] + ux * w, p1[1] + uz * w], [p0[0] + ux * w, p0[1] + uz * w]]);
    }
  }
}

// Yola boyalı ok: (x,z) okun ortası, (ux,uz) yön; gövde 3,2 m × 0,24 m + üçgen baş 1,4 m × 1,0 m (gerçek yol oku ölçüsü).
// tur: 'duz' | 'sol' | 'sag' — dönüş oklarında düz gövdeye ek olarak yana kıvrılan ikinci baş (sol+düz / sağ+düz).
function yonOku(top, x, y, z, ux, uz, rol, tur = 'duz') {
  const sx = -uz, sz = ux;   // gidiş yönünün sağı
  const P = (ileri, yan) => [x + ux * ileri + sx * yan, z + uz * ileri + sz * yan];
  const ucgen = (b) => {
    const i = b.map(q => top.tepe(q[0], y, q[1], rol));
    const ny = (b[1][1] - b[0][1]) * (b[2][0] - b[0][0]) - (b[1][0] - b[0][0]) * (b[2][1] - b[0][1]);
    if (ny >= 0) top.ucgen(i[0], i[1], i[2]); else top.ucgen(i[2], i[1], i[0]);
  };
  const g = [P(-2.2, -0.12), P(1.0, -0.12), P(1.0, 0.12), P(-2.2, 0.12)];
  ustDortgen(top, g.map(q => top.tepe(q[0], y, q[1], rol)), g);
  ucgen([P(1.0, -0.5), P(2.4, 0), P(1.0, 0.5)]);
  if (tur === 'sol' || tur === 'sag') {
    const d = tur === 'sag' ? 1 : -1;
    // gövdenin ortasından yana çıkan kol (0,9 m) + yana bakan baş
    const k = [P(-0.6, 0), P(0.2, d * 0.95), P(-0.2, d * 1.05), P(-1.0, d * 0.1)];
    ustDortgen(top, k.map(q => top.tepe(q[0], y, q[1], rol)), k);
    ucgen([P(0.5, d * 0.65), P(-0.35, d * 1.7), P(-0.8, d * 0.9)]);
  }
}

// Sürekli ince çizgi: yol eksenine [ofset] m paralel, virajı izler (gönye çarpanıyla), yUst üstünde
function surekliY(top, pts, ys, g, ofset, yUst, yariGen, rol, disari = null) {
  // kavşak içinde kalan tepe noktalarında şerit kesilir; çizgi ≤ 2 m adımla örneklenir ki kesim kavşak kenarına yakın olsun
  const ince = [], inceY = [];
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) { const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)); for (let k = 1; k < n; k++) { const t = k / n; ince.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); inceY.push(ys[i - 1] + (ys[i] - ys[i - 1]) * t); } }
    ince.push(pts[i]); inceY.push(ys[i]);
  }
  const gg = gonyeler(ince);
  const hat = ofsetle(ince, gg, ofset);
  let oL = -1, oR = -1;
  for (let i = 0; i < hat.length; i++) {
    if (disari) { const o = hat[Math.max(0, i - 1)], n = hat[Math.min(hat.length - 1, i + 1)]; if (!disari(hat[i][0], hat[i][1], n[0] - o[0], n[1] - o[1])) { oL = oR = -1; continue; } }
    const [mx, mz, c] = gg[i];
    const w = yariGen * Math.min(c, 2);
    const L = top.tepe(hat[i][0] + mx * w, inceY[i] + yUst, hat[i][1] + mz * w, rol);
    const R = top.tepe(hat[i][0] - mx * w, inceY[i] + yUst, hat[i][1] - mz * w, rol);
    if (oL >= 0) { top.ucgen(oL, oR, R); top.ucgen(oL, R, L); }
    oL = L; oR = R;
  }
}

// Kesikli ince çizgi (yükseklik enterpolasyonlu): ofset yana, yUst üstüne
function kesikliY(top, pts, ys, g, ofset, yUst, yariGen, rol, cizgi, bosluk, disari = null) {
  const hat = ofsetle(pts, g, ofset);
  const uz = [0];
  for (let i = 1; i < hat.length; i++) uz.push(uz[i - 1] + Math.hypot(hat[i][0] - hat[i - 1][0], hat[i][1] - hat[i - 1][1]));
  const toplam = uz[uz.length - 1];
  const nokta = (s) => {
    for (let i = 1; i < hat.length; i++) if (uz[i] >= s) {
      const t = (uz[i] - uz[i - 1]) > 0 ? (s - uz[i - 1]) / (uz[i] - uz[i - 1]) : 0;
      return [hat[i - 1][0] + (hat[i][0] - hat[i - 1][0]) * t, hat[i - 1][1] + (hat[i][1] - hat[i - 1][1]) * t, ys[i - 1] + (ys[i] - ys[i - 1]) * t];
    }
    const s2 = hat.length - 1; return [hat[s2][0], hat[s2][1], ys[s2]];
  };
  for (let s = 0; s < toplam; s += cizgi + bosluk) {
    const a = nokta(s), b = nokta(Math.min(toplam, s + cizgi));
    if (disari && (!disari(a[0], a[1], b[0] - a[0], b[1] - a[1]) || !disari(b[0], b[1], b[0] - a[0], b[1] - a[1]))) continue;
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    const nx = dz / l * yariGen, nz = -dx / l * yariGen;
    const i0 = top.tepe(a[0] + nx, a[2] + yUst, a[1] + nz, rol), i1 = top.tepe(a[0] - nx, a[2] + yUst, a[1] - nz, rol);
    const i2 = top.tepe(b[0] - nx, b[2] + yUst, b[1] - nz, rol), i3 = top.tepe(b[0] + nx, b[2] + yUst, b[1] + nz, rol);
    top.dortgen(i3, i2, i1, i0);
  }
}

// ---------- Katlı yollar ----------
const KAT_YUK = 6.8;   // üst geçit: 5,5 m serbest yükseklik + tabliye
export const rampaUzunlugu = (H) => Math.max(50, Math.min(260, H / 0.06));
const yumus = (t) => t * t * (3 - 2 * t);
export function rampaYuksekligi(q, kaynaklar) {
  let h = 0;
  for (const s of kaynaklar) { const d = Math.hypot(q[0] - s.m[0], q[1] - s.m[1]), L = rampaUzunlugu(s.H); if (d < L) h = Math.max(h, s.H * yumus(1 - d / L)); }
  return h;
}
function kesisir(a, b, c, d) {
  const yon = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return ((yon(c, d, a) > 0) !== (yon(c, d, b) > 0)) && ((yon(a, b, c) > 0) !== (yon(a, b, d) > 0));
}
// Ön hesap (karo pikseli, OSM düğümleri aynı piksele düşer): altından başka yol geçen köprü = üst geçit → H = kat × 6,8 m;
// köprü uçlarına bağlanan yollar rampa kaynağı alır, kısa yaklaşma parçalarında kaynak bir sonraki parçaya da yayılır (2 adım).
// kopruIpucu: karolar arası köprü yükseklik haritası (anahtar = yerel konum / 2 m → H). Karo sınırında kesilen köprünün
// altından geçen yol yalnız komşu karodaysa bu karoda köprü yerde kalıyordu (karo dikişinde tabliye kopuk).
export const ipucuAnahtar = (m) => Math.round(m[0] / 2) + ',' + Math.round(m[1] / 2);
export function katliYollar(zincir, donustur, yuk = null, kopruIpucu = null) {
  const kopruH = new Map(), kaynak = new Map(), altYollar = new Set(), altNokta = new Map();
  const yollar = zincir.filter(o => o.tur === 2 && yolSinifi(o.ozellikler) && o.ozellikler.class !== 'path' && o.ozellikler.class !== 'rail' && o.ozellikler.class !== 'transit');
  const kopruler = yollar.filter(o => o.ozellikler.brunnel === 'bridge');
  if (!kopruler.length) return { kopruH, kaynak, altNokta, yeni: [] };
  const anahtar = (q) => Math.round(q[0]) + ',' + Math.round(q[1]);
  const uclar = new Map();
  for (const k of kopruler) {
    const kat = Number.isFinite(+k.ozellikler.layer) ? Math.max(1, +k.ozellikler.layer) : 1;
    // altından geçen (köprü olmayan ya da daha alt katlı) yol var mı?
    // köprünün ÜSTÜNDEN geçtiği tüm yollar toplanır (altYollar): bunlar asla yaklaşma rampası olmaz (2 Ara 2026: üst geçidin
    // altından geçen D685, bağlantı yolu üzerinden "rampa" sayılıp yükseliyor, arazi de yolun üstüne çıkıyordu)
    // Köprü yüksekliği (Serkan 2 Ara 2026, dere köprüsü havada çiziliyordu): altından geçen yol varsa gereken boşluk
    // kat × 6,8 m'dir; ama vadi/dere yatağı bu boşluğun bir kısmını zaten sağlar (tabliye uçları arasındaki düz çizgi ile
    // geçiş noktasındaki arazi farkı). Yalnız EKSİK kalan kadar yükseltilir; 1,5 m'den azsa hiç yükseltilmez.
    // Tarla yolu (track) ve patika köprüyü yükseltmez (dere boyunca köprünün altından geçen tarla yolu yüzünden köprü
    // 6,8 m havada kalıyor, yaklaşma yolları yerde kalıyordu).
    const adaylar = [];
    // köprü uçlarına bağlanan yol altından geçemez (aynı seviyede birleşir); karo pikseline yuvarlanan çizgi uçta köprüyü
    // bir piksel "kesebiliyor" → eskiden her dere köprüsü üst geçit sayılıp 6,8 m havaya kalkıyordu (Serkan 2 Ara, Beyağaç)
    const kUclar = []; for (const c of k.geometri) if (c.length) kUclar.push(c[0], c[c.length - 1]);
    // 8 Ara: bağlantı yalnız köprü UÇLARINDA değil, köprü çizgisinin HERHANGİ bir düğümünde de olur (kol tabliyenin ortasından
    // ayrılır). Eskiden ortadan ayrılan kol köprüyü "kesiyor" sayılıp altından geçen yol (altYol) oluyordu: eğim almıyor,
    // düzleştirilip köprünün altında yerde çiziliyordu (Serkan "köprüden inen kavşaklar kötü").
    const kDugum = []; for (const c of k.geometri) for (const q of c) kDugum.push(q);
    const bagli = (o) => o.geometri.some((d) => d.some((q) => kUclar.some((u) => Math.abs(u[0] - q[0]) <= 3 && Math.abs(u[1] - q[1]) <= 3)))
      || o.geometri.some((d) => [d[0], d[d.length - 1]].some((q) => kDugum.some((u) => Math.abs(u[0] - q[0]) <= 1 && Math.abs(u[1] - q[1]) <= 1)));
    for (const o of yollar) {
      // 8 Ara (Serkan, Tepebaşı "bu parça havada"): altından TÜNEL/alt geçit geçen köprü zemin hizasındadır, yükseltilmez
      if (o === k || o.ozellikler.class === 'track' || o.ozellikler.brunnel === 'tunnel' || +o.ozellikler.layer < 0 || bagli(o)) continue;
      const ok = o.ozellikler.brunnel === 'bridge' ? (Number.isFinite(+o.ozellikler.layer) ? +o.ozellikler.layer : 1) : 0;
      if (ok >= kat) continue;
      let nokta = null;
      for (const c of k.geometri) {
        for (let i = 1; i < c.length && !nokta; i++) for (const d of o.geometri) {
          for (let j = 1; j < d.length; j++) if (kesisir(c[i - 1], c[i], d[j - 1], d[j])) { nokta = { p: [(d[j - 1][0] + d[j][0]) / 2, (d[j - 1][1] + d[j][1]) / 2], c, i }; break; }
          if (nokta) break;
        }
        if (nokta) break;
      }
      if (nokta) adaylar.push([o, nokta]);
    }
    let gerek = 0;
    for (const [, n] of adaylar) {
      let bosluk = 0;
      if (yuk) {
        const c = n.c, m = c.map((q) => donustur(q[0], q[1]));
        let top = 0, kad = 0; const L = [0];
        for (let i = 1; i < m.length; i++) { top += Math.hypot(m[i][0] - m[i - 1][0], m[i][1] - m[i - 1][1]); L.push(top); }
        const pm = donustur(n.p[0], n.p[1]);
        kad = L[n.i - 1] + Math.hypot(pm[0] - m[n.i - 1][0], pm[1] - m[n.i - 1][1]);
        const y0 = yuk(m[0][0], m[0][1]), y1 = yuk(m[m.length - 1][0], m[m.length - 1][1]);
        const tabliye = y0 + (y1 - y0) * Math.min(1, kad / (top || 1));
        bosluk = Math.max(0, tabliye - yuk(pm[0], pm[1]));
      }
      gerek = Math.max(gerek, kat * KAT_YUK - bosluk);
    }
    const ust = gerek >= 1.5;
    const H = ust ? Math.min(kat * KAT_YUK, gerek) : 0;
    if (ust) for (const [o, n] of adaylar) { altYollar.add(o); const l = altNokta.get(o) || []; const gp = n.p.slice(); gp.H = H; l.push(gp); altNokta.set(o, l); }
    kopruH.set(k, H);
    if (H > 0) for (const c of k.geometri) for (const q of [c[0], c[c.length - 1]]) { const a = anahtar(q), e = uclar.get(a); if (!e || e.H < H) uclar.set(a, { H, m: donustur(q[0], q[1]) }); }
  }
  // KURAL (8 Ara, Serkan "köprü üst geçit kopuk"): uzun viyadük OSM'de birkaç köprü parçasıdır; yalnız altından yol geçen parça
  // yükseliyor, bitişik köprü parçası yerde kalıp tabliye havada kesiliyordu. Uç uca bağlı köprü parçaları aynı tabliye
  // yüksekliğini alır (dalga dalga, 6 adım); yaklaşma rampası zincirin en dış ucunda başlar.
  // komşu karodan gelen yükseklik: bu karoda altından geçen yol bulunamayan köprünün ucu komşudaki yükseltilmiş köprünün
  // ucuyla çakışıyorsa (±2 m) aynı H
  if (kopruIpucu && kopruIpucu.size) for (const k of kopruler) {
    if ((kopruH.get(k) || 0) > 0) continue;
    let H = 0;
    for (const c of k.geometri) for (const q of [c[0], c[c.length - 1]]) { const m = donustur(q[0], q[1]), bx = Math.round(m[0] / 2), bz = Math.round(m[1] / 2);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) H = Math.max(H, kopruIpucu.get((bx + i) + ',' + (bz + j)) || 0); }
    if (H > 0) { kopruH.set(k, H); for (const c of k.geometri) for (const q of [c[0], c[c.length - 1]]) { const a = anahtar(q), e = uclar.get(a); if (!e || e.H < H) uclar.set(a, { H, m: donustur(q[0], q[1]) }); } }
  }
  {
    const kUc = (k) => { const l = []; for (const c of k.geometri) if (c.length) l.push(c[0], c[c.length - 1]); return l; };
    const yakin = (a, b) => Math.abs(a[0] - b[0]) <= 3 && Math.abs(a[1] - b[1]) <= 3;
    for (let adim = 0; adim < 6; adim++) {
      let degisti = false;
      for (const k of kopruler) {
        const H = kopruH.get(k) || 0; if (H <= 0) continue;
        const uk = kUc(k);
        for (const o of kopruler) {
          if (o === k || (kopruH.get(o) || 0) >= H) continue;
          if (!kUc(o).some((q) => uk.some((u) => yakin(q, u)))) continue;
          kopruH.set(o, H); degisti = true;
          for (const c of o.geometri) for (const q of [c[0], c[c.length - 1]]) { const a = anahtar(q), e = uclar.get(a); if (!e || e.H < H) uclar.set(a, { H, m: donustur(q[0], q[1]) }); }
        }
      }
      if (!degisti) break;
    }
    // iç eklemler (iki köprü parçasının buluştuğu uç) rampa başlatmaz: yalnız köprü olmayan yolun bağlandığı uçlar kalır
    for (const [a] of [...uclar]) {
      let kopruSay = 0;
      for (const k of kopruler) if ((kopruH.get(k) || 0) > 0 && kUc(k).some((q) => anahtar(q) === a)) kopruSay++;
      if (kopruSay >= 2) uclar.delete(a);
    }
  }
  // KURAL (8 Ara, Serkan "köprüye çıkan eğim eksik, köprüden inen kavşaklar kötü"): bağlantı yolu (rampa, kol) çoğu zaman
  // köprünün UCUNA değil ORTASINDAKİ bir düğüme bağlanır (OSM yolu kavşakta bölmez). Eskiden yalnız köprü uçları rampa
  // kaynağıydı → tabliyenin ortasından ayrılan kol yerde kalıyor, köprünün altında çiziliyordu. Ucu yükseltilmiş bir köprünün
  // herhangi bir parçasına (±2 px) değen köprü olmayan yol da o noktada tabliye yüksekliğiyle rampa kaynağı alır.
  {
    const parcalar = [];
    // yalnız köprünün DÜĞÜMLERİ (OSM ortak düğüm = gerçek bağlantı). Çizgi üstü yakınlık yetmez: köprünün altındaki yer
    // kavşağında biten yol da tabliye çizgisine değer görünür ve yanlışlıkla tabliyeye kaldırılıyordu (8 Ara: üst üste iki yol)
    for (const k of kopruler) { const H = kopruH.get(k) || 0; if (H <= 0) continue; for (const c of k.geometri) for (const q of c) parcalar.push([q, q, H]); }
    if (parcalar.length) for (const o of yollar) {
      if (o.ozellikler.brunnel === 'bridge' || o.ozellikler.brunnel === 'tunnel') continue;
      for (const c of o.geometri) for (const q of [c[0], c[c.length - 1]]) {
        const a = anahtar(q); if (uclar.has(a)) continue;
        let H = 0;
        for (const [p0, p1, h] of parcalar) {
          const dx = p1[0] - p0[0], dz = p1[1] - p0[1], l2 = dx * dx + dz * dz;
          const t = l2 > 0 ? Math.max(0, Math.min(1, ((q[0] - p0[0]) * dx + (q[1] - p0[1]) * dz) / l2)) : 0;
          if (Math.hypot(p0[0] + dx * t - q[0], p0[1] + dz * t - q[1]) <= 1 && h > H) H = h;
        }
        if (H > 0) uclar.set(a, { H, m: donustur(q[0], q[1]) });
      }
    }
  }
  let dalga = uclar;
  for (let adim = 0; adim < 3 && dalga.size; adim++) {
    const yeni = new Map();
    for (const o of yollar) {
      // başka bir köprünün altından geçen yol (altYol) yalnız köprüye DOĞRUDAN bağlıysa (adım 0: kavşak kolu tabliyeden iner)
      // eğim alır; bağlantı yolu üzerinden yayılan rampa almaz (2 Ara: D685 bağlantı yolu yüzünden yükseliyordu). Geçiş
      // noktasında yükseklik üstteki tabliyenin altında boşluk kalacak şekilde kırpılır (yolInsaAdim).
      if (o.ozellikler.brunnel === 'bridge' || o.ozellikler.brunnel === 'tunnel' || (adim > 0 && altYollar.has(o))) continue;
      for (const c of o.geometri) for (const [uc, obur] of [[c[0], c[c.length - 1]], [c[c.length - 1], c[0]]]) {
        const e = dalga.get(anahtar(uc)); if (!e) continue;
        const l = kaynak.get(o) || []; if (l.includes(e)) continue;
        l.push(e); kaynak.set(o, l);
        const om = donustur(obur[0], obur[1]);
        if (Math.hypot(om[0] - e.m[0], om[1] - e.m[1]) < rampaUzunlugu(e.H) * 0.9) yeni.set(anahtar(obur), e);   // rampa bu parçada bitmiyor → devam
      }
    }
    dalga = yeni;
  }
  // yükseltilmiş köprü uçları ipucu haritasına; yeni eklenenler bildirilir (komşu karo eskiyse yeniden kurulur)
  const yeni = [];
  if (kopruIpucu) for (const [k, H] of kopruH) { if (H <= 0) continue; for (const c of k.geometri) for (const q of [c[0], c[c.length - 1]]) { const a = ipucuAnahtar(donustur(q[0], q[1])); if ((kopruIpucu.get(a) || 0) < H) { kopruIpucu.set(a, H); yeni.push(a); } } }
  return { kopruH, kaynak, altNokta, yeni, altYollar };
}
// Köprü: iki yanda 0,9 m korkuluk + 1,2 m tabliye yanı; yükselen rampa: yol kenarından zemine dolgu duvarı
function kopruYanlari(top, pts, ys, g, yariGen, ek, kopru, yuk) {
  const rolK = rolNo('refujKenar'), rolD = rolNo('kopruAyak');
  for (const yon of [1, -1]) {
    let o = null;
    for (let i = 0; i < pts.length; i++) {
      const [mx, mz, c] = g[i];
      const w = (yariGen + BORDUR) * Math.min(c, 2) * yon;
      const x = pts[i][0] + mx * w, z = pts[i][1] + mz * w, y = ys[i];
      const yukseklik = ek ? ek[i] : 0;
      const altY = kopru ? y - 1.2 : Math.min(y, yuk(x, z) - 0.3);
      const n = { ust: top.tepe(x, y + (kopru ? 0.9 : 0.05), z, rolK), yol: top.tepe(x, y, z, rolD), alt: top.tepe(x, altY, z, rolD), var: kopru || yukseklik > 0.4 };
      if (o && o.var && n.var) {
        if (yon > 0) { top.dortgen(o.yol, n.yol, n.ust, o.ust); top.dortgen(o.alt, n.alt, n.yol, o.yol); }
        else { top.dortgen(o.ust, n.ust, n.yol, o.yol); top.dortgen(o.yol, n.yol, n.alt, o.alt); }
      }
      o = n;
    }
  }
}

// Köprü ayakları: her ~30 m, araziden tabliyeye sekizgen prizma
// (x,z) çevresinde (r + yol yarı genişliği + 1,5 m) tabliyenin en az 2 m altında kalan bir yol yüzeyi var mı (ayak oraya dikilmez)
function altindaYol(dizin, x, z, yUst, r, haric) {
  for (let k = 0; k < dizin.length; k++) {
    const y = dizin[k]; if (k === haric || y.tunel || !y.pts) continue;
    const p = y.pts, w = y.yariGen + r + 1.5;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i];
      if (Math.min(a[0], b[0]) - w > x || Math.max(a[0], b[0]) + w < x || Math.min(a[1], b[1]) - w > z || Math.max(a[1], b[1]) + w < z) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz, t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
      if (Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) > w) continue;
      const yy = y.ys ? y.ys[i - 1] + (y.ys[i] - y.ys[i - 1]) * t : -Infinity;
      if (yy < yUst - 2) return true;
    }
  }
  return false;
}
function kopruAyaklari(top, pts, ys, yariGen, yuk, engel = null) {
  const rol = rolNo('kopruAyak');
  let s = 15, uz = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (s <= uz + l) {
      const t = (s - uz) / l;
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, yUst = ys[i - 1] + (ys[i] - ys[i - 1]) * t - 0.1;
      const yAlt = yuk(x, z) - 1;
      const r = Math.max(0.6, yariGen * 0.35);
      if (engel && engel(x, z, yUst, r)) { s += 6; continue; }   // altta yol var: ayak 6 m kaydırılarak yeniden denenir
      const ilk = top.n;
      for (let k = 0; k < 8; k++) { const aci = k / 8 * Math.PI * 2; top.tepe(x + Math.cos(aci) * r, yAlt, z + Math.sin(aci) * r, rol); top.tepe(x + Math.cos(aci) * r, yUst, z + Math.sin(aci) * r, rol); }
      for (let k = 0; k < 8; k++) { const a0 = ilk + k * 2, b0 = ilk + ((k + 1) % 8) * 2; top.dortgen(a0, b0, b0 + 1, a0 + 1); }
      s += 30;
    }
    uz += l;
  }
}

let _malzeme, _malzemeK, _tunelM;
export const solgunRenk = { value: new THREE.Color(0x5E6889) };
// Yakın halkanın kapladığı alan (sahne x0,z0,x1,z1). Orta/uzak halka yolları bu alanda ÇİZİLMEZ (Serkan 1 Ara "ikinci bir yol
// var, iki kere çiziliyor"): z12/z11 sadeleştirilmiş kopya, yakın (z14) yolun yanında kayık ve yamaçta farklı yükseklikte görünüyordu.
export const yakinKutu = { value: new THREE.Vector4(1e9, 1e9, -1e9, -1e9) };
function kutudaGizle(m) {
  const onceki = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    onceki?.call(m, sh, r);
    sh.uniforms.uYakinKutu = yakinKutu;
    sh.vertexShader = 'varying vec2 vDunyaXZ;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvDunyaXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = 'uniform vec4 uYakinKutu;\nvarying vec2 vDunyaXZ;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif (vDunyaXZ.x > uYakinKutu.x && vDunyaXZ.x < uYakinKutu.z && vDunyaXZ.y > uYakinKutu.y && vDunyaXZ.y < uYakinKutu.w) discard;');
  };
  m.customProgramCacheKey = () => 'yakinKutu';
  return m;
}
// kisalt: orta/uzak halka malzemesi (yakın alanda gizlenir)
export function yolMalzeme(kisalt = false) {
  if (kisalt) { if (!_malzemeK) _malzemeK = kutudaGizle(yeniYolMalzeme()); return _malzemeK; }
  if (!_malzeme) _malzeme = yeniYolMalzeme();
  return _malzeme;
}
function yeniYolMalzeme() {
  let _malzeme;
  {
    _malzeme = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    _malzeme.onBeforeCompile = (sh) => {
      sh.uniforms.uSolgunRenk = solgunRenk;
      // KURAL (8 Ara, Serkan "araba yolun altından gidiyor, görünmüyor"): araç ile kamera arasındaki, aracın ≥ 2,5 m ÜSTÜNDE
      // kalan köprü/viyadük tabliyesi (binalardaki gibi) açılır → alt yoldaki araç ve rota görünür; üstteki yol kesilmez, delinir.
      sh.uniforms.uYKam = { value: binaSaydam.kam }; sh.uniforms.uYArac = { value: binaSaydam.arac }; sh.uniforms.uYYari = binaSaydam.yari;
      sh.vertexShader = 'attribute float solgun;\nvarying float vSolgun;\nvarying vec3 vYolDunya;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSolgun = solgun;\nvYolDunya = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = 'uniform vec3 uSolgunRenk;\nuniform vec3 uYKam; uniform vec3 uYArac; uniform float uYYari;\nvarying float vSolgun;\nvarying vec3 vYolDunya;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uSolgunRenk, vSolgun * 0.65);\nif (vYolDunya.y > uYArac.y + 3.5 && vYolDunya.y < uYKam.y) { vec3 a = uYArac + vec3(0.0, 1.0, 0.0), d = uYKam - a; float t = clamp(dot(vYolDunya - a, d) / max(1.0, dot(d, d)), 0.0, 1.0); if (t > 0.0 && t < 0.98 && distance(vYolDunya, a + d * t) < max(uYYari * 1.3, mix(9.0, 20.0, t))) discard; }');
    };    yolDokusuEkle(_malzeme);
  }
  return _malzeme;
}
let _kenarM, _kenarMK, _tunelMK, _bitkiM;
function bitkiMalzeme() { if (!_bitkiM) _bitkiM = kameraYakiniGizle(new THREE.MeshLambertMaterial({ vertexColors: true })); return _bitkiM; }
function kenarMalzeme(kisalt = false) {
  if (kisalt) { if (!_kenarMK) _kenarMK = kutudaGizle(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, depthWrite: false })); return _kenarMK; }
  if (!_kenarM) _kenarM = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, depthWrite: false });
  return _kenarM;
}
function tunelMalzeme(kisalt = false) {
  if (kisalt) { if (!_tunelMK) _tunelMK = kutudaGizle(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.45, depthWrite: false })); return _tunelMK; }
  if (!_tunelM) _tunelM = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.45, depthWrite: false });
  return _tunelM;
}

// Dizinde (x,z)'ye en yakın yol parçası: {d, yon (rad), ad, sinif, y}
export function enYakinYol(dizin, x, z, enCok = 25) {
  let enIyi = null, enKisa = enCok * enCok;
  for (const y of dizin) {
    const pts = y.pts;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9;
      let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
      const px = a[0] + dx * t, pz = a[1] + dz * t;
      const d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < enKisa) { enKisa = d; enIyi = { d: Math.sqrt(d), yon: Math.atan2(dx, -dz), ad: y.ad, sinif: y.sinif, y: y.ys[i - 1] + (y.ys[i] - y.ys[i - 1]) * t, px, pz, yariGen: y.yariGen, oneway: y.oneway === 1 || y.oneway === -1 }; }
    }
  }
  return enIyi;
}

// Yön uyumlu en yakın yol: rota noktası için yalnız rota yönüne paralel (|cos| ≥ 0,9) ve [enCok] m içindeki parçalar.
// Tek yönlü yolda ters yön (cos < 0) reddedilir — rota karşı şeride/yan sokağa atlamasın.
// yRef verilirse yükseklik sürekliliği (Serkan 2 Ara Isparta sürüşü: rota şeridi ana yola paralel, üst geçide çıkan rampaya
// yapışıp havaya kalkıyordu): 1 m'den büyük yükseklik farkı metre başına 4 m yatay uzaklık sayılır
const ARAC_DISI = new Set(['path', 'pedestrian', 'rail', 'transit', 'aerialway', 'ferry']);
export function enYakinYolYonlu(dizin, x, z, ux, uz, enCok = 6, yRef = null) {
  let enIyi = null, enKisa = enCok * enCok, enPuan = Infinity;
  const ul = Math.hypot(ux, uz) || 1;
  for (const y of dizin) {
    // 7 Ara: araç yaya yoluna/kaldırıma/raya oturmaz — İstanbul'da kaldırımlar ayrı 'path' olarak çizili; rota şeridi 3–5 m
    // yandaki kaldırıma tutunup zikzak yapıyor ve daralıyordu
    if (y.tunel || ARAC_DISI.has(y.sinif)) continue;
    const pts = y.pts, tek = y.oneway === 1 || y.oneway === -1, ters = y.oneway === -1;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9, l = Math.sqrt(l2);
      let cos = (dx * ux + dz * uz) / (l * ul); if (ters) cos = -cos;
      if (tek ? cos < 0.9 : Math.abs(cos) < 0.9) continue;
      let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t));
      const px = a[0] + dx * t, pz = a[1] + dz * t;
      const d = (px - x) ** 2 + (pz - z) ** 2;
      if (d >= enKisa) continue;
      const yy = y.ys[i - 1] + (y.ys[i] - y.ys[i - 1]) * t;
      const puan = Math.sqrt(d) + (yRef == null ? 0 : Math.max(0, Math.abs(yy - yRef) - 1) * 4);
      if (puan < enPuan) { enPuan = puan; enIyi = { d: Math.sqrt(d), y: yy, px, pz, yariGen: y.yariGen, oneway: tek, kopru: y.kopru, ustte: !!(y.kopru || (y.rampa && Math.max(y.rampa[i - 1] || 0, y.rampa[i] || 0) >= 0.5)) }; }
    }
  }
  return enIyi;
}
