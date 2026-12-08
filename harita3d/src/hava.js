// Hava ve ışık: gece/gündüz, yağmur çizgileri, kar noktaları, sis; rota yol durumu rengi.
import * as THREE from 'three';
import { renk } from './renk.js';

// WMO hava kodu → tür
export function havaTuru(k) {
  const kod = k?.kod ?? -1;
  if ((k?.dolu ?? 0) > 0 || kod === 96 || kod === 99) return 'dolu';   // gök gürültülü fırtına + dolu (WMO 96, 99)
  if ((k?.kar ?? 0) > 0 || (kod >= 71 && kod <= 77) || kod === 85 || kod === 86) return 'kar';
  if ((k?.yagis ?? 0) > 0 || (kod >= 51 && kod <= 67) || (kod >= 80 && kod <= 82) || kod >= 95) return 'yagmur';
  if (kod === 45 || kod === 48) return 'sis';
  return 'acik';
}

// Rota noktası yol durumu: 'kuru' | 'islak' | 'kar' | 'buz'
export function yolDurumu(n) {
  if (n?.yol) return n.yol;
  const t = havaTuru(n);
  const sicak = n?.sicaklik;
  if (t === 'kar') return sicak != null && sicak <= 0 ? 'buz' : 'kar';
  if (t === 'yagmur' || t === 'dolu') return sicak != null && sicak <= 1 ? 'buz' : 'islak';
  if (sicak != null && sicak <= -2) return 'buz';
  return 'kuru';
}
export function yolDurumRenk(durum, gece) {
  switch (durum) {
    case 'islak': return renk('rotaIslak', gece);
    case 'kar': return renk('rotaKar', gece);
    case 'buz': return renk('rotaBuz', gece);
    default: return renk('rota', gece);
  }
}

// Yuvarlak, kenarı yumuşak tane (kar/dolu): kare nokta yerine
let _tane;
function taneDoku() {
  if (_tane) return _tane;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 15);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
  _tane = new THREE.CanvasTexture(c);
  return _tane;
}

export class Hava {
  constructor(sahne) {
    this.sahne = sahne;
    this.gece = false;
    this.tur = 'acik';
    this.siddet = 0;

    // three r155+ fiziksel ışık birimleri: Lambert için toplam ≈ 3 gündüz
    this.hemi = new THREE.HemisphereLight(0xE9EFFA, 0x6B738F, 1.3);
    this.gunes = new THREE.DirectionalLight(0xFFF6E6, 1.9);
    this.gunes.position.set(300, 600, -220);
    this.gunesYon = new THREE.Vector3(0.45, 0.8, -0.35).normalize(); // gökyüzü motoru günceller
    this.ortam = new THREE.AmbientLight(0xFFFFFF, 0.6);
    // gölge: araç çevresi ±140 m, 1024 harita (mobil)
    this.gunes.castShadow = true;
    this.gunes.shadow.mapSize.set(2048, 2048);   // net gölge = derinlik hissi
    const sc = this.gunes.shadow.camera;
    sc.left = -160; sc.right = 160; sc.top = 160; sc.bottom = -160; sc.near = 1; sc.far = 3000;
    this.gunes.shadow.bias = -0.0008; this.gunes.shadow.normalBias = 0.4; this.gunes.shadow.radius = 2.5;   // gölge kenarı yumuşak (tırtık yok)
    sahne.add(this.hemi, this.gunes, this.gunes.target, this.ortam);

    sahne.fog = new THREE.FogExp2(renk('gokyuzu', false), 0.00085);

    // Yağmur: çizgi parçacıklar (LineSegments)
    this.yagmurN = 3200;   // 2 Ara 2026: 1400 çizgi 70 m'lik kutuda seçilmiyordu; kutu küçüldü, çizgi sayısı ve boyu arttı
    const yp = new Float32Array(this.yagmurN * 6);
    this.yagmurHiz = new Float32Array(this.yagmurN);
    this.yagmurGeo = new THREE.BufferGeometry();
    this.yagmurGeo.setAttribute('position', new THREE.BufferAttribute(yp, 3));
    this.yagmur = new THREE.LineSegments(this.yagmurGeo, new THREE.LineBasicMaterial({ color: 0xE4EEFF, transparent: true, opacity: 0.7 }));
    this.yagmur.visible = false; this.yagmur.frustumCulled = false;
    sahne.add(this.yagmur);

    // Kar: noktalar
    this.karN = 3000;
    const kp = new Float32Array(this.karN * 3);
    this.karSapma = new Float32Array(this.karN);
    this.karGeo = new THREE.BufferGeometry();
    this.karGeo.setAttribute('position', new THREE.BufferAttribute(kp, 3));
    this.kar = new THREE.Points(this.karGeo, new THREE.PointsMaterial({ color: 0xFFFFFF, size: 0.3, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false, map: taneDoku(), alphaTest: 0.05 }));
    this.kar.visible = false; this.kar.frustumCulled = false;
    sahne.add(this.kar);

    this.fogCarpan = 1; // kamera kipine göre (yüksek kiplerde sis azaltılır)
    this.kutu = 46; // parçacık alanı (m), kamera hedefi çevresinde
    this.yukseklik = 26;
    this._tohumla();
    this.tema(false);
  }

  _tohumla() {
    const yp = this.yagmurGeo.attributes.position.array;
    for (let i = 0; i < this.yagmurN; i++) {
      const x = (Math.random() - 0.5) * this.kutu, z = (Math.random() - 0.5) * this.kutu, y = Math.random() * this.yukseklik;
      yp[i * 6] = x; yp[i * 6 + 1] = y; yp[i * 6 + 2] = z;
      yp[i * 6 + 3] = x; yp[i * 6 + 4] = y + 1.6; yp[i * 6 + 5] = z;
      this.yagmurHiz[i] = 14 + Math.random() * 8;
    }
    const kp = this.karGeo.attributes.position.array;
    for (let i = 0; i < this.karN; i++) {
      kp[i * 3] = (Math.random() - 0.5) * this.kutu; kp[i * 3 + 1] = Math.random() * this.yukseklik; kp[i * 3 + 2] = (Math.random() - 0.5) * this.kutu;
      this.karSapma[i] = Math.random() * Math.PI * 2;
    }
  }

  // Kalite: gölge açık/kapalı ve harita boyutu; boyut değişince eski gölge dokusu bırakılır
  golge(acik, boyut) {
    this.gunes.castShadow = !!acik;
    if (boyut && this.gunes.shadow.mapSize.x !== boyut) { this.gunes.shadow.mapSize.set(boyut, boyut); this.gunes.shadow.map?.dispose(); this.gunes.shadow.map = null; }
  }

  tema(gece) {
    this.gece = !!gece;
    if (gece) {
      this.hemi.color.set(0xB8C6F5); this.hemi.groundColor.set(0x4652A0); this.hemi.intensity = 2.1;   // 1 Ara (canlı palet): gece siyaha kaçmasın   // 1 Ara: gece daha aydınlık (derinlik için cephe/çatı farkı okunsun)
      this.gunes.color.set(0xC9D4F5); this.gunes.intensity = 1.3;
      this.ortam.intensity = 1.45;
    } else {
      this.hemi.color.set(0xE9EFFA); this.hemi.groundColor.set(0x6B738F); this.hemi.intensity = 1.05;
      this.gunes.color.set(0xFFF6E6); this.gunes.intensity = 2.35;
      this.ortam.intensity = 0.42;   // 6 Ara: gölge belirgin (güneş güçlü, dolgu ışığı az)
    }
    this._isikTaban = { g: this.gunes.intensity, h: this.hemi.intensity };
    this._gokyuzu();
  }

  // Gökyüzü motorundan: yağış mm/sa kademeleri (0,5 / 2 / 8), kar cm/sa, rüzgâr eğikliği
  yagisAyar(g, ruzgar) {
    const yagis = g.yagis ?? 0, kar = g.kar ?? 0, kod = g.kod ?? 0;
    // tür KD.hava güncel verisinden (kod) gelir; gökyüzü motorunun ara değerlerinde kod yoktur → dolu/sis/kar türü korunur
    const tur = this.turGuncel ?? havaTuru(g);
    const kademe = (mm) => mm >= 8 ? 1 : mm >= 2 ? 0.66 : mm >= 0.5 ? 0.33 : (mm > 0 ? 0.15 : 0);
    this.tur = tur;
    this.siddet = tur === 'yagmur' ? Math.max(0.15, kademe(yagis)) : tur === 'kar' ? Math.max(0.15, kademe(kar * 4)) : tur === 'dolu' ? 0.7 : tur === 'sis' ? 1 : 0;
    this.yagmur.visible = tur === 'yagmur' || tur === 'dolu'; this.kar.visible = tur === 'kar' || tur === 'dolu';
    this.kar.material.size = tur === 'dolu' ? 0.42 : 0.3;
    this.yagmurGeo.setDrawRange(0, Math.round(this.yagmurN * 2 * this.siddet)); this.karGeo.setDrawRange(0, Math.round(this.karN * this.siddet));
    this.yagmur.material.opacity = 0.45 + 0.4 * this.siddet;
    const r = ((ruzgar?.yon || 0) + 180) * Math.PI / 180, hiz = (ruzgar?.kmh || 0) / 3.6;
    this.ruzgarX = Math.sin(r) * hiz; this.ruzgarZ = -Math.cos(r) * hiz;
    this.buz = (g.sicaklik ?? 10) <= 0 && (yagis > 0 || kar > 0);
    this._gokyuzu();
  }
  gorusAyar(m) { this.gorusM = Number.isFinite(m) && m > 50 ? m : null; this._gokyuzu(); }

  _gokyuzu() {
    const gok = new THREE.Color(renk('gokyuzu', this.gece));
    if (this.tur === 'sis' || this.siddet > 0) gok.lerp(new THREE.Color(this.gece ? 0x1A2250 : 0x7F8FB5), Math.min(1, 0.4 + this.siddet * 0.4));
    if (!this.gokyuzuVar) { this.sahne.background = gok; this.sahne.fog.color.copy(gok); }
    const taban = 0.00022;   // berrak havada uzak tepeler net (derinlik); pus yalnız gerçek görüş düşüklüğünde
    let sis = this.tur === 'sis' ? 0.0045 : (this.tur === 'kar' ? 0.0016 : (this.tur === 'yagmur' || this.tur === 'dolu') ? 0.0010 : 0);
    if (this.gorusM && this.gorusM < 8000) sis = Math.max(sis, Math.sqrt(3) / this.gorusM); // görüş mesafesinde %95 sönüm
    this.sahne.fog.density = (taban + sis * Math.max(0.4, this.siddet || 1)) * this.fogCarpan;
    // kapalı hava ışığı: yağışta/siste güneş ve gök ışığı kısılır (gölgeler yumuşar, sahne grileşir)
    if (this._isikTaban) { const kis = this.tur === 'acik' ? 1 : 1 - 0.38 * Math.max(0.5, this.siddet || 1); this.gunes.intensity = this._isikTaban.g * (this.tur === 'acik' ? 1 : kis * 0.7); this.hemi.intensity = this._isikTaban.h * kis; }
  }

  // KD.hava güncel bölümü
  guncelle(guncel) {
    this.tur = havaTuru(guncel); this.turGuncel = this.tur;
    const yagis = guncel?.yagis ?? 0, kar = guncel?.kar ?? 0;
    this.siddet = this.tur === 'yagmur' ? Math.min(1, 0.3 + yagis / 6) : this.tur === 'kar' ? Math.min(1, 0.3 + kar / 3) : this.tur === 'dolu' ? 0.7 : this.tur === 'sis' ? 1 : 0;
    this.yagmur.visible = this.tur === 'yagmur' || this.tur === 'dolu';
    this.kar.visible = this.tur === 'kar' || this.tur === 'dolu';
    this.kar.material.size = this.tur === 'dolu' ? 0.42 : 0.3;
    this.yagmurGeo.setDrawRange(0, Math.round(this.yagmurN * 2 * this.siddet)); this.karGeo.setDrawRange(0, Math.round(this.karN * this.siddet));
    this.yagmur.material.opacity = 0.45 + 0.4 * this.siddet;
    // görüş mesafesi (sis/yoğun yağış): güncel havadan
    this.gorusM = Number.isFinite(guncel?.gorus_m) && guncel.gorus_m > 50 ? guncel.gorus_m : null;
    this._gokyuzu();
  }

  // Her kare: merkez = kamera hedefi
  adim(dt, merkez) {
    // parçacıklar kamera hedefinin YÜKSEKLİĞİNDE (2 Ara 2026: yükseklikler deniz seviyesinden 0–40 m arasındaydı →
    // rakımlı yerde, ör. Isparta 1.000 m, yağmur ve kar yerin 1 km altında kalıyor, hiç görünmüyordu)
    this.yagmur.position.y = this.kar.position.y = (merkez.y || 0) - 4;
    const dolu = this.tur === 'dolu';
    if (this.yagmur.visible) {
      const p = this.yagmurGeo.attributes.position.array;
      const k = this.kutu, h = this.yukseklik;
      for (let i = 0; i < this.yagmurN; i++) {
        let y = p[i * 6 + 1] - this.yagmurHiz[i] * dt;
        p[i * 6] += (this.ruzgarX || 0) * dt; p[i * 6 + 2] += (this.ruzgarZ || 0) * dt; p[i * 6 + 3] = p[i * 6] - (this.ruzgarX || 0) * 0.05; p[i * 6 + 5] = p[i * 6 + 2] - (this.ruzgarZ || 0) * 0.05;
        if (y < 0) {
          y = h;
          p[i * 6] = merkez.x + (Math.random() - 0.5) * k; p[i * 6 + 2] = merkez.z + (Math.random() - 0.5) * k;
          p[i * 6 + 3] = p[i * 6]; p[i * 6 + 5] = p[i * 6 + 2];
        }
        p[i * 6 + 1] = y; p[i * 6 + 4] = y + 1.6;
      }
      this.yagmurGeo.attributes.position.needsUpdate = true;
    }
    if (this.kar.visible) {
      const p = this.karGeo.attributes.position.array;
      const k = this.kutu, h = this.yukseklik;
      const t = performance.now() / 1000;
      for (let i = 0; i < this.karN; i++) {
        let y = p[i * 3 + 1] - (dolu ? 19 : 1.6) * dt;   // dolu taneleri hızlı ve dik düşer
        p[i * 3] += (dolu ? 0 : Math.sin(t + this.karSapma[i]) * 0.4 * dt) + (this.ruzgarX || 0) * 0.5 * dt; p[i * 3 + 2] += (this.ruzgarZ || 0) * 0.5 * dt;
        if (y < 0) { y = h; p[i * 3] = merkez.x + (Math.random() - 0.5) * k; p[i * 3 + 2] = merkez.z + (Math.random() - 0.5) * k; }
        p[i * 3 + 1] = y;
      }
      this.karGeo.attributes.position.needsUpdate = true;
    }
  }

  sisKipi(k) { this.fogCarpan = (k === 'kus' || k === 'genel' || k === '2d') ? 0.3 : 1; this._gokyuzu(); }

  // Gölge kamerası aracı izler
  isikTakip(merkez) {
    this.gunes.position.set(merkez.x + this.gunesYon.x * 650, this.gunesYon.y * 650, merkez.z + this.gunesYon.z * 650);
    this.gunes.target.position.set(merkez.x, 0, merkez.z);
    this.gunes.target.updateMatrixWorld();
  }

  // Parçacık alanını kamera hedefine taşı (uzak atlama)
  yenidenMerkezle(merkez) {
    for (const geo of [this.yagmurGeo, this.karGeo]) {
      const p = geo.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) { p[i] = merkez.x + (Math.random() - 0.5) * this.kutu; p[i + 2] = merkez.z + (Math.random() - 0.5) * this.kutu; }
      geo.attributes.position.needsUpdate = true;
    }
  }
}
