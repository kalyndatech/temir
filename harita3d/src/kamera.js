// Profesyonel kamera sistemi.
// Kipler: 'arac' (araç takibi, arkadan, yöne kilitli; 'takip' eş adı), 'rota' (ileri bakış noktası rotanın 80–200 m ilerisi,
// dönüşlerden önce dönüş yönüne bakar), 'kus' (üstten; kuzey yukarı ya da yön yukarı), 'kuzey' (3D takip, yaw kuzeye sabit),
// 'serbest' (tek parmak döndür, iki parmak yakınlaştır/eğ, kaydır; 8 sn dokunma yoksa takip kipine döner),
// 'genel' (tüm rotayı çerçeveleyen üstten bakış), '2d' (dik ortografik, kuzey yukarı).
// Hıza göre mesafe/yükseklik/pitch/FOV smoothstep ile sürekli; tüm hedefler kritik sönümlü yayla (spring-damper) izlenir.
// Kavşak görünümü: manevraya 40 m kala yükselip dönüş yönüne pan, sonra 2 sn'de geri.
// Çarpışma: kamera yere girmez, bina kesişiminde yükselir.
import * as THREE from 'three';

const KIPLER = new Set(['arac', 'yakin', 'uzak', 'omuz', 'genis', 'tepe', 'rota', 'kus', 'kuzey', 'sinematik', 'serbest', 'genel', '2d', 'surucu', 'yan', 'teker', 'helikopter', 'drone', 'capraz', 'alcak', 'on']);
const TAKIP_KIPLERI = new Set(['arac', 'yakin', 'uzak', 'omuz', 'genis', 'tepe', 'rota', 'kuzey', 'surucu', 'yan', 'teker', 'drone', 'capraz', 'alcak', 'on']);
// Araca sabit kameralar (2 Ara 2026): sürücü gözü (kaput görünür), yandan, ön tekerlek hizasından. Yaysız: araçla birlikte döner.
const SABIT_KIPLER = new Set(['surucu', 'yan', 'teker', 'drone', 'capraz', 'alcak', 'on']);
const D2R = Math.PI / 180;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const aciFark = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// Kritik sönümlü yay (skaler)
class Yay {
  constructor(deger = 0, omega = 6) { this.d = deger; this.v = 0; this.w = omega; }
  adim(hedef, dt, acisal = false) {
    let kalan = dt;
    while (kalan > 0) {
      const h = Math.min(kalan, 0.02); kalan -= h;
      const fark = acisal ? aciFark(this.d, hedef) : (hedef - this.d);
      this.v += (this.w * this.w * fark - 2 * this.w * this.v) * h;
      this.d += this.v * h;
    }
    if (acisal) this.d = Math.atan2(Math.sin(this.d), Math.cos(this.d));
    return this.d;
  }
  ata(x) { this.d = x; this.v = 0; }
}

export class Kamera {
  constructor(canvas, enBoy) {
    this.canvas = canvas;
    this.persp = new THREE.PerspectiveCamera(58, enBoy, 0.5, 16000);
    this.orto = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 9000);
    this.kip = 'arac';
    this.oncekiKip = 'arac';
    this.sonTakipKipi = 'arac';
    this.kuzeyYukari = true;
    this.otoYukselme = true;
    this.fovTaban = 58;
    this.yakin = 1;           // yakınlaştırma çarpanı
    this.ortoYari = 250;
    // araç durumu
    this.hedef = new THREE.Vector3(); this.yon = 0; this.hiz = 0;
    // yaylar
    this.px = new Yay(0); this.py = new Yay(30); this.pz = new Yay(40);
    this.yaw = new Yay(0); this.pitch = new Yay(28 * D2R); this.fov = new Yay(58);
    this.bx = new Yay(0, 10); this.bz = new Yay(0, 10); // bakış hedefi (araçtan biraz geride takip hissi)
    this.ilk = true;
    // serbest kip yörünge
    this.pivot = new THREE.Vector3(); this.pivotSabit = false;
    this.azimut = 0; this.egim = 1.0; this.yaricap = 60;
    this.sonDokunma = 0;
    // kavşak
    this.kavsakYon = 0; this.kavsakAgirlik = 0; this._sonKavsakYon = 0;
    // dış bağlantılar
    this.rotaIleri = null;      // (ileriM) → [x,z] | null
    this.rotaSinir = null;      // () → {x0,z0,x1,z1} | null
    this.binaMeshleri = null;   // () → Mesh[]
    this.onKip = null; this.onDokun = null; this.onUzunBas = null; this.onCiftDokun = null;
    this.yuk = () => 0;     // arazi yüksekliği (motor atar)
    this._kare = 0; this._kacinY = 0;
    this._ray = new THREE.Raycaster();
    this._olaylar();
  }

  get aktif() { return this.kip === '2d' ? this.orto : this.persp; }
  get takipteMi() { return TAKIP_KIPLERI.has(this.kip); }
  get kameraYaw() { return this.kip === '2d' ? 0 : this.kip === 'serbest' ? this.azimut + Math.PI : this.yaw.d; }

  boyut(w, h) {
    this.persp.aspect = w / h; this.persp.updateProjectionMatrix();
    this._orto(w / h);
  }
  _orto(enBoy) {
    const yh = this.ortoYari, xh = yh * (enBoy ?? this.persp.aspect);
    this.orto.left = -xh; this.orto.right = xh; this.orto.top = yh; this.orto.bottom = -yh;
    this.orto.updateProjectionMatrix();
  }

  // KD.kameraAyar
  ayar(a) {
    if (!a) return;
    if (a.kuzeyYukari !== undefined) this.kuzeyYukari = !!a.kuzeyYukari;
    if (a.otoYukselme !== undefined) this.otoYukselme = !!a.otoYukselme;
    if (Number.isFinite(a.fovTaban)) this.fovTaban = Math.max(40, Math.min(80, a.fovTaban));
    if (a.kip) this.kipAyarla(a.kip, false);
  }

  kipAyarla(k, kullaniciMi = false) {
    if (k === 'takip') k = 'arac';
    if (!KIPLER.has(k) || k === this.kip) return;
    if (k === 'serbest') {
      this.pivot.copy(this.hedef); this.pivotSabit = false;
      const d = new THREE.Vector3(this.px.d, this.py.d, this.pz.d).sub(this.pivot);
      this.yaricap = Math.max(4, Math.min(3000, d.length()));
      this.azimut = Math.atan2(d.x, d.z);
      this.egim = Math.acos(Math.max(-1, Math.min(1, d.y / this.yaricap)));
      this.sonDokunma = performance.now();
    }
    this.oncekiKip = this.kip;
    this.kip = k;
    if (TAKIP_KIPLERI.has(k)) this.sonTakipKipi = k;
    if (kullaniciMi && this.onKip) this.onKip(k);
  }

  // Pusula dokunuşu: kuzey ↔ önceki kip
  kuzeyDegistir() {
    if (this.kip === 'kuzey') this.kipAyarla(this.oncekiKip === 'kuzey' ? 'arac' : this.oncekiKip, true);
    else this.kipAyarla('kuzey', true);
  }
  // Düğme döngüsü
  kipDongusu() {
    const sira = ['arac', 'rota', 'kus', 'kuzey', 'genel'];
    const i = sira.indexOf(this.kip);
    this.kipAyarla(sira[(i + 1) % sira.length], true);
  }
  kuzeyYukariDegistir() { this.kuzeyYukari = !this.kuzeyYukari; }
  merkeze() { this.pivot.copy(this.hedef); this.pivotSabit = false; this.sonDokunma = performance.now(); }

  yakinlastir(delta) {
    const f = Math.pow(0.6, delta);   // her basış 1,67× (Serkan: + / − belirgin olsun)
    // 2 Ara 2026 (Serkan: "zoom in / zoom out en çoğa kadar"): yakın sınır araç tamponuna, uzak sınır şehir ölçeğine kadar
    if (this.kip === '2d') { this.ortoYari = Math.max(15, Math.min(20000, this.ortoYari * f)); this._orto(); }
    else if (this.kip === 'serbest') { this.yaricap = Math.max(4, Math.min(3000, this.yaricap * f)); this.sonDokunma = performance.now(); }
    else this.yakin = Math.max(0.15, Math.min(70, this.yakin * f));
  }

  aracDurumu(poz, yonRad, hizKmh) { this.hedef.copy(poz); this.yon = yonRad; this.hiz = hizKmh; }

  // Kavşak görünümü: yon -1 sol, +1 sağ, 0 kapat (kapanış ~2 sn)
  kavsak(yon) {
    if (yon) { this._sonKavsakYon = yon; this.kavsakYon = yon; }
    else this.kavsakYon = 0;
  }

  // Hıza göre takip parametreleri: 0–30 yakın/alçak, 30–80 orta, 80+ uzak/yüksek
  _hizParam() {
    const h = Math.max(0, this.hiz);
    const t1 = smooth(0, 30, h), t2 = smooth(30, 80, h);
    if (this.kip === 'yakin') return { d: 8 + 2 * t2, y: 3.5 + 1 * t2, pitch: 18 * D2R, fov: 62 };            // Tesla yakın
    // 8 Ara (Serkan "kamera sayılarını arttır"): omuz (aracın hemen arkası, alçak), geniş (yüksek ve uzak), tepe (aracın üstünden dik, yöne dönük)
    if (this.kip === 'omuz') return { d: 11 + 2 * t2, y: 4.6 + 0.8 * t2, pitch: 14 * D2R, fov: 64 };
    if (this.kip === 'genis') return { d: 85 + 20 * t2, y: 48 + 10 * t2, pitch: 40 * D2R, fov: this.fovTaban };
    if (this.kip === 'tepe') return { d: 14, y: 95 + 25 * t2, pitch: 80 * D2R, fov: this.fovTaban };
    if (this.kip === 'uzak') return { d: 45 + 8 * t2, y: 22 + 4 * t2, pitch: 38 * D2R, fov: this.fovTaban };   // uzak takip
    const d = lerp(lerp(35, 38, t1), 46, t2), y = lerp(lerp(18, 19, t1), 23, t2), p = lerp(lerp(35, 35, t1), 36, t2);
    const fov = this.fovTaban - 3 + 10 * smooth(0, 120, h);
    return { d, y, pitch: p * D2R, fov };
  }

  guncelle(dt) {
    const k = this.kip;
    this._kare++;
    // kavşak ağırlığı: açılış 2,5/s, kapanış 2 sn
    const kHedef = this.kavsakYon ? 1 : 0;
    this.kavsakAgirlik += (kHedef - this.kavsakAgirlik) * (1 - Math.exp(-dt * (kHedef ? 2.5 : 1.6)));
    // serbest: 8 sn dokunma yoksa takip kipine dön
    if (k === 'serbest' && performance.now() - this.sonDokunma > 8000) this.kipAyarla(this.sonTakipKipi, true);

    if (!SABIT_KIPLER.has(k) && this.persp.near !== 0.5) { this.persp.near = 0.5; this.persp.updateProjectionMatrix(); }
    const cizgiSol = !!this.solTrafik;
    let istPoz, istYaw, istPitch, istFov = this.fovTaban, rijit = false;
    if (k !== this._sonK) { this._sonK = k; this._gecis = 1.2; } else if (this._gecis > 0) this._gecis -= dt;
    const ka = this.kavsakAgirlik;
    if (k === 'sinematik' || k === 'helikopter') {
      // dururken araç çevresinde yavaş yörünge; hareket halinde arkadan hafif yana kaymış takip
      this._sinAci = (this._sinAci || 0) + dt * (this.hiz < 3 ? 0.18 : 0.04);
      const heli = k === 'helikopter';   // helikopter: yüksekten geniş, yavaş tur
      const d = (heli ? 95 : 20) * (heli ? Math.max(0.5, Math.min(8, this.yakin)) : 1)   /* 8 Ara: helikopterde şehir manzarasına kadar uzaklaşır */, yk = heli ? d * 0.62 : 9;
      const a = this.yon + Math.PI + this._sinAci;
      istPoz = new THREE.Vector3(this.hedef.x + Math.sin(a) * d, this.hedef.y + yk, this.hedef.z - Math.cos(a) * d);
      istYaw = Math.atan2(this.hedef.x - istPoz.x, -(this.hedef.z - istPoz.z));
      istPitch = (heli ? 32 : 26) * D2R; istFov = heli ? 50 : this.fovTaban;
    } else if (SABIT_KIPLER.has(k)) {
      // araç eksenleri: ileri (sin yon, −cos yon), sağ (cos yon, sin yon). + / − görüş açısını daraltır/genişletir.
      const ix = Math.sin(this.yon), iz = -Math.cos(this.yon), sx = Math.cos(this.yon), sz = Math.sin(this.yon);
      let il, sag, yuk, bak, pt, fv;
      // dikey telefonda yatay görüş açısı dar (~fov/2): kameralar aracın DIŞINDA ve yeterince uzakta durur
      if (k === 'surucu') { il = 0.75; sag = 0; yuk = 1.42; bak = 0; pt = 9 * D2R; fv = 74; }   // ön cam önü: kaput ve yol
      else if (k === 'yan') { il = 0.6; sag = 21 * Math.max(0.5, Math.min(4, this.yakin)); yuk = 2.4; bak = -Math.PI / 2; pt = 5 * D2R; fv = 46; }
      else if (k === 'drone') { il = -34; sag = 0; yuk = 40; bak = 0; pt = 46 * D2R; fv = 50; }          // yüksekten arkadan: yol ve çevre
      else if (k === 'capraz') { il = -9; sag = 5.5; yuk = 3.4; bak = -0.52; pt = 13 * D2R; fv = 56; }   // sağ arka çapraz
      else if (k === 'alcak') { il = -7.5; sag = 0; yuk = 1.25; bak = 0; pt = 3 * D2R; fv = 68; }        // yere yakın arkadan (hız hissi)
      else if (k === 'on') { il = 11; sag = 2.6; yuk = 2.3; bak = Math.PI + 0.23; pt = 9 * D2R; fv = 54; }   // önden araca bakış
      else { il = -3.6; sag = -3.3; yuk = 0.75; bak = 0.50; pt = 3 * D2R; fv = 66; }   // teker: sol arka çaprazdan ön tekerleğe ve şerit çizgisine bakar
      const p = new THREE.Vector3(this.hedef.x + ix * il + sx * sag, this.hedef.y + yuk, this.hedef.z + iz * il + sz * sag);
      p.y = Math.max(p.y, this.yuk(p.x, p.z) + 0.35);
      const yw = this.yon + bak;
      fv = Math.max(22, Math.min(100, fv * (k === 'yan' ? 1 : Math.sqrt(Math.max(0.2, Math.min(3, this.yakin))))));
      this.px.ata(p.x); this.py.ata(p.y); this.pz.ata(p.z); this.yaw.ata(yw); this.pitch.ata(pt);
      this.bx.ata(this.hedef.x); this.bz.ata(this.hedef.z);
      const cam = this.persp;
      cam.position.copy(p); cam.up.set(0, 1, 0);
      cam.lookAt(p.x + Math.sin(yw) * Math.cos(pt), p.y - Math.sin(pt), p.z - Math.cos(yw) * Math.cos(pt));
      this.fov.adim(fv, dt); if (Math.abs(cam.fov - this.fov.d) > 0.05) { cam.fov = this.fov.d; cam.updateProjectionMatrix(); }
      if (cam.near !== 0.15) { cam.near = 0.15; cam.updateProjectionMatrix(); }
      this.ilk = false;
      return;
    } else if (k === 'arac' || k === 'yakin' || k === 'uzak' || k === 'omuz' || k === 'genis' || k === 'tepe' || k === 'rota' || k === 'kuzey') {
      const hp = this._hizParam();
      // kavşakta kamera aracın arkasında kalır, yalnız hafifçe yükselir (2 Ara: yana kayıp savrulan kavşak görünümü dönüşü kötü gösteriyordu)
      let d = hp.d * this.yakin * (1 + 0.08 * ka);
      const y = hp.y * this.yakin * (1 + 0.22 * ka);
      d = Math.max(3.5, Math.min(2600, d));
      // Bakış: kamera aracı değil, aracın [ileriBakis] m önündeki yol noktasını hedefler → araç ekranın alt üçte birinde,
      // önündeki yol görünür (Serkan 30 Kas: araç ekranın tepesinde kalıyordu; sabit 35° bakış aracın gerisine düşüyordu).
      const ileriBakis = (k === 'yakin' || k === 'omuz' ? 14 : k === 'tepe' ? 6 : 22) + this.hiz * 0.35;
      istPitch = Math.atan2(y, d + ileriBakis) + 0.06 * ka; istFov = hp.fov;
      if (k === 'kuzey') istYaw = 0;
      else if (k === 'rota' && this.rotaIleri) {
        const ileri = Math.min(200, 80 + this.hiz * 1.2);
        const p = this.rotaIleri(ileri);
        const bakis = p ? Math.atan2(p[0] - this.hedef.x, -(p[1] - this.hedef.z)) : this.yon;
        // dönüşe doğru bakışı araç yönüyle harmanla (aşırı salınım olmasın)
        istYaw = this.yon + aciFark(this.yon, bakis) * 0.6;
      } else istYaw = this.yon;
      // KURAL (8 Ara): araç yönü GPS örneğiyle basamak basamak değişir; konum ve bakış AYRI yaylarla izlenince dönüşte araç kadrajda
      // sağa sola savrulup titriyordu. Yön önce tek yayla yumuşatılır, kamera konumu ve bakışı o yumuşak yöne RİJİT bağlanır.
      if (!this.yawT) this.yawT = new Yay(istYaw, 3.2);
      if (this.ilk) this.yawT.ata(istYaw);
      istYaw = this.yawT.adim(istYaw, dt, true); rijit = !(this._gecis > 0);
      // (kavşakta yana pan kaldırıldı: kamera aracın dönüşünü izler)
      // bakış hedefi araçtan biraz geride (takip hissi) — ayrı sönümleme
      this.bx.adim(this.hedef.x, dt); this.bz.adim(this.hedef.z, dt);
      istPoz = new THREE.Vector3(this.bx.d - Math.sin(istYaw) * d, this.hedef.y + y, this.bz.d + Math.cos(istYaw) * d);
    } else if (k === 'kus') {
      const y = Math.max(25, Math.min(7000, 300 * this.yakin));
      istYaw = this.kuzeyYukari ? 0 : this.yon;
      istPitch = 75 * D2R;
      this.bx.adim(this.hedef.x, dt); this.bz.adim(this.hedef.z, dt);
      const d = y * 0.27;
      istPoz = new THREE.Vector3(this.bx.d - Math.sin(istYaw) * d, this.hedef.y + y, this.bz.d + Math.cos(istYaw) * d);
    } else if (k === 'genel') {
      const s = this.rotaSinir?.();
      const x0 = Math.min(s?.x0 ?? this.hedef.x, this.hedef.x), x1 = Math.max(s?.x1 ?? this.hedef.x, this.hedef.x);
      const z0 = Math.min(s?.z0 ?? this.hedef.z, this.hedef.z), z1 = Math.max(s?.z1 ?? this.hedef.z, this.hedef.z);
      const en = Math.max((x1 - x0) / Math.max(1, this.persp.aspect), z1 - z0, 200);
      const y = Math.min(8000, (en / 2) / Math.tan(this.fovTaban * D2R / 2) * 1.2 * this.yakin + 60);
      istYaw = 0; istPitch = 89 * D2R;
      istPoz = new THREE.Vector3((x0 + x1) / 2, y, (z0 + z1) / 2 + 0.01);
    } else if (k === '2d') {
      this.orto.position.set(this.hedef.x, this.hedef.y + 3000, this.hedef.z);
      this.orto.up.set(0, 0, -1);
      this.orto.lookAt(this.hedef.x, 0, this.hedef.z);
      this.ilk = false;
      return;
    } else { // serbest: doğrudan
      if (!this.pivotSabit) this.pivot.copy(this.hedef);
      const se = Math.sin(this.egim), ce = Math.cos(this.egim);
      const poz = new THREE.Vector3(this.pivot.x + Math.sin(this.azimut) * se * this.yaricap, this.pivot.y + ce * this.yaricap, this.pivot.z + Math.cos(this.azimut) * se * this.yaricap);
      poz.y = Math.max(this.yuk(poz.x, poz.z) + 1.5, poz.y);
      this.px.ata(poz.x); this.py.ata(poz.y); this.pz.ata(poz.z);
      this.persp.position.copy(poz); this.persp.up.set(0, 1, 0);
      this.persp.lookAt(this.pivot.x, this.pivot.y + 1, this.pivot.z);
      this.yaw.ata(this.azimut + Math.PI); this.pitch.ata(Math.PI / 2 - this.egim);
      this.fov.adim(this.fovTaban, dt); this.persp.fov = this.fov.d; this.persp.updateProjectionMatrix();
      this.ilk = false;
      return;
    }

    // yaylar (ani GPS sıçramasında > 150 m: zıpla)
    if (this.ilk || Math.hypot(istPoz.x - this.px.d, istPoz.z - this.pz.d) > 150) {
      this.px.ata(istPoz.x); this.py.ata(istPoz.y); this.pz.ata(istPoz.z);
      this.yaw.ata(istYaw); this.pitch.ata(istPitch); this.fov.ata(istFov);
      this.bx.ata(this.hedef.x); this.bz.ata(this.hedef.z);
      this.ilk = false;
    } else {
      if (rijit) { this.px.ata(istPoz.x); this.pz.ata(istPoz.z); this.yaw.ata(istYaw); this.py.adim(istPoz.y, dt); }
      else { this.px.adim(istPoz.x, dt); this.py.adim(istPoz.y, dt); this.pz.adim(istPoz.z, dt); this.yaw.adim(istYaw, dt, true); }
      this.pitch.adim(istPitch, dt); this.fov.adim(istFov, dt);
    }
    // çarpışma koruması (zemin/arazi altına inmez)
    let y = Math.max(this.yuk(this.px.d, this.pz.d) + 1.5, this.py.d);
    if (this.otoYukselme && k !== 'genel' && k !== 'kus') y = this._binaKacin(this.px.d, y, this.pz.d);
    const cam = this.persp;
    cam.position.set(this.px.d, y, this.pz.d);
    cam.up.set(0, 1, 0);
    const yw = this.yaw.d, pt = this.pitch.d;
    cam.lookAt(this.px.d + Math.sin(yw) * Math.cos(pt), y - Math.sin(pt), this.pz.d - Math.cos(yw) * Math.cos(pt));
    if (Math.abs(cam.fov - this.fov.d) > 0.05) { cam.fov = this.fov.d; cam.updateProjectionMatrix(); }
  }

  // Araç–kamera doğrusunda bina varsa kamerayı yükselt (4 karede bir denetim)
  _binaKacin(x, y, z) {
    if (!this.binaMeshleri) return y;
    if (this._kare % 4 !== 0) return this._kacinYumusak(y);
    const meshler = this.binaMeshleri();
    let ekY = 0;
    if (meshler.length) {
      const hedef = new THREE.Vector3(this.hedef.x, this.hedef.y + 1.5, this.hedef.z);
      for (let deneme = 0; deneme < 8; deneme++) {
        const kam = new THREE.Vector3(x, y + ekY, z);
        const yon = kam.clone().sub(hedef); const uz = yon.length(); yon.normalize();
        this._ray.set(hedef, yon); this._ray.far = uz;
        if (!this._ray.intersectObjects(meshler, false).length) break;
        ekY += 6;
      }
    }
    // yükselme hemen, iniş yavaş
    this._kacinEk = ekY ? ekY : 0;
    return this._kacinYumusak(y);
  }
  // KURAL (8 Ara, Serkan "dönüşlerde kamera kesik kesik titriyor"): bina kaçınma yükselmesi 6 m'lik basamakla ANINDA oluyordu;
  // artık ek yükseklik her karede hedefe yumuşak yaklaşır (çıkış ~0,5 sn, iniş ~1,5 sn), basamak görünmez.
  _kacinYumusak(y) {
    const h = this._kacinEk || 0, e = this._kacinS || 0;
    this._kacinS = e + (h - e) * (h > e ? 0.07 : 0.025);
    if (this._kacinS < 0.02) this._kacinS = 0;
    return y + this._kacinS;
  }

  merkez() { return this.kip === 'serbest' ? this.pivot : this.hedef; }

  // Araç ekranda mı
  aracEkranda() {
    const v = this.hedef.clone().project(this.aktif);
    return Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1;
  }

  zeminNoktasi(px, py) {
    const r = this.canvas.getBoundingClientRect();
    const nd = new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(nd, this.aktif);
    const v = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), v) ? v : null;
  }

  // ---------- Dokunma / fare ----------
  _olaylar() {
    const c = this.canvas;
    const isaretler = new Map();
    let basla = null, hareketEtti = false, uzunZaman = null, oncekiMesafe = 0, oncekiOrta = null;
    const kaldir = () => { if (uzunZaman) { clearTimeout(uzunZaman); uzunZaman = null; } };
    const serbesteGec = () => { if (this.kip !== 'serbest' && this.kip !== '2d') this.kipAyarla('serbest', true); this.sonDokunma = performance.now(); };

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture?.(e.pointerId);
      isaretler.set(e.pointerId, { x: e.clientX, y: e.clientY, tus: e.button });
      this.sonDokunma = performance.now();
      if (isaretler.size === 1) {
        basla = { x: e.clientX, y: e.clientY, t: performance.now() };
        hareketEtti = false;
        kaldir();
        uzunZaman = setTimeout(() => {
          if (!hareketEtti && isaretler.size === 1 && this.onUzunBas) this.onUzunBas(basla.x, basla.y);
          uzunZaman = null;
        }, 450);
      } else if (isaretler.size === 2) {
        kaldir();
        const [a, b] = [...isaretler.values()];
        oncekiMesafe = Math.hypot(a.x - b.x, a.y - b.y);
        oncekiOrta = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }
    });

    c.addEventListener('pointermove', (e) => {
      const i = isaretler.get(e.pointerId);
      if (!i) return;
      const dx = e.clientX - i.x, dy = e.clientY - i.y;
      i.x = e.clientX; i.y = e.clientY;
      if (basla && Math.hypot(e.clientX - basla.x, e.clientY - basla.y) > 14) { hareketEtti = true; kaldir(); }   // uzun basmada parmak titremesi serbest kipe düşürmesin
      this.sonDokunma = performance.now();
      if (isaretler.size === 1) {
        if (!hareketEtti || this.kip === '2d') return;
        serbesteGec();
        if (i.tus === 2 || e.shiftKey) this._kaydir(dx, dy);
        else { this.azimut -= dx * 0.006; this.egim = Math.max(0.12, Math.min(1.35, this.egim - dy * 0.004)); }
      } else if (isaretler.size === 2) {
        const [a, b] = [...isaretler.values()];
        const mesafe = Math.hypot(a.x - b.x, a.y - b.y);
        const orta = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (oncekiMesafe > 0) {
          const oran = oncekiMesafe / mesafe;
          if (this.kip === '2d') { this.ortoYari = Math.max(15, Math.min(20000, this.ortoYari * oran)); this._orto(); }
          else if (this.kip === 'serbest') this.yaricap = Math.max(4, Math.min(3000, this.yaricap * oran));
          else this.yakin = Math.max(0.15, Math.min(70, this.yakin * oran));
        }
        if (oncekiOrta && this.kip === 'serbest') {
          // düşey: eğ, yatay: kaydır
          this.egim = Math.max(0.12, Math.min(1.35, this.egim - (orta.y - oncekiOrta.y) * 0.004));
          this._kaydir(orta.x - oncekiOrta.x, 0);
        }
        oncekiMesafe = mesafe; oncekiOrta = orta;
      }
    });

    const bitir = (e) => {
      isaretler.delete(e.pointerId);
      if (isaretler.size === 0 && basla) {
        const sure = performance.now() - basla.t;
        if (!hareketEtti && sure < 350) {
          const son = this._sonDokun;
          if (son && performance.now() - son.t < 320 && Math.hypot(son.x - basla.x, son.y - basla.y) < 30) {
            this._sonDokun = null; this.yakinlastir(1); if (this.onCiftDokun) this.onCiftDokun(); // çift dokunma → yakınlaştır
          } else { this._sonDokun = { x: basla.x, y: basla.y, t: performance.now() }; if (this.onDokun) this.onDokun(basla.x, basla.y); }
        }
        basla = null;
      }
      if (isaretler.size < 2) { oncekiMesafe = 0; oncekiOrta = null; }
      kaldir();
    };
    c.addEventListener('pointerup', bitir);
    c.addEventListener('pointercancel', (e) => { isaretler.delete(e.pointerId); if (isaretler.size < 2) { oncekiMesafe = 0; oncekiOrta = null; } /* uzun basma zamanlayıcısı korunur */ });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.kip === 'serbest') this.sonDokunma = performance.now();
      this.yakinlastir((e.deltaY > 0 ? -1 : 1) * 0.6);
    }, { passive: false });
  }

  _kaydir(dx, dy) {
    const olcek = this.yaricap * 0.0018;
    const sag = new THREE.Vector3(Math.cos(this.azimut), 0, -Math.sin(this.azimut));
    const ileri = new THREE.Vector3(-Math.sin(this.azimut), 0, -Math.cos(this.azimut));
    this.pivot.addScaledVector(sag, -dx * olcek).addScaledVector(ileri, dy * olcek);
    this.pivotSabit = true;
  }
}
