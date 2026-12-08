// Araç imleci: KD.imlec('arac'|'ok'). 'arac': arac.glb varsa GLTF (gövde #19256F, ~4,5 m), yoksa stilize kutu araç;
// 'ok': zeminden 0,6 m üstte süzülen (2 sn) parlak lacivert 3D ok. Yön GPS; eğim KD.konum.egim ya da arazi (8 m ileri/geri).
// Konum: GPS'ler arası yumuşak enterpolasyon + ileri öngörü. Ekranda en az ~34 px (zoom'a göre ölçek), gölge diski.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import ARAC_GLB from '../model/arac.glb';
import SUV_GLB from '../model/suv.glb';
import HATCH_GLB from '../model/hatchbackSports.glb';
import SPOR_GLB from '../model/sedanSports.glb';
import VAN_GLB from '../model/van.glb';
import KAMYONET_GLB from '../model/truck.glb';
import TAKSI_GLB from '../model/taxi.glb';
import QSEDAN_GLB from '../model/q-sedan.glb';
import QSPOR_GLB from '../model/q-spor.glb';
import QSUV_GLB from '../model/q-suv.glb';
// Seçilebilir araç modelleri (Serkan 2 Ara 2026; Kenney Car Kit, CC0): ad → [gömülü dosya, gerçek boy m]
const MODELLER = { arac: [ARAC_GLB, 4.5], suv: [SUV_GLB, 4.7], hatchback: [HATCH_GLB, 4.1], spor: [SPOR_GLB, 4.6], van: [VAN_GLB, 5.0], kamyonet: [KAMYONET_GLB, 5.3], taksi: [TAKSI_GLB, 4.5],
  // Quaternius (CC0): gerçeğe yakın oranlı gövdeler; dosyada ön +z → ters
  sedan2: [QSEDAN_GLB, 4.6, true], spor2: [QSPOR_GLB, 4.5, true], suv2: [QSUV_GLB, 4.8, true] };
import { renk } from './renk.js';

const LACIVERT = 0x19256F;

export class Arac {
  constructor(sahne) {
    this.grup = new THREE.Group();
    this.kok = new THREE.Group();          // ölçek + eğim
    this.grup.add(this.kok);
    this.kutu = kutuArac(this);
    this.ok = okImlec();
    this.golge = golgeDisk();
    this.kok.add(this.golge, this.kutu, this.ok);
    this.far = new THREE.SpotLight(0xFFF2C8, 0, 60, 0.6, 0.5, 1.2);
    this.far.position.set(0, 1.0, -2.0); this.far.target.position.set(0, 0, -30);
    this.kok.add(this.far, this.far.target);
    sahne.add(this.grup);
    this.kip = 'arac';
    this.hedefPoz = new THREE.Vector3(); this.goruntuPoz = new THREE.Vector3();
    this.hizMs = 0; this.yon = 0; this.goruntuYon = 0; this.sonZaman = 0; this.sonKonum = null; this.ilk = true; this.hizKmh = 0;
    this.egim = 0; this.egimHedef = null; this.yuk = () => 0; this.zaman = 0;
    this.glb = null; this.modelAd = 'arac'; this._modeller = new Map();
    this.imlec('arac');
  }

  // Gömülü model (model/arac.glb, Kenney Car Kit sedan, CC0): pakete ikili gömülü → ağ/dosya isteği yok.
  // Malzemeler ışık alan standart malzemeye çevrilir (kaynak unlit); gövde lacivert, camlar koyu, farlar/stoplar parlak.
  _glbYukle(ad) {
    if (!this._yukleniyor) this._yukleniyor = new Set();
    if (this._yukleniyor.has(ad)) return;
    this._yukleniyor.add(ad);
    try {
      const [VERI, BOY, TERS] = MODELLER[ad] || MODELLER.arac;
      const buf = VERI.buffer.slice(VERI.byteOffset, VERI.byteOffset + VERI.byteLength);
      const ad0 = ad;
      new GLTFLoader().parse(buf, '', (g) => {
        const model = g.scene;
        const kutu = new THREE.Box3().setFromObject(model);
        const boy = kutu.getSize(new THREE.Vector3());
        const uzun = Math.max(boy.x, boy.z) || 1;
        model.scale.setScalar(BOY / uzun);
        const k2 = new THREE.Box3().setFromObject(model);
        const merkez = k2.getCenter(new THREE.Vector3());
        model.position.set(-merkez.x, -k2.min.y, -merkez.z);
        // motor yönü: ön -z. Kenney modelleri +z'ye bakar → 180° çevir (uzun eksen x ise 90°)
        model.rotation.y = (boy.x > boy.z ? Math.PI / 2 : 0) + (TERS ? Math.PI : 0);   // simülatörde doğrulandı: model önü zaten -z (180° çevrilince ters bakıyordu)
        const yeni = new Map();
        const cevir = (m) => {
          if (yeni.has(m)) return yeni.get(m);
          const ad = (m.name || '').toLowerCase();
          let y;
          if (ad.includes('lightfront') || ad.includes('headlight')) { y = new THREE.MeshBasicMaterial({ color: 0xFFF4D6, toneMapped: false }); this.glbFar = y; }
          else if (ad.includes('lightback') || ad.includes('taillight')) { y = new THREE.MeshBasicMaterial({ color: 0xFF3040, toneMapped: false }); }
          else if (ad.includes('window')) y = new THREE.MeshStandardMaterial({ color: 0x1A2340, roughness: 0.15, metalness: 0.6 });
          else if (ad.includes('tire') || ad === 'black') y = new THREE.MeshStandardMaterial({ color: 0x23262C, roughness: 0.9 });
          else if (ad === 'grey') y = new THREE.MeshStandardMaterial({ color: 0x9AA3B5, roughness: 0.35, metalness: 0.7 });   // jant
          else if (ad.includes('paint') || ad === 'white' || ad === 'blue' || ad === 'lightblue') y = new THREE.MeshStandardMaterial({ color: 0xF2F5FC, roughness: 0.3, metalness: 0.25 });   // beyaz gövde: lacivert yolda seçilir (1 Ara)
          else y = new THREE.MeshStandardMaterial({ color: 0x2B2F36, roughness: 0.7, metalness: 0.2 });   // tampon/alt gövde koyu plastik
          yeni.set(m, y); return y;
        };
        model.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.material = Array.isArray(o.material) ? o.material.map(cevir) : cevir(o.material);
        });
        // tekerlekler (Kenney: wheel_frontLeft/Right, wheel_backLeft/Right): direksiyon (ön) + yuvarlanma (hepsi)
        const tekerler = [];
        model.traverse((o) => {
          const ad = (o.name || '').toLowerCase();
          if (ad.startsWith('wheel') ? ad === 'wheel_back' : !ad.includes('wheel')) return;
          // çok malzemeli teker = grup + alt ağlar: yalnız en üstteki teker düğümü alınır (alt ağlar ikinci kez dönmesin)
          for (let p = o.parent; p; p = p.parent) if (tekerler.some((t) => t.o === p)) return;
          // Quaternius: teker ağı araç koordinatında, düğüm başlangıçta → eksen teker merkezine alınır (yoksa araç merkezi çevresinde savrulur)
          if (o.position.lengthSq() < 1e-6) {
            const c = new THREE.Box3();
            const ici = o.isMesh ? [o] : o.children.filter((x) => x.isMesh);
            for (const m of ici) { m.geometry.computeBoundingBox(); c.union(m.geometry.boundingBox); }
            const mz = c.isEmpty() ? null : c.getCenter(new THREE.Vector3());
            if (mz && mz.lengthSq() > 0.01) { for (const m of ici) m.geometry.translate(-mz.x, -mz.y, -mz.z); o.position.add(mz); }
          }   // wheel_back: SUV'un arkadaki yedek tekeri (dönmez)
          o.rotation.order = 'YXZ';
          const kt = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
          tekerler.push({ o, on: ad.includes('front'), yaricap: Math.max(0.2, kt.y / 2) });
        });
        this._modeller.set(ad0, { model, tekerler });
        model.visible = false; this.kok.add(model);
        if (this.modelAd === ad0) this._modelSec(ad0);
      }, () => { /* çözülemedi: kutu araç */ });
    } catch { /* yükleyici yok */ }
  }

  _modelSec(ad) {
    const m = this._modeller.get(ad); if (!m) return;
    for (const [, o] of this._modeller) o.model.visible = false;
    this.glb = m.model; this.tekerler = m.tekerler;
    this._goster();
  }
  _goster() {
    const arac = this.kip === 'arac';
    this.ok.visible = !arac;
    if (this.glb) { this.glb.visible = arac; this.kutu.visible = false; } else this.kutu.visible = arac;
    this.golge.visible = true;
  }
  // kip: 'ok' (süzülen ok) | 'arac' (sedan) | 'suv' | 'hatchback' | 'spor' | 'van' | 'kamyonet' | 'taksi'
  imlec(kip) {
    if (MODELLER[kip]) {
      this.kip = 'arac';
      if (kip !== this.modelAd || !this.glb) {
        this.modelAd = kip;
        if (this._modeller.has(kip)) this._modelSec(kip); else this._glbYukle(kip);
        return;
      }
    } else this.kip = kip === 'ok' ? 'ok' : this.kip;
    this._goster();
  }

  tema(gece) {
    this.far.intensity = gece ? 60 : 0;
    this.farM.color.set(gece ? 0xFFF6D6 : 0xC9D3EA);
  }

  // GPS güncellemesi: sahne x,z; egimDeg: KD.konum.egim (derece, + yokuş yukarı) varsa
  konum(x, z, hizKmh, yonDeg, zamanMs, egimDeg) {
    const simdi = zamanMs || Date.now();
    if (this.sonKonum && simdi > this.sonZaman) {
      const dt = (simdi - this.sonZaman) / 1000;
      const dx = x - this.sonKonum.x, dz = z - this.sonKonum.z;
      const mesafe = Math.hypot(dx, dz);
      if (dt > 0.2 && dt < 10) this.hizTahmin = mesafe / dt;
      if ((yonDeg == null || Number.isNaN(yonDeg)) && mesafe > 1.5) yonDeg = Math.atan2(dx, -dz) * 180 / Math.PI;
    }
    if (Number.isFinite(hizKmh) && hizKmh >= 0) this.hizMs = hizKmh / 3.6; else if (this.hizTahmin != null) this.hizMs = this.hizTahmin;
    // 7 Ara: bazı telefonlar (ve simülatör) GPS hızını 0 verir → araç park sanılıp 10 kare/sn'ye kısılıyordu (sürüş takılıyordu).
    // Konum gerçekten ilerliyorsa (≥ 7 km/sa) ölçülen ilerleme hızı kullanılır.
    if (this.hizMs < 0.5 && this.hizTahmin != null && this.hizTahmin > 2) this.hizMs = this.hizTahmin;
    this.hizKmh = this.hizMs * 3.6;
    if (Number.isFinite(yonDeg) && (this.hizMs > 0.8 || this.ilk)) this.yon = yonDeg * Math.PI / 180;
    this.egimHedef = null;   // eğim her zaman çizilen araziden (8 m ileri/geri): Flutter'ın yüzde eğimi bilinmeyince 0 geliyor, araç yokuşta düz kalıyordu
    this.hedefPoz.set(x, 0, z);
    this.sonKonum = { x, z }; this.sonZaman = simdi;
    if (this.ilk) { this.goruntuPoz.copy(this.hedefPoz); this.goruntuYon = this.yon; this.ilk = false; }
  }

  // Her kare; kameraUzaklik: kamera–araç mesafesi (m), ekranBoy px, fov derece → en az 34 px
  adim(dt, kameraUzaklik, ekranBoy, fov) {
    if (this.ilk) return;
    this.zaman += dt;
    // GPS birkaç sn susunca (köprü altı, şehir içi) araç olduğu yerde donmasın: hareketliyken 5 sn'ye kadar son hızla ilerler (7 Ara)
    const gecen = Math.min(this.hizMs > 3 ? 5 : 2, (Date.now() - this.sonZaman) / 1000);
    const ongoru = this.hizMs * gecen;
    const hx = this.hedefPoz.x + Math.sin(this.yon) * ongoru, hz = this.hedefPoz.z - Math.cos(this.yon) * ongoru;
    // Navigasyonda: rota boyunca mesafe (sGor) süzülür, konum rota EĞRİSİNDEN okunur → araç yolu izleyerek döner.
    // Navigasyon dışında: GPS noktaları arası düz öngörü + yumuşatma.
    let yolYonu = null;
    const iz = this.izle && this.navS != null ? (() => {
      const sH = this.navS + ongoru;
      if (this.sGor == null || Math.abs(sH - this.sGor) > 80) this.sGor = sH;
      else this.sGor += Math.max(-0.5 * dt, (sH - this.sGor) * (1 - Math.exp(-dt * 4)));   // geri kayma en çok 0,5 m/sn (GPS düzeltmesi aracı geri sektirmesin)
      return this.izle(this.sGor);
    })() : null;
    if (iz) {
      // rota eğrisine sıkı yapış; navigasyona ilk girişte/ofset değişiminde yumuşak geçiş
      const kk = 1 - Math.exp(-dt * 12);
      this.goruntuPoz.x += (iz[0] - this.goruntuPoz.x) * kk; this.goruntuPoz.z += (iz[1] - this.goruntuPoz.z) * kk;
      if (Math.hypot(iz[0] - this.goruntuPoz.x, iz[1] - this.goruntuPoz.z) > 150) this.goruntuPoz.set(iz[0], 0, iz[1]);
      yolYonu = iz[2];
    } else {
      const k = 1 - Math.exp(-dt * 3.5);
      this.goruntuPoz.x += (hx - this.goruntuPoz.x) * k;
      this.goruntuPoz.z += (hz - this.goruntuPoz.z) * k;
      if (Math.hypot(hx - this.goruntuPoz.x, hz - this.goruntuPoz.z) > 150) this.goruntuPoz.set(hx, 0, hz);
    }
    // ── araç dinamiği (2 Ara 2026) ──
    // Gövde yönü: GPS pusulasına değil, aracın ekranda izlediği yolun TEĞETİNE bakar (kavşakta yay çizerek döner, yana kaymaz);
    // dönüş hızı gerçek araç gibi sınırlı (en küçük dönüş yarıçapı ~5,5 m). Dururken son yön korunur.
    const ddx = this.goruntuPoz.x - (this._ox ?? this.goruntuPoz.x), ddz = this.goruntuPoz.z - (this._oz ?? this.goruntuPoz.z);
    this._ox = this.goruntuPoz.x; this._oz = this.goruntuPoz.z;
    const adimM = Math.hypot(ddx, ddz);
    const v = dt > 0 ? Math.min(70, adimM / dt) : 0;
    this.gorHiz = (this.gorHiz || 0) + (v - (this.gorHiz || 0)) * (1 - Math.exp(-dt * 6));
    let yonHedef = this.yon;
    if (yolYonu != null) yonHedef = yolYonu;   // navigasyon: gövde rota eğrisinin teğetinde
    else if (this.gorHiz > 1.5 && adimM > 1e-4) {
      const teget = Math.atan2(ddx, -ddz);
      // geri kayma (GPS düzeltmesi aracı geri çekerse) teğeti ters çevirmesin
      if (Math.cos(teget - this.yon) > -0.2) yonHedef = teget;
    }
    let fark = yonHedef - this.goruntuYon; fark = Math.atan2(Math.sin(fark), Math.cos(fark));
    const oncekiYon = this.goruntuYon;
    const azamiDonus = (Math.max(this.gorHiz, 1.2) / 5.5 + 0.25) * dt;
    this.goruntuYon += Math.max(-azamiDonus, Math.min(azamiDonus, fark * (1 - Math.exp(-dt * 6))));
    const donusHizi = dt > 0 ? Math.atan2(Math.sin(this.goruntuYon - oncekiYon), Math.cos(this.goruntuYon - oncekiYon)) / dt : 0;
    this.donusHizi = (this.donusHizi || 0) + (donusHizi - (this.donusHizi || 0)) * (1 - Math.exp(-dt * 5));
    // direksiyon (bisiklet modeli): tan(δ) = dingil açıklığı × dönüş hızı / hız; ±35°
    const dir = Math.max(-0.61, Math.min(0.61, Math.atan(2.6 * this.donusHizi / Math.max(this.gorHiz, 1.5))));
    this.direksiyon = (this.direksiyon || 0) + (dir - (this.direksiyon || 0)) * (1 - Math.exp(-dt * 7));
    // gövde yatışı: yanal ivme (v·ω) ile virajın DIŞINA; frende öne, gazda arkaya eğilme (boyuna ivme)
    const yanalIvme = this.gorHiz * this.donusHizi;
    const yatis = Math.max(-0.075, Math.min(0.075, yanalIvme * 0.012));
    this.yatis = (this.yatis || 0) + (yatis - (this.yatis || 0)) * (1 - Math.exp(-dt * 4));
    const boyunaIvme = dt > 0 ? (this.gorHiz - (this._oncekiHiz ?? this.gorHiz)) / dt : 0; this._oncekiHiz = this.gorHiz;
    this.boyunaIvme = (this.boyunaIvme || 0) + (Math.max(-9, Math.min(5, boyunaIvme)) - (this.boyunaIvme || 0)) * (1 - Math.exp(-dt * 2.5));
    const dalis = Math.max(-0.03, Math.min(0.045, -this.boyunaIvme * 0.008));   // + = burun aşağı
    this.dalis = (this.dalis || 0) + (dalis - (this.dalis || 0)) * (1 - Math.exp(-dt * 5));
    if (this.tekerler) for (const t of this.tekerler) {
      t.o.rotation.x -= adimM / t.yaricap;
      if (t.on) t.o.rotation.y = -this.direksiyon;
    }
    // arazi: yükseklik ve eğim
    let y = this.yuk(this.goruntuPoz.x, this.goruntuPoz.z) + (this.yolFark || 0);   // yolFark: yol yüzeyi − arazi (motor.konum)
    // KURAL (8 Ara, Serkan "araç yolun içine çöktü"): rampa ve köprüde yükseklik GPS anındaki farktan değil, aracın HER KAREDE
    // bulunduğu rota noktasının yol yüzeyinden okunur (GPS aralarında araç 12 m ilerliyor, %6 rampada 0,7 m geride kalıp gömülüyordu)
    let yuzeyde = false;
    if (iz && Number.isFinite(iz[3])) { const ry = iz[3] - 0.1, ty = this.yuk(this.goruntuPoz.x, this.goruntuPoz.z); if (ry - ty > 0.4) { y = ry; yuzeyde = true; } else if (this.yolFark > 0.4 && ry - ty <= 0.4) y = ty; }
    this.goruntuPoz.y += (y - this.goruntuPoz.y) * (1 - Math.exp(-dt * (yuzeyde ? 20 : 6)));
    let egimH = this.egimHedef;
    if (egimH == null && yuzeyde && this.izle && this.sGor != null) {   // rampada burun rotanın eğimini alır (arazi düz olsa da)
      const on = this.izle(this.sGor + 8), ar = this.izle(this.sGor - 8);
      if (on && ar && Number.isFinite(on[3]) && Number.isFinite(ar[3])) egimH = Math.atan2(on[3] - ar[3], 16);
    }
    if (egimH == null) {
      const sx = Math.sin(this.goruntuYon) * 8, sz = -Math.cos(this.goruntuYon) * 8;
      egimH = Math.atan2(this.yuk(this.goruntuPoz.x + sx, this.goruntuPoz.z + sz) - this.yuk(this.goruntuPoz.x - sx, this.goruntuPoz.z - sz), 16);
    }
    this.egim += (egimH - this.egim) * (1 - Math.exp(-dt * 3));
    this.grup.position.copy(this.goruntuPoz);
    this.grup.rotation.y = -this.goruntuYon;
    // burun yukarı = +x dönüşü (ön −z); yokuş yukarı burun kalkar, frende dalar. Yatış: sağa dönüşte gövde sola (dışa) yatar.
    this.kok.rotation.x = this.egim - (this.dalis || 0);
    this.kok.rotation.z = this.yatis || 0;
    // ölçek: 4,5 m araç en az 34 px görünsün
    if (kameraUzaklik && ekranBoy && fov) {
      const mPx = 2 * kameraUzaklik * Math.tan(fov * Math.PI / 360) / ekranBoy;
      const olcek = Math.min(30, Math.max(1, 40 * mPx / 4.5)); // ~40 px
      this.kok.scale.setScalar(olcek);
    }
    if (this.kip === 'ok') { this.ok.position.y = 0.9 + Math.sin(this.zaman * Math.PI) * 0.18; this.ok.rotation.z = (this.yatis || 0) * 3 + Math.sin(this.zaman * 1.3) * 0.04;
      const h = this.ok.userData.halka, f = (this.zaman * 0.7) % 1; h.scale.setScalar(0.7 + f * 0.9); h.material.opacity = 0.55 * (1 - f); h.position.y = -this.ok.position.y + 0.25; }
  }

  get poz() { return this.goruntuPoz; }
  get yonRad() { return this.goruntuYon; }
}

function kutuArac(arac) {
  const g = new THREE.Group();
  const lacivert = new THREE.MeshLambertMaterial({ color: LACIVERT });
  const cam = new THREE.MeshLambertMaterial({ color: 0x8FB7E8, transparent: true, opacity: 0.78 });
  const tekerlek = new THREE.MeshLambertMaterial({ color: 0x232A48 });
  const govde = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.7, 4.4), lacivert); govde.position.y = 0.65; govde.castShadow = true;
  const kabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 2.3), cam); kabin.position.set(0, 1.3, -0.2); kabin.castShadow = true;
  const tavan = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 2.0), lacivert); tavan.position.set(0, 1.62, -0.2);
  g.add(govde, kabin, tavan);
  const tg = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 10); tg.rotateZ(Math.PI / 2);
  for (const [x, z] of [[-0.85, 1.4], [0.85, 1.4], [-0.85, -1.4], [0.85, -1.4]]) { const t = new THREE.Mesh(tg, tekerlek); t.position.set(x, 0.34, z); g.add(t); }
  arac.farM = new THREE.MeshBasicMaterial({ color: 0xC9D3EA });
  const stopM = new THREE.MeshBasicMaterial({ color: 0xD93A48 });
  for (const x of [-0.6, 0.6]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.18, 0.08), arac.farM); f.position.set(x, 0.75, -2.2); g.add(f);
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.08), stopM); s.position.set(x, 0.75, 2.2); g.add(s);
  }
  return g;
}

// Süzülen 3D üçgen (ileri = -z; Serkan 6 Ara 2026 "yolun üstünde hover eden 3D üçgen"): sırtı yükselen yontma kama —
// her yüzü ayrı ışık alır (üst yüzler açık, arka yüzler koyu), beyaz dış çizgi, altında nabız gibi açılan halka.
function okImlec() {
  const P = { uc: [0, 0.35, -3.3], sol: [-2.3, 0.1, 2.3], sag: [2.3, 0.1, 2.3], cent: [0, 0.1, 1.2], sirt: [0, 1.5, 0.7], alt: [0, -0.35, 0.4] };
  const yuz = [['uc', 'sol', 'sirt'], ['uc', 'sirt', 'sag'], ['sol', 'cent', 'sirt'], ['cent', 'sag', 'sirt'], ['uc', 'alt', 'sol'], ['uc', 'sag', 'alt'], ['sol', 'alt', 'cent'], ['cent', 'alt', 'sag']];
  const poz = []; for (const y of yuz) for (const k of y) poz.push(...P[k]);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(poz, 3)); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x2F6BFF, emissive: LACIVERT, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.25, flatShading: true, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  const kenar = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xFFFFFF, side: THREE.BackSide }));
  kenar.scale.setScalar(1.09);
  const halka = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.0, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2F6BFF, transparent: true, opacity: 0.5, depthWrite: false }));
  halka.position.y = -0.38; halka.userData.halka = true;
  const g = new THREE.Group(); g.add(kenar, mesh, halka); g.position.y = 0.6; g.visible = false;
  g.userData.halka = halka;
  return g;
}
function golgeDisk() {
  const g = new THREE.Group();
  const d = new THREE.Mesh(new THREE.CircleGeometry(2.0, 24), new THREE.MeshBasicMaterial({ color: 0x0B1030, transparent: true, opacity: 0.18, depthWrite: false }));
  d.rotation.x = -Math.PI / 2; d.position.y = 0.2; d.scale.set(0.6, 1.15, 1);
  g.add(d); g.renderOrder = 3;
  return g;
}
export { renk };
