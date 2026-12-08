import { asfaltPuruz } from './doku.js';
import { ZeminCizim, ZC } from './zemincizim.js';
import { N8AOPass } from 'n8ao';
import { Trafik } from './trafik.js';
import { kuralAyarla, cizgiKurali } from './ulke.js';
// Kalynda Drive 3D harita motoru — giriş noktası. window.KD API'sini kurar (KOPRU.md), köprüye DriveUyg ile ileti gönderir.
// Bileşenler: arazi (Terrarium), karo halkaları (OpenFreeMap MVT → yollar/binalar/örtü/adlar), etiketler, noktalar (R2),
// araç imleci, kamera, rota, hava, gökyüzü, pusula/atıf katmanı.
import * as THREE from 'three';
import { dokuAdim, islaklik } from './doku.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Yerel } from './koord.js';
import { KaroYonetici } from './karo.js';
import { Arazi } from './arazi.js';
import { Arac } from './arac.js';
import { Kamera } from './kamera.js';
import { Hava } from './hava.js';
import { Meteo3D } from './meteo3d.js';
import { Rota } from './rota.js';
import { Etiketler } from './etiket.js';
import { Pusula } from './pusula.js';
import { Noktalar } from './nokta.js';
import { YonLevhalari } from './yonlevha.js';
import { agacTema, suMalzeme, binaSaydam } from './bina.js';
import { renk } from './renk.js';
import { paletAyarla, palet } from './renk.js';
import { agacPalet, binaAyar } from './bina.js';
import { solgunRenk } from './yol.js';
import { genisleme } from './rota.js';
import { yolAdiGuncelle } from './yoladi.js';
import { Gokyuzu } from './gokyuzu.js';
import { Radar } from './radar.js';
import { KALITELER, kaliteCoz, birKademeDusuk } from './kalite.js';

const FPS_TAVAN = 30;   // en düşük sürüş tavanı; cihaz kaldırırsa 60'a çıkılır (this.fpsTavan, 7 Ara "yıldırım gibi akıcı")

export function gonder(obj) {
  const s = JSON.stringify(obj);
  try { if (window.DriveUyg?.postMessage) { window.DriveUyg.postMessage(s); return; } } catch { /* tarayıcı */ }
  console.log('[KD→Flutter]', s);
  window.dispatchEvent(new CustomEvent('kd-ileti', { detail: obj }));
}

const YON_LEVHA = false;   // kavşak yön levhaları — Serkan 2 Ara gece "tabelaları kaldır"
export class Motor {
  constructor(canvas) {
    this.canvas = canvas;
    Object.assign(canvas.style, { webkitTouchCallout: 'none', userSelect: 'none', webkitUserSelect: 'none', touchAction: 'none' });
    // logarithmicDepthBuffer: yollar/kavşaklar santimetre farkla üst üste; uzakta (yüzlerce m) derinlik çözünürlüğü yetmeyip
    // kavşakta titreme/tırtık oluyordu (Serkan 30 Kas "köşeli kavşak"). Logaritmik derinlik tüm mesafelerde ayırır.
    // 7 Ara hız: logaritmik derinlik her pikselde gl_FragDepth yazar → GPU'nun erken derinlik elemesi (early-Z) kapanır, telefonda
    // en pahalı kalem. EXT_clip_control varsa ters derinlik (reversed-Z, kayan noktalı) aynı uzak hassasiyeti early-Z'yi bozmadan verir;
    // yoksa eski logaritmik yola düşülür (görüntü aynı).
    const tersZ = (() => { try { const c = document.createElement('canvas').getContext('webgl2'); const v = !!c?.getExtension('EXT_clip_control'); c?.getExtension('WEBGL_lose_context')?.loseContext(); return v; } catch { return false; } })();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', reversedDepthBuffer: tersZ, logarithmicDepthBuffer: !tersZ });
    this.tersZ = tersZ;
    this.kaliteTercih = 'oto'; this.kalite = KALITELER[kaliteCoz('oto')];
    this.renderer.setPixelRatio(Math.min(this.kalite.pixelRatioMax, window.devicePixelRatio || 1));
    this.renderer.setClearColor(0x0B1030);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;   // three 0.187: PCFSoft kaldırıldı (PCF artık yumuşak)
    // Oyun görünümü (Serkan 30 Kas "3D derinlik yok, ışık parlama"): sinematik ton eşleme + parlak yüzeylerde bloom
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;   // 2 Ara akşam: 1,55 renkleri yıkıyordu (düz, soluk görünüm); ortam gölgesiyle birlikte daha derin
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.sahne = new THREE.Scene();
    this.kamera = new Kamera(canvas, window.innerWidth / window.innerHeight);
    this.hava = new Hava(this.sahne);
    this.gokyuzu = new Gokyuzu(this.sahne, this.hava);
    this.meteo = new Meteo3D(this.sahne);
    this.radar = new Radar();
    this.radar.onDurum = (d) => gonder({ t: 'radar', ...d });
    this.arac = new Arac(this.sahne);
    this.etiketler = new Etiketler(this.sahne);
    this.trafik = new Trafik(this.sahne);   // kameradan tanınan araç/yaya (KD.trafik)
    this.gece = false; this.temaOto = false;
    this.secenek = {};
    this.yerel = null;
    this.karolar = null; this.rota = null; this.arazi = null; this.noktalar = null;
    this.calisiyor = true; this.sonKare = 0;
    this.bekleyenKomutlar = [];
    this.ustBosluk = 0; this.altBosluk = 0;
    this.saatMs = null; this.konumLat = null; this.konumLng = null;

    // taban düzlem (arazi karosu yokken): zemin rengi
    this.zeminM = new THREE.MeshLambertMaterial({ color: renk('zemin', false) });
    this.zemin = new THREE.Mesh(new THREE.PlaneGeometry(80000, 80000), this.zeminM);
    this.zemin.rotation.x = -Math.PI / 2; this.zemin.position.y = -2.5; this.zemin.receiveShadow = true;
    this.sahne.add(this.zemin);

    this.kamera.onKip = (k) => { gonder({ t: 'kamera', kip: k }); this._kipUygula(k); };
    this.kamera.rotaIleri = (ileri) => this.rota?.ileriNokta(ileri) ?? null;
    this.kamera.rotaSinir = () => this.rota?.sinir() ?? null;
    this.kamera.binaMeshleri = () => this._meshler('bina');
    this.pusula = new Pusula(this.kamera);
    this.kamera.onDokun = (px, py) => this._dokun(px, py);
    this.kamera.onUzunBas = (px, py) => this._uzunBas(px, py);
    this._hamDokunma();

    this._boyut();
    window.addEventListener('resize', () => this._boyut());
    this.renderer.setAnimationLoop((t) => this._kare(t));
    this.tema(false);
    this._efektKur();
    this._kaliteUygula(this.kalite, 'cihaz');
  }

  // Kalite ön ayarı (kalite.js): piksel oranı, gölge, parlama, karo halkası ve inşa bütçesi tek yerden.
  kaliteAyarla(tercih) {
    this.kaliteTercih = String(tercih || 'oto').toLowerCase();
    this._kaliteUygula(KALITELER[kaliteCoz(this.kaliteTercih)], this.kaliteTercih === 'oto' ? 'cihaz' : 'secim');
  }
  _kaliteUygula(k, neden) {
    if (!k) return;
    this.kalite = k;
    this.renderer.setPixelRatio(Math.min(this.pilTasarruf ? 1.25 : k.pixelRatioMax, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = k.golge;
    this.hava.golge(k.golge, k.golgeHarita);
    this._bloomIzin = k.bloom;
    this._aoIzin = k.ao;
    if (this._ao) { this._ao.configuration.halfRes = k.ao !== 'tam'; this._ao.configuration.aoSamples = k.ao === 'tam' ? 16 : 10; }
    this._boyut();
    this.karolar?.kaliteAyarla(k);
    this._kaliteDusurmeZamani = performance.now();
    console.log('[perf] kalite ' + k.ad + ' (' + neden + ') pr=' + this.renderer.getPixelRatio());
    gonder({ t: 'kalite', ad: k.ad, neden });
  }

  // Son işlem: RenderPass → UnrealBloom (yarım çözünürlük, mobilde hafif) → OutputPass (ton eşleme + sRGB).
  // Kurulamazsa (eski cihaz / WebGL1) doğrudan çizime düşer.
  _efektKur() {
    try {
      const w = window.innerWidth, h = window.innerHeight;
      this.composer = new EffectComposer(this.renderer);
      this._renderPass = new RenderPass(this.sahne, this.kamera.aktif);
      this._efektKamera = this.kamera.aktif;
      this._bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.3, 0.55, 0.86);
      this.composer.addPass(this._renderPass);
      // Ortam gölgesi (Serkan 2 Ara 2026 "oyun simülatörü gibi, yüksek kalite"): bina dipleri, köşeler, sokak araları,
      // ağaç altları kararır → kutular karton gibi değil hacimli görünür. N8AO logaritmik derinliği destekler.
      // AO açıkken sahneyi N8AO çizer (RenderPass kapanır); renk lacivert tonlu (siyah değil).
      try {
        this._ao = new N8AOPass(this.sahne, this.kamera.aktif, w, h);
        Object.assign(this._ao.configuration, { aoRadius: 9, distanceFalloff: 1.0, intensity: 4.2, color: new THREE.Color(0x1B2250), halfRes: true, aoSamples: 12, denoiseSamples: 6, denoiseRadius: 10, screenSpaceRadius: false, gammaCorrection: false });
        this._ao.enabled = false;
        this.composer.addPass(this._ao);
      } catch (e) { console.warn('AO kurulamadı', e); this._ao = null; }
      this.composer.addPass(this._bloom);
      this.composer.addPass(new OutputPass());
      // Kenar yumuşatma (Serkan 6 Ara: "bina köşeleri tırtıklı"): son işlem zinciri ekranın kendi yumuşatmasını devre dışı bırakır;
      // SMAA çıktı üzerinde çalışır (ton eşlemeden sonra), bina/yol kenarlarını düzeltir.
      try { const pr = this.renderer.getPixelRatio(); this.composer.addPass(new SMAAPass(w * pr, h * pr)); } catch (e) { console.warn('SMAA kurulamadı', e); }
      this.efekt = true;
    } catch (e) { console.warn('efekt kurulamadı', e); this.efekt = false; }
  }

  _boyut() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.kamera.boyut(w, h);
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); this._ao?.setSize?.(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio()); this._bloom?.resolution.set(w / 2, h / 2); }
  }

  // Yerel orijin araç ilk konumu (ya da ilk gelen koordinat)
  _yerelKur(lat, lng) {
    if (this.yerel) return;
    this.yerel = new Yerel(lat, lng);
    this.arazi = new Arazi(this.sahne, this.yerel, this.gece);
    this.zeminCizim = new ZeminCizim(this.renderer); this.zeminCizim.tema(this.gece);
    this.zeminCizim.malzemeyeBagla(this.arazi.malzeme); this.arazi.zeminCizim = this.zeminCizim;
    const yuk = (x, z) => this.arazi.yukseklik(x, z);
    this.arac.yuk = yuk; this.kamera.yuk = yuk;
    this.karolar = new KaroYonetici(this.sahne, this.yerel, this.etiketler, this.arazi, { ...this.secenek, gece: this.gece });
    this.karolar.kaliteAyarla(this.kalite);
    this.karolar.onDurum = (y, b) => gonder({ t: 'karo', yuklenen: y, bekleyen: b });
    this.noktalar = new Noktalar(this.sahne, this.yerel, this.gece);
    this.noktalar.yuk = yuk;
    this.noktalar.enYakinYol = (x, z, r) => this.karolar.enYakinYol(x, z, r);
    this.noktalar.yolDizini = () => this.karolar.yolDizini();
    this.yonLevha = new YonLevhalari(this.sahne, this.gece);
    this.karolar.onYolDizini = () => { clearTimeout(this._noktaZaman); this._noktaZaman = setTimeout(() => { this.noktalar.yenidenKur(); this.zeminCizim?.kirlet(); this.rota?.yenidenKilitle(); this.yonLevha?.kirlet(); }, 800); };
    if (this.secenek.noktaUrl) this.noktalar.ayarla(this.secenek.noktaUrl);
    this.rota = new Rota(this.sahne, this.yerel);
    this.rota.yuk = yuk;
    this.rota.enYakinYol = (x, z, r) => this.karolar.enYakinYol(x, z, r);
    this.rota.enYakinYolYonlu = (x, z, ux, uz, r, yRef) => this.karolar.enYakinYolYonlu(x, z, ux, uz, r, yRef);
    this.rota.zeminCizim = this.zeminCizim;
    this.rota.yolDizini = () => this.karolar.yolDizini();
    this.rota.tema(this.gece);
    for (const f of this.bekleyenKomutlar) f();
    this.bekleyenKomutlar = [];
  }
  _yerelGerek(lat, lng, f) {
    if (!this.yerel) { if (Number.isFinite(lat)) this._yerelKur(lat, lng); else { this.bekleyenKomutlar.push(f); return; } }
    f();
  }

  // ---------- KD API ----------
  ayarla(s) {
    this.secenek = { ...this.secenek, ...s };
    // palet: 'lacivert' | 'gercekci' — değişince tüm sahne yeniden boyanır (tepe renkleri, arazi, zemin yol dokusu, ağaçlar)
    if (s.palet !== undefined) asfaltPuruz.value = s.palet === 'menekse' ? 0.1 : 0.8;
    if (s.palet !== undefined) { const d = s.palet === 'klasik'; binaAyar.desen.value = d ? 1 : 0; if (d !== binaAyar.detay) { binaAyar.detay = d; this.karolar?.hepsiniBosalt(); if (this._sonX != null) this.karolar?.guncelle(this._sonX, this._sonZ, true); } }   // Klasik: kırma çatı + pencere deseni (geometri değişir → karolar yeniden)
    if (s.palet !== undefined && paletAyarla(s.palet)) { agacPalet(); this.tema(s.gece !== undefined ? !!s.gece : this.gece); this.zeminCizim?.kirlet(); this.arazi?.yenidenRenkle?.(); }
    if (s.gece !== undefined) this.tema(!!s.gece);
    if (s.temaOto !== undefined) this.temaOto = !!s.temaOto;
    if (s.dil) { this.etiketler.dil = String(s.dil).toLowerCase(); this.trafik.dil = this.etiketler.dil; }
    if (s.ustBosluk !== undefined || s.altBosluk !== undefined) this.bosluk(s.ustBosluk, s.altBosluk);
    if (s.noktaUrl !== undefined && this.noktalar) this.noktalar.ayarla(s.noktaUrl);
    if (s.imlec) this.imlec(s.imlec);
    if (s.kalite !== undefined) this.kaliteAyarla(s.kalite);
    // bina görünümü: yükseklik çarpanı (0,5–3), saydamlık (0,3–1), köşe yarıçapı (0–5 m; karolar yeniden kurulur), renk şeması
    if (s.binaYukseklik !== undefined) binaAyar.carpan.value = Math.max(0.5, Math.min(3, +s.binaYukseklik || 1));
    if (s.binaOpak !== undefined) binaAyar.opak.value = Math.max(0.3, Math.min(1, +s.binaOpak || 1));
    if (s.esYukselti !== undefined && this.karolar?.arazi?.esYukselti) this.karolar.arazi.esYukselti.value = s.esYukselti ? 1 : 0;
    if (s.binaRenk !== undefined && s.binaRenk !== binaAyar.renk) { binaAyar.renk = String(s.binaRenk); this.karolar?.tema(this.gece); }
    if (s.binaKose !== undefined) { const k = Math.max(0, Math.min(5, +s.binaKose || 0)); if (k !== binaAyar.kose) { binaAyar.kose = k; this.karolar?.hepsiniBosalt(); if (this._sonX != null) this.karolar?.guncelle(this._sonX, this._sonZ, true); } }
    if (s.bulut3d !== undefined) this.bulut3d = !!s.bulut3d;
    if (s.radar !== undefined) this.radar.ayarla(s.radar);
    // pil tasarrufu: kare tavanı 20 (dokunurken 30), piksel oranı en çok 1,25 (3x ekranda ~%80 daha az piksel), parlama/AO kapalı
    if (s.pilTasarruf !== undefined && !!s.pilTasarruf !== !!this.pilTasarruf) {
      this.pilTasarruf = !!s.pilTasarruf;
      this.renderer.setPixelRatio(Math.min(this.pilTasarruf ? 1.25 : this.kalite.pixelRatioMax, window.devicePixelRatio || 1));
      this._boyut();
    }
    if (s.havaEfekt !== undefined) { this.havaKapali = !s.havaEfekt; this.havaAyarla(this._sonHava || { noktalar: [], guncel: null }); }
    if (s.zeminCizim !== undefined) ZC.acik = !!s.zeminCizim;   // deneme: karolar kurulmadan önce verilmeli
    if (s.uydu !== undefined && this.arazi) { this.arazi.uyduAyarla(!!s.uydu, s.uyduUrl); this.karolar?.zeminGoster(!s.uydu); this.pusula?.uyduAtif?.(!!s.uydu); }
    if (s.saat_ms !== undefined) { this.saatMs = Number.isFinite(+s.saat_ms) ? +s.saat_ms : null; this.gokyuzu.saat(this.saatMs); }
    if (this.karolar) this.karolar.ayarla(s);
  }

  bosluk(ust, alt) {
    if (Number.isFinite(ust)) this.ustBosluk = ust;
    if (Number.isFinite(alt)) this.altBosluk = alt;
    this.etiketler.bosluk(this.ustBosluk, this.altBosluk);
    this.pusula.bosluk(this.ustBosluk, this.altBosluk);
  }

  tema(gece) {
    this.zeminCizim?.tema(gece);
    this.gece = !!gece;
    this.hava.tema(this.gece);
    this.gokyuzu.tema(this.gece);
    // 7 Ara 2026 (Serkan: "gündüz renkler çok patlak"): açık paletler (gerçekçi/açık/klasik) gündüz 1,25 pozlamada beyaza
    // yığılıyordu → gündüz 0,92; lacivert palet ve tüm gece görünümleri 1,25'te kalır
    this.renderer.toneMappingExposure = (!this.gece && palet.ad !== 'lacivert') ? 0.92 : 1.25;
    this.arac.tema(this.gece);
    this.etiketler.tema(this.gece);
    this.pusula.tema(this.gece);
    agacTema(this.gece);
    this.zeminM.color.set(renk('zemin', this.gece));
    solgunRenk.value.set(renk('zemin', this.gece));
    this.arazi?.tema(this.gece);
    this.karolar?.tema(this.gece);
    this.noktalar?.tema(this.gece);
    this.yonLevha?.tema(this.gece);
    this.rota?.tema(this.gece);
  }

  // Yol eksenine göre yanal ofset (m, + = gidiş yönünün sağı).
  // 2 Ara 2026 (Serkan, telefonda): ham GPS ofsetine güvenince sağ şeritteki araç sol şeritte görünüyordu — telefon GPS'inin
  // hatası (3–5 m) ve OSM ekseninin kayıklığı bir şerit genişliğinden büyük. Kural: araç gidiş yönünün SAĞ ŞERİDİNDE durur
  // (sol trafik ülkesinde sol şerit); GPS yalnız çok iyi doğrulukta (< 4 m) ve o zaman bile kısmen etkiler.
  _yanal(gx, gz, cx, cz, sagX, sagZ, yol, k) {
    const yG = yol.yariGen || 3, tekYon = !!yol.oneway, isaret = cizgiKurali.solTrafik ? -1 : 1, SERIT = 3.4;
    // gidiş yönüne ayrılan genişlik: tek yönde tüm yol (2·yG), çift yönde yarısı (yG)
    // 8 Ara: gidiş/karşı şerit sayısı yolun kaydından (asimetrik yolda orta çizgi ortada değil); kayıt yoksa genişlikten
    const gS = yol.gidis || 0, kS = yol.karsi || 0;
    const yonGen = tekYon ? 2 * yG : (gS && kS ? 2 * yG * gS / (gS + kS) : yG);
    const seritSay = gS ? Math.min(gS, Math.max(1, Math.round(yonGen / 2.4))) : Math.max(1, Math.round(yonGen / SERIT));
    // sağ şeridin ortası: yolun sağ kenarından yarım şerit içeride (tek şeritli yönde o yönün ortası)
    const sagSerit = seritSay <= 1 ? (tekYon ? 0 : yG - yonGen / 2) : yG - (yonGen / seritSay) / 2;
    const vars = isaret * sagSerit;
    let enAz, enCok;
    if (tekYon) { enAz = -(yG - 1.0); enCok = yG - 1.0; }
    // çift yönlü yolda araç orta çizgiye binmesin (model ~2,2 m geniş; Serkan 2 Ara ekranında orta çizginin üstündeydi)
    else { const orta = yG - yonGen; if (isaret > 0) { enAz = Math.min(orta + 1.25, yG - 1.0); enCok = yG - 1.0; } else { enAz = -(yG - 1.0); enCok = -Math.min(orta + 1.25, yG - 1.0); } }   // karşı şeride geçmez
    let hedef = vars;
    if (enCok > enAz) {
      const ham = Math.max(enAz, Math.min(enCok, (gx - cx) * sagX + (gz - cz) * sagZ));
      const dg = Number.isFinite(k.dogruluk_m) ? k.dogruluk_m : 20;
      const guven = Math.max(0, Math.min(1, (8 - dg) / 5));
      hedef = vars + (ham - vars) * guven;
    }
    // KURAL (7 Ara, Serkan "hangi şeritten gidiyorsak araç orada, rota çizgisi de o şeritte; tüm dünyada"): araç GPS'in
    // gösterdiği ŞERİDİN ORTASINA oturur (şerit sayısı = gidiş genişliği / 3,5 m). Şerit, dış kenardan sırayla (0 = en dış);
    // rota çizgisi aynı sırayı kullanır (rota.aracSeridi). Yarım şeritten az sapma eski şeritte tutar (titreme yok).
    { const sw = yonGen / seritSay, ic = tekYon ? -yG : 0;
      const merkez = (j) => isaret * (ic + (tekYon ? 2 * yG : yG) - sw / 2 - j * sw);   // sağ kenardan içeri (asimetrikte de doğru)
      let enIyi = 0, enKisa = Infinity;
      for (let j = 0; j < seritSay; j++) { const d = Math.abs(merkez(j) - hedef) - (j === this._aracSerit ? sw * 0.2 : 0); if (d < enKisa) { enKisa = d; enIyi = j; } }
      this._aracSerit = enIyi; hedef = merkez(enIyi);
      if (this.rota && this.rota.aracSeridi !== enIyi) { this.rota.aracSeridi = enIyi; this.rota._zemineGonder?.(); } }
    // dönüş şeridi uyarısı: manevra başına bir kez (Flutter sesli + bantla söyler)
    { const u = this.rota?.seritUyarisi?.(); if (u && this._seritUyariIdx !== u.idx) { this._seritUyariIdx = u.idx; gonder({ t: 'serit', yon: u.yon }); } }
    const simdi = k.zaman_ms || Date.now(), dt = Math.max(0, Math.min(3, (simdi - (this._yanalZ || simdi)) / 1000));
    this._yanalZ = simdi;
    if (this._yanalD == null) this._yanalD = hedef; else this._yanalD += (hedef - this._yanalD) * (1 - Math.exp(-dt / 1.5));
    this.yanalOfset = this._yanalD; this.yolYariGen = yG;
    return this._yanalD;
  }

  konum(k) {
    if (!k || !Number.isFinite(k.lat) || !Number.isFinite(k.lng)) return;
    kuralAyarla(k.lat, k.lng); this.kamera.solTrafik = cizgiKurali.solTrafik;   // ülkeye göre çizgi kuralı (orta çizgi rengi, sol/sağ trafik) — karolar inşa edilmeden önce
    this._yerelKur(k.lat, k.lng);
    this.konumLat = k.lat; this.konumLng = k.lng;
    let [x, z] = this.yerel.konum(k.lat, k.lng);
    // araç yol yüzeyi içinde kalır: en yakın yol merkez çizgisine (≤12 m) yapışır, sağ şerit merkezi
    // navigasyonda: araç rota şeridinin üstünde (kalan mesafeden) — şeridin dışına çıkmaz
    const serit = (Number.isFinite(k.kalan_m) && this.rota?.noktalar?.length) ? this.rota.ilerleKalan(k.kalan_m) : null;
    const r0 = (Number.isFinite(k.yon_deg) ? k.yon_deg : this.arac.yonRad * 180 / Math.PI) * Math.PI / 180;
    // navigasyon dışında: yalnız kendi gidiş yönündeki yola (yön uyumlu, ≤12 m) yapışır — karşı şeride atlamaz
    const y = serit ? null : this.karolar.enYakinYolYonlu(x, z, Math.sin(r0), -Math.cos(r0), 12);
    // Yoldaki GERÇEK yanal konum (2 Ara 2026: "yolun tam neresindeyiz, sol mu sağ mı"): GPS'in yol eksenine dik uzaklığı
    // süzülür ve yol yüzeyi içinde tutulur; GPS doğruluğu kötüyse (≥10 m) varsayılan şeride (gidiş yönü şerit ortası) döner.
    const gx = x, gz = z;
    if (serit) {
      const h = serit[3], sagX = Math.cos(h), sagZ = Math.sin(h);
      x = serit[0]; z = serit[1];
      // eksen ve genişlik rota şeridinin kendi kilidinden (kavşakta "en yakın yol" bir yoldan ötekine atlayıp aracı zıplatmasın)
      if (serit[7] > 0) { const yG = (serit[7] + 0.15) / 2, o = this._yanal(gx, gz, serit[4], serit[5], sagX, sagZ, { yariGen: yG, oneway: Math.abs(serit[6]) < 0.3, gidis: serit[8] || 0, karsi: serit[9] || 0 }, k); x = serit[4] + sagX * o; z = serit[5] + sagZ * o; }
    } else if (y && k.yolaYapis !== false) {
      const sagX = Math.cos(r0), sagZ = Math.sin(r0); // yönün sağı (x doğu, z güney)
      const o = this._yanal(gx, gz, y.px, y.pz, sagX, sagZ, y, k);
      x = y.px + sagX * o; z = y.pz + sagZ * o;
    } else this._yanalD = null;
    // araç yol yüzeyinde (arazi koridoru en düşük yola göre oyulduğundan yakın paralel yüksek yolda araç gömülmesin)
    { const yy = this.karolar.enYakinYolYonlu(x, z, Math.sin(r0), -Math.cos(r0), 5, this.arac.ilk ? null : this.arac.goruntuPoz.y + 0.1); let f = yy ? yy.y - 0.1 - this.arazi.yukseklik(x, z) : NaN;
      // yol ekseninden uzakta ama asfalt üstünde (kavşak ağzı, refüj açıklığı): 22 m içindeki yolun yüzeyi, fark ≤ 1,2 m ise
      if (!Number.isFinite(f)) { const y2 = this.karolar.enYakinYol(x, z, 22); const f2 = y2 ? y2.y - 0.1 - this.arazi.yukseklik(x, z) : 0; f = f2 > 0 && f2 <= 1.2 ? f2 : 0; }
      // KURAL (7 Ara, Serkan "havada gidiyor araba"): zemin çiziminde yol araziye BOYANIR → araç da araziye oturur. Yol dizininin
      // yumuşatılmış yüksekliği yalnız zeminden ayrılan yolda (köprü / yükselen rampa) kullanılır; yoksa dik yokuşta araç metrelerce havada kalıyordu
      if (ZC.acik && !(yy && yy.ustte)) f = 0;
      // 8 Ara (Serkan "araba altında"): rota köprü/viyadük üstündeyse araç rotanın kendi tabliye yüksekliğinde (en yakın yol
      // aramasında alttaki yol seçilip araç köprünün altında kalıyordu)
      if (serit && Number.isFinite(serit[2])) { const fr = serit[2] - 0.1 - this.arazi.yukseklik(x, z); if (fr > 0.4) f = Math.max(Number.isFinite(f) ? f : 0, fr); }
      this.arac.yolFark = Number.isFinite(f) ? Math.min(40, Math.max(0, f)) : 0; }
    // navigasyonda araç rota eğrisi üzerinde ilerler (arac.adim → izle); yanal ofset süzülmüş GPS ofseti
    if (serit && serit[7] > 0) {
      this.arac.navS = this.rota.sonS;
      this.arac.izle = (s) => { const b = ZC.acik ? this.rota.boyaKonumS(s) : null; if (b) return b; const r = this.rota.konumS(s); if (!r) return null; const o = this._yanalD ?? r[3]; return [r[0] + Math.cos(r[2]) * o, r[1] + Math.sin(r[2]) * o, r[2]]; };
    } else { this.arac.izle = null; this.arac.navS = null; this.arac.sGor = null; }
    this.arac.konum(x, z, k.hiz_kmh, k.yon_deg, k.zaman_ms, k.egim);
    this.arazi.guncelle(x, z);
    this.arazi.uyduGuncelle(x, z);
    this.karolar.guncelle(x, z);
    this.noktalar.guncelle(k.lat, k.lng);
    if (YON_LEVHA) this.yonLevha?.guncelle(x, z, () => this.karolar.yolDizini(), this.etiketler.liste.filter(e => e.yer), (px, pz) => this.arazi.yukseklik(px, pz));
    if (!serit) this.rota.ilerle(x, z);
    this.gokyuzu.konum(k.lat, k.lng);
    if (this._sonX != null && Math.hypot(x - this._sonX, z - this._sonZ) > 200) this.hava.yenidenMerkezle(this.kamera.merkez());
    this._sonX = x; this._sonZ = z;
  }

  rotaAyarla(r) { const ilk = r?.koordinatlar?.[0]; this._yerelGerek(ilk?.[0], ilk?.[1], () => this.rota.ayarla(r)); }
  rotaSil() { this.rota?.sil(); }
  manevra(m) {
    if (!this.rota) return;
    this.rota.manevra(m);
    const yon = this.rota.kavsakYonu();
    const kalan = m?.kalanM;
    this.kamera.kavsak(yon && Number.isFinite(kalan) && kalan <= 40 ? yon : 0);
    this.rota.solgunUygula(this._meshler('yol'));
  }
  _meshler(tur) {
    const out = [];
    if (this.karolar) for (const k of this.karolar.karolar.values()) for (const c of k.grup.children) if (c.userData[tur]) out.push(c);
    return out;
  }
  // havaEfekt kapalıysa (ayar) yağış/sis/ıslak-karlı zemin gösterilmez; rota üzerindeki yol durumu rengi korunur
  havaAyarla(h) {
    this._sonHava = h;
    if (this.havaKapali && h) h = { ...h, guncel: null };
    this.hava.guncelle(h?.guncel);
    this.gokyuzu.hava(h?.guncel);
    // ıslak yol: yağış mm/sa (≥2 mm tam ıslak) ya da kar
    { const g = h?.guncel || {}; if (this.arazi) this.arazi.karOrtu.value = this.hava.tur === 'kar' ? Math.min(1, 0.5 + (+g.kar || 0) / 4) : 0; }
    { const g = h?.guncel || {}; this.islakHedef = Math.min(1, Math.max(0, (+g.yagis || 0) / 2) + ((+g.kar || 0) > 0 ? 0.6 : 0)); }
    const ilk = h?.noktalar?.[0];
    this._yerelGerek(ilk?.lat, ilk?.lng, () => { this.rota.hava(h?.noktalar); this.gokyuzu.noktalar(h?.noktalar, this.yerel); });
  }
  menzil(m) { this._yerelGerek(m?.lat, m?.lng, () => this.rota.menzil(m)); }
  kameraKip(k) { this.kamera.kipAyarla(k, false); this._kipUygula(this.kamera.kip); }
  kameraAyar(a) { this.kamera.ayar(a || {}); if (a?.pusula !== undefined) this.pusula.goster(!!a.pusula); this._kipUygula(this.kamera.kip); }
  _kipUygula(k) {
    genisleme.value = k === '2d' ? 0 : k === 'kus' ? 0.006 : 0.012;
    this.hava.sisKipi(k);
  }
  yakinlastir(d) { this.kamera.yakinlastir(Number(d) || 0); }
  hedef(h) { this._yerelGerek(h?.lat, h?.lng, () => this.rota.hedef(h)); }
  isletmeler(d) { const ilk = d?.[0]; this._yerelGerek(ilk?.lat, ilk?.lng, () => this.etiketler.isletmeler(d, this.yerel, (x, z) => this.arazi.yukseklik(x, z))); }
  imlec(k) { this.arac.imlec(typeof k === 'string' ? k : k?.imlec); }
  dur() { this.calisiyor = false; this.renderer.setAnimationLoop(null); }
  devam() { if (!this.calisiyor) { this.calisiyor = true; this.sonKare = 0; this.renderer.setAnimationLoop((t) => this._kare(t)); } }

  // ---------- Etkileşim ----------
  _dokun(px, py) {
    const v = this.etiketler.vur(px, py, this.kamera);
    if (v) gonder({ t: 'isletme', ...v });
  }
  _uzunBas(px, py) {
    if (!this.yerel) return;
    const simdi = performance.now();
    if (simdi - (this._sonUzun || 0) < 900) return; // iki yoldan (pointer + ham dokunma) tek ileti
    this._sonUzun = simdi;
    const p = this.kamera.zeminNoktasi(px, py);
    if (!p) return;
    const [lat, lng] = this.yerel.geri(p.x, p.z);
    gonder({ t: 'dokun', lat: +lat.toFixed(6), lng: +lng.toFixed(6) });
  }
  // WKWebView güvencesi: ham touch olayları, 500 ms, 10 px tolerans
  _hamDokunma() {
    let bas = null, zaman = null;
    const kaldir = () => { if (zaman) { clearTimeout(zaman); zaman = null; } };
    this.canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { kaldir(); return; }
      bas = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now() }; kaldir();
      zaman = setTimeout(() => { this._uzunBas(bas.x, bas.y); zaman = null; }, 500);
    }, { passive: true });
    // touchcancel: WKWebView uzun basmada ~0,5 sn'de dokunmayı iptal eder → GEÇ iptalde zamanlayıcı korunur;
    // erken iptal (≤ 350 ms: kısa dokunuş/kaydırma başka tanıyıcıya geçti) yanlış hedef seçtirmesin → iptal
    this.canvas.addEventListener('touchcancel', () => { if (bas && performance.now() - bas.t < 350) kaldir(); }, { passive: true });
    this.canvas.addEventListener('touchmove', (e) => { if (bas && zaman && e.touches.length === 1 && Math.hypot(e.touches[0].clientX - bas.x, e.touches[0].clientY - bas.y) > 10) kaldir(); else if (e.touches.length !== 1) kaldir(); }, { passive: true });
    this.canvas.addEventListener('touchend', kaldir, { passive: true });
    // touchcancel: WKWebView/Flutter jest tanıyıcısı ~0,5 sn'de dokunmayı iptal edebilir → zamanlayıcı KORUNUR (hareket yoksa ileti gider)
    this.canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); });
  }

  // ---------- Kare ----------
  // Kare döngüsü hata yakalama: WKWebView yerel betik hatalarını "Script error." diye gizler → gerçek ileti + yığın burada
  // yakalanıp köprüye gönderilir (aynı ileti bir kez). Döngü durmaz.
  _kare(t) {
    try { this._kareIc(t); }
    catch (e) {
      const m = String(e?.message || e) + ' @ ' + String(e?.stack || '').split('\n').slice(0, 3).join(' | ');
      if (this._sonHata !== m) { this._sonHata = m; console.log('[perf] ' + JSON.stringify({ hata: m })); gonder({ t: 'hata', mesaj: m }); }
    }
  }
  _kareIc(t) {
    if (!this.calisiyor) return;
    // Pil: araç duruyor, ekrana dokunulmuyor ve yüklenecek karo yoksa 10 kare/sn yeter (yağış/bulut yine oynar);
    // pil tasarrufu ayarı açıkken sürüşte tavan 20 kare/sn.
    const bosta = this.arac.hizKmh < 1 && this.kamera.kip !== 'sinematik' && this.kamera.kip !== 'helikopter' && this.kamera.kip !== 'serbest'
      && performance.now() - (this.kamera.sonDokunma || 0) > 4000 && (this.karolar?.kuyruk?.length ?? 0) + (this.karolar?.bekleyen?.size ?? 0) === 0;
    // derin boşta (7 Ara pil): rota yok, yağış/şimşek yok, 10 sn dokunulmamış → sahnede yalnız yavaş bulut kayması kalır; 5 kare/sn yeter
    // (görüntü aynı, GPU yarı yarıya dinlenir). Dokunma, hareket, rota ya da yağış gelince hemen normale döner.
    const derinBosta = bosta && !(this.rota?.noktalar?.length) && (this.havaKapali || this.hava.tur === 'acik' || this.hava.tur === 'bulutlu') && !this.gokyuzu?.simsek
      && performance.now() - (this.kamera.sonDokunma || 0) > 10000;
    this._bosta = bosta;
    // 8 Ara (Serkan "daha iyi pil optimizasyonu"): sürüşte araç takip kamerası 30 kare/sn'de akıcıdır (konum ara değerlenir);
    // 60'a yalnız ekrana dokunulurken (kaydırma/yakınlaştırma) ve serbest/sinematik kamerada çıkılır → GPU yükü yarıya iner.
    const etkilesim = performance.now() - (this.kamera.sonDokunma || 0) < 3000 || this.kamera.kip === 'sinematik' || this.kamera.kip === 'helikopter' || this.kamera.kip === 'serbest';
    const aralik = 1000 / (derinBosta ? 5 : bosta ? 10 : this.pilTasarruf ? (etkilesim ? 30 : 20) : etkilesim ? (this.fpsTavan || 60) : Math.min(30, this.fpsTavan || 60));
    if (t - this.sonKare < aralik - 1) return;
    if (aralik > 1000 / 30 + 1) this._kisitliKare = (this._kisitliKare || 0) + 1;   // bilerek kısılmış kare (boşta/pil) — oto kalite bunu yavaşlık saymaz
    // Başarım ölçümü (telefon hız çalışması, 1 Ara 2026): 5 sn'de bir kare hızı, kare süresi, karo inşa süresi → konsol (logcat)
    const p = this._perf || (this._perf = { bas: t, kare: 0, isMs: 0, enUzun: 0 });
    const k0 = performance.now();
    const dt = this.sonKare ? Math.min(0.25, (t - this.sonKare) / 1000) : 1 / FPS_TAVAN;
    this.sonKare = t;
    dokuAdim(dt);
    this.noktalar?.adim(dt);
    if (this.zeminCizim && this.karolar) this.zeminCizim.guncelle(this.arac.goruntuPoz.x, this.arac.goruntuPoz.z, () => this.karolar.yolDizini(), () => this.karolar.zeminDuzleri());
    this.arazi?.uyduAdim();
    // ıslak yol: hedef ıslaklığa yumuşak geçiş (yağış bitince ~2 dk'da kurur)
    islaklik.value += ((this.islakHedef || 0) - islaklik.value) * Math.min(1, dt * (this.islakHedef > islaklik.value ? 0.5 : 0.01));
    const cam = this.kamera.persp;
    const uzak = cam.position.distanceTo(this.arac.poz);
    this.arac.adim(dt, uzak, this.canvas.clientHeight || window.innerHeight, cam.fov);
    this.trafik.adim(dt, this.arac, (x, z) => this.arazi ? this.arazi.yukseklik(x, z) : 0);
    { const a = this.arac; this.rota?.aracOnde(a.izle && a.sGor != null && a.navS != null ? a.sGor - a.navS : (a.goruntuPoz.x - a.hedefPoz.x) * Math.sin(a.goruntuYon) - (a.goruntuPoz.z - a.hedefPoz.z) * Math.cos(a.goruntuYon)); }
    this.kamera.aracDurumu(this.arac.poz, this.arac.yonRad, this.arac.hizKmh);
    this.kamera.guncelle(dt);
    const merkez = this.kamera.merkez();
    this.hava.adim(dt, merkez);
    this.hava.isikTakip(this.arac.poz);
    this.gokyuzu.adim(dt, this.arac.poz, this.saatMs);
    this.radar.adim(this.arac.poz, this.yerel, this.konumLat, this.konumLng);
    { const gk = this.gokyuzu, D = Math.PI / 180;
      this.meteo.yuk = this.arac.yuk; this.meteo.acik = !this.havaKapali && this.bulut3d !== false;
      gk.bulutM.opacity = Math.min(gk.bulutM.opacity, this.meteo.acik ? 0.5 : 0.92);   // 3D bulut açıkken düz katman yalnız yüksek pus
      this.meteo.adim(dt, this.arac.poz, { bulut: this.havaKapali ? 0 : gk.bulutYuzde, alcak: gk.bulutAlcak, ruzgarKmh: gk.ruzgar.kmh, ruzgarYon: gk.ruzgar.yon,
        tur: this.hava.tur, siddet: this.hava.siddet, gun: Math.max(0, Math.min(1, (gk.sonGunes + 6 * D) / (18 * D))), alaca: Math.max(0, 1 - Math.abs(gk.sonGunes) / (8 * D)),
        simsek: gk.simsek, noktalar: this.havaKapali ? null : (this.radar.hucreler.length ? [...this.radar.hucreler.map((h) => (this.hava.tur === 'kar' ? { ...h, kar: h.yagis / 2 } : h)), ...(gk.havaNoktalari || [])] : gk.havaNoktalari), ufuk: this.sahne.fog?.color }); }
    if (this.temaOto) { const g = this.gokyuzu.geceMi(); if (g !== this.gece) this.tema(g); }
    this.rota?.adim(dt, this.arac.hizMs);
    suMalzeme().emissiveIntensity = 0.06 + 0.05 * Math.sin(t / 900); // hafif dalga/parıltı
    binaSaydam.kam.copy(cam.position); binaSaydam.arac.copy(this.arac.poz);
    // görüş penceresi kamera uzaklığıyla büyür: uzak kamerada da araç bina arkasında net seçilir (Serkan 6 Ara "hep böyle takip edelim")
    binaSaydam.yari.value = Math.max(7, Math.min(22, cam.position.distanceTo(this.arac.poz) * 0.11));
    this.zemin.position.x = merkez.x; this.zemin.position.z = merkez.z;
    this.zemin.position.y = (this.arazi ? this.arazi.enAlcak() : 0) - 2.5;   // Serkan 2 Ara Isparta (1050 m): sabit −2,5 m düzlem ufukta kumlanıyordu; arazi konumdan önce yok (null)
    this.etiketler.guncelle(this.kamera, this.kamera.kip, this.canvas.clientWidth || window.innerWidth, this.canvas.clientHeight || window.innerHeight);
    if (this.karolar) {
      this.karolar.ayrinti(cam.position.y - this.arac.poz.y);
      if ((this._kareNo = (this._kareNo || 0) + 1) % 6 === 0) { const ileri = this._ileriV || (this._ileriV = new THREE.Vector3()); cam.getWorldDirection(ileri); yolAdiGuncelle(this.karolar.grup, cam.position, ileri, Math.tan((cam.fov || 55) * Math.PI / 360)); }
    }
    if (this.kamera.kip !== this._sonKip) { this._sonKip = this.kamera.kip; this._kipUygula(this._sonKip); }
    this.pusula.guncelle();
    // pil/hız: gölge haritası iki karede bir yenilenir (binalar sabit; araç gölgesi en çok 1 kare gecikir, gözle ayırt edilmez)
    // boşta (araç ve kamera duruyor) gölgeler değişmez: saniyede bir yenilenir (güneş yavaş döner); sürüşte iki karede bir
    this._golgeNo = (this._golgeNo || 0) + 1;
    this.renderer.shadowMap.autoUpdate = false; this.renderer.shadowMap.needsUpdate = this._bosta ? this._golgeNo % 10 === 0 : this._golgeNo % (this.pilTasarruf ? 6 : 3) === 0;   // 7 Ara pil: sürüşte 3 karede bir (60 kare/sn'de 50 ms, gözle fark yok)
    if (this.efekt) {
      if (this._efektKamera !== this.kamera.aktif) { this._efektKamera = this.kamera.aktif; this._renderPass.camera = this.kamera.aktif; if (this._ao) this._ao.camera = this.kamera.aktif; }
      { // harita parçaları kurulurken AO kapalı (kare süresini yükleme işine bırakır; yükleme 10× uzuyordu), kuyruk boşalınca açılır
        const yukleniyor = (this.karolar?.kuyruk?.length ?? 0) + (this.karolar?.bekleyen?.size ?? 0) > 4;
        const ao = !!(this._ao && this._aoIzin && !yukleniyor && !this.pilTasarruf); this._ao && (this._ao.enabled = ao); this._renderPass.enabled = !ao; }
      // gece parlama güçlü (lambalar, pencereler, farlar), gündüz ılımlı (güneş parıltısı, su, cam)
      this._bloom.enabled = this.gece && this._bloomIzin !== false && !this.pilTasarruf; this._bloom.strength = 0.35; this._bloom.threshold = 0.85;   // 1 Ara: gece paleti aydınlandı, güçlü parlama beyaz etiketleri lekeliyordu   // gündüz parlama kapalı: three 0.187'de parlak gökyüzü tüm kareyi pusluyordu
      this.composer.render(dt);
    } else this.renderer.render(this.sahne, this.kamera.aktif);
    const km = performance.now() - k0;
    p.kare++; p.isMs += km; p.enUzun = Math.max(p.enUzun, t - (p.son || t)); p.son = t;
    if (t - p.bas >= 5000) {
      const ri = this.renderer.info; const p0kare = p.kare, p0bas = p.bas, p0isMs = p.isMs, p0kisitli = this._kisitliKare || 0;   // sayaç aşağıda sıfırlanmadan önce okunur
      console.log('[perf] ' + JSON.stringify({ fps: +(p.kare * 1000 / (t - p.bas)).toFixed(1), kareMs: +(p.isMs / p.kare).toFixed(1), enUzunAralikMs: Math.round(p.enUzun),
        cizim: ri.render.calls, ucgen: ri.render.triangles, karo: this.karolar?.karolar?.size || 0, bekleyen: (this.karolar?.bekleyen?.size || 0) + (this.karolar?.kuyruk?.length || 0),
        insaMs: Math.round(this.karolar?.insaMs || 0), enUzunInsaMs: Math.round(this.karolar?.enUzunInsaMs || 0), enUzunAdim: this.karolar?.enUzunAdim || '', pr: this.renderer.getPixelRatio(), kalite: this.kalite.ad, tavan: this.fpsTavan || 60, tersZ: this.tersZ }));
      // 60/30 uyarlaması: sürüşte 60 hedefinin %80'ini tutturamıyorsa 30'a in (titrek 40 yerine düzgün 30); 30 sn sonra 60 yeniden denenir
      { const fps = p0kare * 1000 / (t - p0bas), hedef = this.fpsTavan || 60, surus = this.arac.hizKmh >= 1 || performance.now() - (this.kamera.sonDokunma || 0) < 4000;
        if (surus && hedef === 60 && fps < 48 && p0kisitli < p0kare * 0.2) { this.fpsTavan = FPS_TAVAN; this._fps60Deneme = performance.now(); }
        else if (hedef === FPS_TAVAN && performance.now() - (this._fps60Deneme || 0) > 30000) this.fpsTavan = 60; }
      this._perf = { bas: t, kare: 0, isMs: 0, enUzun: 0 }; this._kisitliKare = 0;
      if (this.karolar) { this.karolar.insaMs = 0; this.karolar.enUzunInsaMs = 0; }
      // oto kalite: 5 sn ortalaması 20 kare/sn altındaysa (ilk yükleme bittikten ve son değişimden ≥15 sn sonra) bir kademe in
      if (this.kaliteTercih === 'oto' && this.karolar?._ilkTamam && (this.karolar.bekleyen.size + this.karolar.kuyruk.length) === 0 && performance.now() - (this._kaliteDusurmeZamani || 0) > 15000) {
        // yalnız çizim gerçekten ağırken: arka plan/gizli sekme kısıtlaması (kare işi kısa, aralık uzun) kademe düşürmez
        const fps = p0kare * 1000 / (t - p0bas), kareMs = p0isMs / Math.max(1, p0kare);
        // 7 Ara: boşta 10 kare/sn tavanı yavaşlık sanılıp kalite 'yüksek'ten 'orta'ya iniyordu (Serkan: grafikten ödün yok) →
        // pencerede kısılmış kare varsa ya da kare işi kısa ise düşürme yok
        const kisitli = this._bosta || p0kisitli > p0kare * 0.2;   // boşta hiç düşürme yok
        const dusuk = !kisitli && fps < 20 && kareMs > 25 ? birKademeDusuk(this.kalite.ad) : null;
        if (dusuk) this._kaliteUygula(KALITELER[dusuk], 'fps ' + fps.toFixed(0) + ' kare ' + kareMs.toFixed(0) + ' ms');
      }
    }
  }
}

// window.KD kurulumu
export function kur(canvas) {
  const m = new Motor(canvas);
  const guvenli = (f) => (arg) => {
    try {
      if (typeof arg === 'string') { try { arg = JSON.parse(arg); } catch { /* düz dize */ } }
      return f(arg);
    } catch (e) { console.error(e); gonder({ t: 'hata', mesaj: String(e?.message || e) }); }
  };
  window.KD = {
    ayarla: guvenli((s) => m.ayarla(s || {})),
    tema: guvenli((g) => m.tema(g === true || g === 'true' || g?.gece === true)),
    konum: guvenli((k) => m.konum(k)),
    rota: guvenli((r) => m.rotaAyarla(r)),
    rotaSil: guvenli(() => m.rotaSil()),
    manevra: guvenli((x) => m.manevra(x)),
    hava: guvenli((h) => m.havaAyarla(h)),
    trafik: guvenli((l) => m.trafik.ayarla(l)),
    menzil: guvenli((x) => m.menzil(x)),
    kamera: guvenli((k) => m.kameraKip(typeof k === 'string' ? k : k?.kip)),
    kameraAyar: guvenli((a) => m.kameraAyar(a)),
    yakinlastir: guvenli((d) => m.yakinlastir(d)),
    hedef: guvenli((h) => m.hedef(h)),
    isletmeler: guvenli((d) => m.isletmeler(d)),
    noktaVeri: guvenli((d) => { if (!d || !Number.isFinite(d.x)) return; m._yerelGerek(d.lat, d.lng, () => m.noktalar.karoVer(d.x, d.y, d)); }),
    imlec: guvenli((k) => m.imlec(k)),
    dur: guvenli(() => m.dur()),
    devam: guvenli(() => m.devam()),
    _motor: m,
  };
  return m;
}
