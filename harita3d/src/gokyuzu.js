// Gökyüzü ve meteoroloji motoru: fiziksel atmosfer (three Sky), güneş konumu NOAA formülü (lat, lng, UTC; KD.ayarla({saat_ms})
// ile sabitlenebilir), şafak/gün/akşam kızıllığı/alacakaranlık/gece kendiliğinden; yön ışığı ve yarımküre ışığı güneşe bağlı;
// gece yıldız alanı + ay (faz yaklaşığı); bulut örtüsü (yüzdeye göre kubbede kayan bulut katmanı, alçak bulut koyu, %100'de
// güneş sönük); fırtına şimşeği; görüş mesafesine göre sis; rota noktalarına göre kademeli hava geçişi (10 sn).
// Gece paleti KD.ayarla({temaOto:true}) ile güneş -6° altında otomatik.
import * as THREE from 'three';
import { palet } from './renk.js';
import { Sky } from 'three/addons/objects/Sky.js';

const D2R = Math.PI / 180;

// NOAA güneş konumu: {yukseklik (rad), azimut (rad, kuzeyden saat yönü)}
export function gunesKonumu(lat, lng, ms) {
  const d = new Date(ms);
  const gun = d.getTime() / 86400000 + 2440587.5; // Jülyen günü
  const T = (gun - 2451545.0) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const Mr = M * D2R;
  const C = Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) + Math.sin(3 * Mr) * 0.000289;
  const gercekBoylam = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = gercekBoylam - 0.00569 - 0.00478 * Math.sin(omega * D2R);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * D2R);
  const dekl = Math.asin(Math.sin(eps * D2R) * Math.sin(lambda * D2R));
  const y = Math.tan(eps * D2R / 2) ** 2;
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const zamanDenk = 4 * (y * Math.sin(2 * L0 * D2R) - 2 * e * Math.sin(Mr) + 4 * e * y * Math.sin(Mr) * Math.cos(2 * L0 * D2R) - 0.5 * y * y * Math.sin(4 * L0 * D2R) - 1.25 * e * e * Math.sin(2 * Mr)) / D2R;
  const dakikaUTC = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
  const gercekGunes = (dakikaUTC + zamanDenk + 4 * lng) % 1440;
  const saatAcisi = (gercekGunes / 4 < 0 ? gercekGunes / 4 + 180 : gercekGunes / 4 - 180) * D2R;
  const latR = lat * D2R;
  const cosZ = Math.sin(latR) * Math.sin(dekl) + Math.cos(latR) * Math.cos(dekl) * Math.cos(saatAcisi);
  const zenit = Math.acos(Math.max(-1, Math.min(1, cosZ)));
  let az = Math.acos(Math.max(-1, Math.min(1, ((Math.sin(latR) * Math.cos(zenit)) - Math.sin(dekl)) / (Math.cos(latR) * Math.sin(zenit) || 1e-9))));
  az = saatAcisi > 0 ? (az + Math.PI) % (2 * Math.PI) : (3 * Math.PI - az) % (2 * Math.PI);
  return { yukseklik: Math.PI / 2 - zenit, azimut: az };
}

// Ay fazı yaklaşığı 0..1 (0 yeni ay, 0,5 dolunay)
function ayFazi(ms) { const sinodik = 29.530588853; const gun = (ms / 86400000 - 10957.5 - 6.3) % sinodik; return ((gun < 0 ? gun + sinodik : gun) / sinodik); }

export class Gokyuzu {
  constructor(sahne, hava) {
    this.sahne = sahne; this.hm = hava; hava.gokyuzuVar = true; // hm: hava motoru (parçacık/ışık/sis)
    this.lat = 36.77; this.lng = 28.80; this.saatMs = null; this.geceZorla = null;
    this.sky = new Sky(); this.sky.scale.setScalar(45000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 6; u.rayleigh.value = 1.8; u.mieCoefficient.value = 0.006; u.mieDirectionalG.value = 0.8;
    sahne.add(this.sky);
    this.gunes = new THREE.Vector3(0, 1, 0);
    // yıldızlar
    const n = 1800, poz = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, b = Math.acos(Math.random() * 0.98); const r = 38000; poz[i * 3] = r * Math.sin(b) * Math.cos(a); poz[i * 3 + 1] = r * Math.cos(b); poz[i * 3 + 2] = r * Math.sin(b) * Math.sin(a); }
    const yg = new THREE.BufferGeometry(); yg.setAttribute('position', new THREE.BufferAttribute(poz, 3));
    this.yildizM = new THREE.PointsMaterial({ color: 0xFFFFFF, size: 55, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.yildizlar = new THREE.Points(yg, this.yildizM); this.yildizlar.frustumCulled = false; sahne.add(this.yildizlar);
    // ay
    this.ayM = new THREE.SpriteMaterial({ map: ayDoku(0.5), transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.ay = new THREE.Sprite(this.ayM); this.ay.scale.set(1600, 1600, 1); sahne.add(this.ay);
    // bulut örtüsü: kubbede kayan tek katman (büyük düzlem, alçak/yüksek iki doku karışımı)
    this.bulutDoku = bulutDoku();
    this.bulutM = new THREE.MeshBasicMaterial({ map: this.bulutDoku, transparent: true, opacity: 0, depthWrite: false, fog: false, color: 0xFFFFFF, side: THREE.DoubleSide });
    this.bulut = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), this.bulutM);
    this.bulut.rotation.x = Math.PI / 2; this.bulut.position.y = 1800; this.bulut.renderOrder = -1; sahne.add(this.bulut);
    this.bulutYuzde = 0; this.bulutAlcak = 0; this.ruzgar = { kmh: 0, yon: 0 };
    this.hedefHava = null; this.mevcutHava = null; this.gecis = 0; this.havaNoktalari = [];
    this.simsekZaman = 0; this.simsek = 0; this.kod = 0;
    this.sonGunes = 0; this.guncelGece = false;
    this._gorunum(0.3, 0);
  }

  saat(ms) { this.saatMs = ms; }
  konum(lat, lng) { this.lat = lat; this.lng = lng; }
  tema(gece) { this.geceZorla = gece; }
  geceMi() { return this.guncelGece; }

  // KD.hava.guncel (genişletilmiş alanlar)
  hava(g) {
    if (!g) return;
    this.hedefHava = { ...g }; this.gecis = 0;
    if (!this.mevcutHava) this.mevcutHava = { ...g };
    this.kod = g.kod ?? 0;
  }
  noktalar(liste, yerel) {
    this.havaNoktalari = (liste || []).filter(n => Number.isFinite(n.lat) && Number.isFinite(n.lng)).map(n => { const [x, z] = yerel.konum(n.lat, n.lng); return { ...n, x, z }; });
  }

  adim(dt, aracPoz, saatMs) {
    // rota üzerindeki en yakın hava noktası → hedef durum (10 sn kademeli)
    if (this.havaNoktalari.length && (this._noktaSayac = (this._noktaSayac || 0) + dt) > 2) {
      this._noktaSayac = 0;
      let en = null, ed = Infinity;
      for (const n of this.havaNoktalari) { const d = Math.hypot(n.x - aracPoz.x, n.z - aracPoz.z); if (d < ed) { ed = d; en = n; } }
      if (en && ed < 15000 && en !== this._sonNokta) { this._sonNokta = en; this.hedefHava = { ...(this.hedefHava || {}), ...en }; this.gecis = 0; }
    }
    if (this.hedefHava) {
      this.gecis = Math.min(1, this.gecis + dt / 10);
      const m = this.mevcutHava || this.hedefHava, h = this.hedefHava, t = this.gecis;
      const karisim = (a, b) => (Number.isFinite(a) ? a : (b ?? 0)) + ((Number.isFinite(b) ? b : (a ?? 0)) - (Number.isFinite(a) ? a : (b ?? 0))) * t;
      const g = { kod: t > 0.5 ? h.kod : m.kod, yagis: karisim(m.yagis, h.yagis), kar: karisim(m.kar, h.kar), sicaklik: karisim(m.sicaklik, h.sicaklik), ruzgar_kmh: karisim(m.ruzgar_kmh, h.ruzgar_kmh), ruzgar_yon: h.ruzgar_yon ?? m.ruzgar_yon ?? 0, gorus_m: karisim(m.gorus_m, h.gorus_m), bulut: karisim(m.bulut, h.bulut), bulut_alcak: karisim(m.bulut_alcak, h.bulut_alcak) };
      if (t >= 1) this.mevcutHava = { ...h };
      this._uygula(g, dt);
    }
    // güneş
    const ms = saatMs ?? this.saatMs ?? Date.now();
    if ((this._gunesSayac = (this._gunesSayac || 0) + dt) > 1 || !this._gunesHazir) {
      this._gunesSayac = 0; this._gunesHazir = true;
      const g = gunesKonumu(this.lat, this.lng, ms);
      // KD.tema zorlaması: gündüz paletinde ışık en az 40° güneş gibi, gece paletinde güneş batık (harita okunur kalır)
      if (this.geceZorla === false && g.yukseklik < 40 * D2R) g.yukseklik = 40 * D2R;
      if (this.geceZorla === true && g.yukseklik > -12 * D2R) g.yukseklik = -12 * D2R;
      this.sonGunes = g.yukseklik;
      const ay = ayFazi(ms);
      this._gunesUygula(g, ay);
    }
    // bulut kayması (rüzgâr)
    const hiz = (this.ruzgar.kmh / 3.6) * 0.00002;
    this.bulutDoku.offset.x += Math.sin(this.ruzgar.yon * D2R) * hiz * dt * 60; this.bulutDoku.offset.y += Math.cos(this.ruzgar.yon * D2R) * hiz * dt * 60;
    this.bulut.position.x = aracPoz.x; this.bulut.position.z = aracPoz.z; this.bulut.position.y = (aracPoz.y || 0) + 1800;   // rakımdan bağımsız (Isparta 1050 m'de katman kameraya 750 m kalıp kumlanıyordu)
    this.sky.position.copy(aracPoz); this.yildizlar.position.copy(aracPoz); this._merkez = aracPoz;
    // şimşek (kod 95–99)
    if (this.kod >= 95) {
      this.simsekZaman -= dt;
      if (this.simsekZaman <= 0) { this.simsek = 1; this.simsekZaman = 3 + Math.random() * 9; }
    }
    if (this.simsek > 0) { this.simsek = Math.max(0, this.simsek - dt * 7); this.hm.ortam.intensity = this._ortamTaban + this.simsek * 6; this.sky.material.uniforms.rayleigh.value = 1.8 + this.simsek * 6; }
  }

  _uygula(g, dt) {
    // bulut
    this.bulutYuzde = Math.max(0, Math.min(100, g.bulut ?? (g.kod >= 51 ? 90 : g.kod === 3 ? 80 : g.kod === 2 ? 50 : g.kod === 1 ? 20 : 0)));
    this.bulutAlcak = Math.max(0, Math.min(100, g.bulut_alcak ?? (g.kod >= 51 ? 70 : 0)));
    this.bulutM.opacity = Math.min(0.92, this.bulutYuzde / 100 * 0.95);
    const koyu = 1 - this.bulutAlcak / 100 * 0.45 - (this.kod >= 95 ? 0.2 : 0);
    this.bulutM.color.setScalar(koyu);
    this.ruzgar = { kmh: g.ruzgar_kmh || 0, yon: g.ruzgar_yon || 0 };
    // yağış ve rüzgâr → parçacıklar (hava.js)
    this.hm.yagisAyar(g, this.ruzgar);
    // görüş → sis
    this.hm.gorusAyar(g.gorus_m);
    this._gorunum(this.bulutYuzde / 100, this.bulutAlcak / 100);
  }

  _gorunum(bulut, alcak) { this.sky.material.uniforms.turbidity.value = 4 + bulut * 14; this.sky.material.uniforms.mieCoefficient.value = 0.005 + bulut * 0.02; }

  _gunesUygula(g, ay) {
    const yuk = g.yukseklik, az = g.azimut;
    const bulutO = this.bulutYuzde / 100;
    const sonuk = 1 - bulutO * 0.55;            // %100 bulutta güneş sönük, yarımküre telafi eder (harita okunur kalır)
    // güneş vektörü (kuzey -z, doğu +x)
    this.gunes.set(Math.sin(az) * Math.cos(yuk), Math.sin(yuk), -Math.cos(az) * Math.cos(yuk));
    this.sky.material.uniforms.sunPosition.value.copy(this.gunes);
    const gun = Math.max(0, Math.min(1, (yuk + 6 * D2R) / (18 * D2R)));  // -6°..12° geçiş
    const alaca = Math.max(0, 1 - Math.abs(yuk) / (8 * D2R));             // ufka yakın kızıllık
    const h = this.hm;
    // yön ışığı (güneş ya da ay)
    const gunesRenk = new THREE.Color(0xFFF6E6).lerp(new THREE.Color(0xFF9A5A), alaca * 0.7);
    if (yuk > -3 * D2R) { h.gunes.color.copy(gunesRenk); h.gunes.intensity = (0.4 + 2.4 * gun) * sonuk; h.gunesYon.set(this.gunes.x, Math.max(0.1, this.gunes.y), this.gunes.z).normalize(); }
    else { h.gunes.color.set(0xC4CFF0); h.gunes.intensity = 0.95 + 0.45 * Math.abs(Math.sin(ay * Math.PI)); h.gunesYon.set(-this.gunes.x, 0.8, -this.gunes.z).normalize(); }
    // yarımküre: gökyüzü rengi
    const gok = new THREE.Color(0xE9EFFA).lerp(new THREE.Color(0x9FAEDC), 1 - gun).lerp(new THREE.Color(0xFFB088), alaca * 0.35);
    // 1 Ara (canlı palet): gece siyaha kaçmasın — gece yarımküre 1,6, ortam 0,9 (gündüz değerleri aynı)
    h.hemi.color.copy(gok); h.hemi.intensity = (0.35 + 0.6 * gun + 1.25 * (1 - gun)) * (1 + bulutO * 0.5);
    this._ortamTaban = 0.35 + 0.35 * gun + 0.55 * (1 - gun);
    // 7 Ara 2026: açık paletlerde gündüz dolgu ışığı az → güneşe bakan çatı ile gölgedeki cephe ayrışır (kutu hacmi okunur)
    if (palet.ad !== 'lacivert') { const k = 1 - 0.3 * gun; h.hemi.intensity *= k; this._ortamTaban *= 1 - 0.4 * gun; }
    h.ortam.intensity = this._ortamTaban;
    // sis rengi ufuk rengine
    const sisRenk = new THREE.Color(0xDCE9F5).lerp(new THREE.Color(0x141B4A), 1 - gun).lerp(new THREE.Color(0xE9A070), alaca * 0.4);
    if (h.sahne.fog) h.sahne.fog.color.copy(sisRenk);
    // gece: atmosfer gölgelendiricisi güneş ufkun altındayken siyah verir → lacivert gökyüzü zemini (siyah yok kuralı)
    const geceGok = gun < 0.12;
    this.sky.visible = !geceGok;
    if (geceGok) { if (!this._geceZemin) this._geceZemin = new THREE.Color(); this._geceZemin.set(0x18235F).lerp(new THREE.Color(0x2A3A8A), gun / 0.12); h.sahne.background = this._geceZemin; }
    else h.sahne.background = null;
    // yıldız ve ay
    const gece = Math.max(0, Math.min(1, (-yuk - 2 * D2R) / (8 * D2R)));
    this.yildizM.opacity = gece * (1 - this.bulutYuzde / 100);
    this.ayM.opacity = gece * (1 - this.bulutYuzde / 100 * 0.9);
    const ayAz = az + Math.PI, ayYuk = Math.max(0.15, -yuk * 0.8 + 0.2);
    this.ay.position.set(Math.sin(ayAz) * Math.cos(ayYuk) * 30000, Math.sin(ayYuk) * 30000, -Math.cos(ayAz) * Math.cos(ayYuk) * 30000).add(this._merkez || new THREE.Vector3());
    if (Math.abs((this._ayFaz || 0) - ay) > 0.02) { this._ayFaz = ay; this.ayM.map = ayDoku(ay); this.ayM.needsUpdate = true; }
    // gece paleti kararı: güneş -6° altında (KD.tema zorlaması varsa o)
    this.guncelGece = this.geceZorla != null ? this.geceZorla : yuk < -6 * D2R;
    this.sky.material.uniforms.rayleigh.value = 1.8 + (1 - gun) * 0.5;
  }
}

function ayDoku(faz) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#F4F1E6'; x.beginPath(); x.arc(64, 64, 56, 0, Math.PI * 2); x.fill();
  // faz gölgesi: 0 yeni, 0,5 dolunay
  const k = Math.cos(faz * Math.PI * 2);
  x.fillStyle = 'rgba(11,16,48,0.92)';
  x.beginPath(); x.arc(64, 64, 56, -Math.PI / 2, Math.PI / 2, faz < 0.5); x.ellipse(64, 64, Math.abs(k) * 56, 56, 0, Math.PI / 2, -Math.PI / 2, (faz < 0.5) !== (k < 0)); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function bulutDoku() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const r = 18 + Math.random() * 46, px = Math.random() * 512, py = Math.random() * 512;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(8, 8); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
