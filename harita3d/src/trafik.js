// Kameradan tanınan yol nesneleri (Serkan 2 Ara 2026: "kamerayı açınca yolda gördüğü araç vs. mesafe, konum gerçek konum,
// bize göre hız ve mesafe simülatörde"). Flutter dash cam servisi telefonda EfficientDet ile tanır, tek kamera geometrisiyle
// mesafe/yanal konum/hız çıkarır ve KD.trafik([{id, tur, ileri, yanal, goreceli, hiz, ttc}]) ile gönderir (≈4/sn).
// Burada her nesne bizim aracın o anki konum ve yönüne göre yerleştirilir: ileri = ön tamponumuzdan nesnenin arkasına (m),
// yanal = sağa (+). Üstünde "18 m · 52 km/sa" etiketi; 2,5 sn içinde çarpışma riski varsa kırmızı halka ve etiket.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import ARAC_GLB from '../model/arac.glb';
import KAMYON_GLB from '../model/truck.glb';
import VAN_GLB from '../model/van.glb';

const BOY = { araba: 4.5, kamyon: 7.5, otobus: 11, motosiklet: 2.1, bisiklet: 1.8, yaya: 0.6 };
const BIZIM_ON = 2.25;   // aracımızın merkezinden ön tampona (m)
const HIZ_BIRIM = { tr: 'km/sa', ru: 'км/ч', nl: 'km/u' };

export class Trafik {
  constructor(sahne) {
    this.grup = new THREE.Group();
    sahne.add(this.grup);
    this.nesneler = new Map();   // id → { o, etiket, halka, hedef: {...}, gorunur }
    this.sablon = {};            // tur → model (klon kaynağı)
    this.dil = 'tr';
    this._yukle('araba', ARAC_GLB, 4.5);
    this._yukle('kamyon', KAMYON_GLB, 7.5);
    this._yukle('otobus', VAN_GLB, 11);
  }

  _yukle(tur, veri, boy) {
    try {
      const buf = veri.buffer.slice(veri.byteOffset, veri.byteOffset + veri.byteLength);
      new GLTFLoader().parse(buf, '', (g) => {
        const m = g.scene;
        const k = new THREE.Box3().setFromObject(m), s = k.getSize(new THREE.Vector3());
        m.scale.setScalar(boy / (Math.max(s.x, s.z) || 1));
        const k2 = new THREE.Box3().setFromObject(m), c = k2.getCenter(new THREE.Vector3());
        m.position.set(-c.x, -k2.min.y, -c.z);
        m.rotation.y = s.x > s.z ? Math.PI / 2 : 0;
        // gövde: soluk gri-lacivert (bizim beyaz aracımızdan ayrışır), camlar koyu
        m.traverse((o) => {
          if (!o.isMesh) return;
          const ad = (o.material?.name || '').toLowerCase();
          o.material = ad.includes('window') ? new THREE.MeshStandardMaterial({ color: 0x1A2340, roughness: 0.2, metalness: 0.5 })
            : ad.includes('paint') ? new THREE.MeshStandardMaterial({ color: 0x8C97C8, roughness: 0.45, metalness: 0.2 })
            : new THREE.MeshStandardMaterial({ color: 0x3A4068, roughness: 0.8 });
        });
        const kap = new THREE.Group(); kap.add(m);
        this.sablon[tur] = kap;
      });
    } catch { /* model yoksa kutu kullanılır */ }
  }

  _model(tur) {
    const s = this.sablon[tur === 'kamyon' || tur === 'otobus' ? tur : 'araba'];
    if (s && !['yaya', 'bisiklet', 'motosiklet'].includes(tur)) return s.clone(true);
    // iki tekerli ve yaya: basit gövde (dik kapsül + iki tekerli için ince kutu)
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x8C97C8, roughness: 0.6 });
    if (tur === 'yaya') { const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.1, 4, 8), mat); c.position.y = 0.85; g.add(c); }
    else {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.7, BOY[tur]), mat); b.position.y = 0.6; g.add(b);
      const s2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 8), mat); s2.position.y = 1.35; g.add(s2);
    }
    return g;
  }

  _etiket() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, depthTest: false, transparent: true }));
    sp.scale.set(5.2, 1.3, 1); sp.renderOrder = 20; sp.userData.cv = cv; sp.userData.metin = '';
    return sp;
  }

  _etiketYaz(sp, metin, tehlike) {
    const anahtar = metin + (tehlike ? '!' : '');
    if (sp.userData.metin === anahtar) return;
    sp.userData.metin = anahtar;
    const cv = sp.userData.cv, c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height);
    c.font = '700 30px system-ui, sans-serif';
    const w = Math.min(cv.width - 4, c.measureText(metin).width + 28);
    c.fillStyle = tehlike ? '#D9342B' : '#19256F';
    c.beginPath(); c.roundRect((cv.width - w) / 2, 8, w, 48, 12); c.fill();
    c.fillStyle = '#FFFFFF'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(metin, cv.width / 2, 33);
    sp.material.map.needsUpdate = true;
  }

  /// Flutter'dan gelen son liste
  ayarla(liste) {
    const gelen = new Set();
    for (const n of Array.isArray(liste) ? liste : []) {
      if (!Number.isFinite(n?.ileri) || !Number.isFinite(n?.yanal)) continue;
      gelen.add(n.id);
      let e = this.nesneler.get(n.id);
      if (!e) {
        const o = this._model(n.tur);
        const etiket = this._etiket();
        const halka = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.1, 32), new THREE.MeshBasicMaterial({ color: 0xD9342B, transparent: true, opacity: 0.85, depthWrite: false }));
        halka.rotation.x = -Math.PI / 2; halka.visible = false;
        const kap = new THREE.Group(); kap.add(o, etiket, halka);
        etiket.position.y = n.tur === 'kamyon' || n.tur === 'otobus' ? 5 : 3.2;
        this.grup.add(kap);
        e = { kap, etiket, halka, tur: n.tur, ilk: true, ileri: n.ileri, yanal: n.yanal };
        this.nesneler.set(n.id, e);
      }
      e.hedef = n; e.sonGelis = performance.now();
    }
    // listede olmayanlar 0,8 sn sonra kalkar (bir iki kare kaçırma titreme yapmasın)
    for (const [id, e] of this.nesneler) if (!gelen.has(id) && performance.now() - (e.sonGelis || 0) > 800) this._sil(id, e);
  }

  _sil(id, e) {
    this.grup.remove(e.kap);
    e.kap.traverse((o) => { if (o.isMesh || o.isSprite) { o.geometry?.dispose?.(); if (o.material?.map) o.material.map.dispose(); } });
    this.nesneler.delete(id);
  }

  temizle() { for (const [id, e] of this.nesneler) this._sil(id, e); }

  /// Her kare: bizim aracın konum/yönüne göre yerleştir (yumuşak)
  adim(dt, arac, yukseklik) {
    if (!this.nesneler.size) return;
    const p = arac.goruntuPoz, yon = arac.goruntuYon;
    const fx = Math.sin(yon), fz = -Math.cos(yon), sx = Math.cos(yon), sz = Math.sin(yon);
    const a = 1 - Math.exp(-dt * 5);
    const birim = HIZ_BIRIM[this.dil] || 'km/h';
    for (const e of this.nesneler.values()) {
      const n = e.hedef; if (!n) continue;
      e.ileri += (n.ileri - e.ileri) * a; e.yanal += (n.yanal - e.yanal) * a;
      const merkez = BIZIM_ON + e.ileri + (BOY[e.tur] || 4.5) / 2;
      const x = p.x + fx * merkez + sx * e.yanal, z = p.z + fz * merkez + sz * e.yanal;
      const y = yukseklik(x, z) + (arac.yolFark || 0);
      if (e.ilk) { e.kap.position.set(x, y, z); e.ilk = false; } else e.kap.position.lerp(new THREE.Vector3(x, y, z), a);
      // karşı yönden gelen (yol boyunca hızı belirgin negatif) ters bakar
      e.kap.rotation.y = -yon + (n.hiz < -2 ? Math.PI : 0);
      const tehlike = n.ttc != null && n.ttc < 2.5;
      e.halka.visible = tehlike;
      const kmh = Math.round(Math.abs(n.hiz) * 3.6);
      this._etiketYaz(e.etiket, n.tur === 'yaya' ? `${Math.round(n.ileri)} m` : `${Math.round(n.ileri)} m · ${kmh} ${birim}`, tehlike);
    }
  }
}
