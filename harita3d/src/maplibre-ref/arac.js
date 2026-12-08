// Araç imleci: MapLibre custom layer (renderingMode 3d) içinde three.js.
// KD.imlec('arac'|'ok'): 'arac' → arac.glb varsa GLTF (gövde #19256F, ~4,5 m), yoksa stilize kutu araç;
// 'ok' → zeminden 0,6 m yukarıda hafif süzülen (2 sn) parlak lacivert ok. Yön GPS, eğim araziden (8 m ileri/geri).
// Konum: GPS arası 1 sn yumuşatma + ileri öngörü.
import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';

const LACIVERT = 0x19256F;

export class Arac {
  constructor(map) {
    this.map = map;
    this.id = 'kd-arac';
    this.type = 'custom';
    this.renderingMode = '3d';
    this.kip = 'arac';
    this.lng = null; this.lat = null;          // hedef (son GPS)
    this.gLng = null; this.gLat = null;        // görüntülenen (yumuşatılmış)
    this.yon = 0; this.gYon = 0;               // derece
    this.hizMs = 0; this.sonZaman = 0;
    this.yukseklik = 0; this.egim = 0;
    this.sonKare = 0;
    this.glbVar = null;
  }

  onAdd(map, gl) {
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: false });
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(1);
    this.sahne = new THREE.Scene();
    this.kamera = new THREE.Camera();
    this.sahne.add(new THREE.HemisphereLight(0xFFFFFF, 0x6B738F, 2.2));
    const gunes = new THREE.DirectionalLight(0xFFF6E6, 2.0); gunes.position.set(0.5, 1, 0.6);
    this.sahne.add(gunes);
    this.kok = new THREE.Group();            // konum/yön/eğim
    this.sahne.add(this.kok);
    this.kutu = kutuArac();
    this.ok = okImlec();
    this.golge = golgeDisk();
    this.kok.add(this.golge, this.kutu, this.ok);
    this.imlec(this.kip);
    this._glbYukle();
  }

  onRemove() { this.renderer?.dispose(); }

  // GLB varsa yükle (app/assets/harita3d/arac.glb — bundle ile aynı klasör)
  _glbYukle() {
    const y = new GLTFLoader();
    y.load('arac.glb', (g) => {
      const model = g.scene;
      const kutu = new THREE.Box3().setFromObject(model);
      const boy = kutu.getSize(new THREE.Vector3());
      const uzun = Math.max(boy.x, boy.z) || 1;
      const olcek = 4.5 / uzun;
      model.scale.setScalar(olcek);
      // tabanı zemine, merkezi orijine
      const k2 = new THREE.Box3().setFromObject(model);
      const merkez = k2.getCenter(new THREE.Vector3());
      model.position.set(-merkez.x, -k2.min.y, -merkez.z);
      // uzun eksen x ise -z'ye çevir
      if (boy.x > boy.z) model.rotation.y = Math.PI / 2;
      model.traverse((o) => {
        if (!o.isMesh) return;
        const malz = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of malz) {
          const ad = ((m.name || '') + ' ' + (o.name || '')).toLowerCase();
          if (/glass|cam|window|wheel|tire|tyre|light|lamp|chrome|mirror|plate/.test(ad)) continue;
          if (m.color) m.color.set(LACIVERT);
        }
      });
      this.glb = model;
      this.glbVar = true;
      this.imlec(this.kip);
      this.map.triggerRepaint();
    }, undefined, () => { this.glbVar = false; });
  }

  imlec(kip) {
    this.kip = kip === 'ok' ? 'ok' : 'arac';
    if (!this.kok) return;
    if (this.glb && !this.glb.parent) this.kok.add(this.glb);
    const aracGoster = this.kip === 'arac';
    this.ok.visible = !aracGoster;
    if (this.glb) { this.glb.visible = aracGoster; this.kutu.visible = false; }
    else this.kutu.visible = aracGoster;
    this.map.triggerRepaint();
  }

  // GPS: {lat,lng,hiz_kmh,yon_deg,zaman_ms}
  konum(k) {
    const simdi = k.zaman_ms || Date.now();
    if (this.lat != null && simdi > this.sonZaman) {
      const dt = (simdi - this.sonZaman) / 1000;
      const d = mesafe(this.lat, this.lng, k.lat, k.lng);
      if (dt > 0.2 && dt < 10) this.hizTahmin = d / dt;
      if (!Number.isFinite(k.yon_deg) && d > 1.5) k.yon_deg = kerteriz(this.lat, this.lng, k.lat, k.lng);
    }
    this.hizMs = Number.isFinite(k.hiz_kmh) && k.hiz_kmh >= 0 ? k.hiz_kmh / 3.6 : (this.hizTahmin || 0);
    if (Number.isFinite(k.yon_deg) && (this.hizMs > 0.8 || this.lat == null)) this.yon = k.yon_deg;
    const ilk = this.lat == null;
    this.lat = k.lat; this.lng = k.lng; this.sonZaman = simdi;
    if (ilk) { this.gLat = k.lat; this.gLng = k.lng; this.gYon = this.yon; }
    this.map.triggerRepaint();
  }

  get hizKmh() { return this.hizMs * 3.6; }
  get goruntu() { return this.gLat == null ? null : { lat: this.gLat, lng: this.gLng, yon: this.gYon }; }

  // Her kare (motor döngüsünden): yumuşatma, öngörü, eğim
  adim(dt) {
    if (this.lat == null) return;
    const gecen = Math.min(2, (Date.now() - this.sonZaman) / 1000);
    const ongoru = this.hizMs * gecen;
    const r = this.yon * Math.PI / 180;
    const mLat = 111320, mLng = 111320 * Math.cos(this.lat * Math.PI / 180);
    const hLat = this.lat + Math.cos(r) * ongoru / mLat, hLng = this.lng + Math.sin(r) * ongoru / mLng;
    const k = 1 - Math.exp(-dt * 3.5);
    this.gLat += (hLat - this.gLat) * k; this.gLng += (hLng - this.gLng) * k;
    if (mesafe(this.gLat, this.gLng, hLat, hLng) > 150) { this.gLat = hLat; this.gLng = hLng; }
    let fark = this.yon - this.gYon; fark = ((fark + 540) % 360) - 180;
    this.gYon += fark * (1 - Math.exp(-dt * 5));
    // yükseklik ve eğim (arazi)
    const y = this.map.queryTerrainElevation?.([this.gLng, this.gLat]);
    this.yukseklik = Number.isFinite(y) ? y : 0;
    const ry = this.gYon * Math.PI / 180;
    const ileri = this.map.queryTerrainElevation?.([this.gLng + Math.sin(ry) * 8 / mLng, this.gLat + Math.cos(ry) * 8 / mLat]);
    const geri = this.map.queryTerrainElevation?.([this.gLng - Math.sin(ry) * 8 / mLng, this.gLat - Math.cos(ry) * 8 / mLat]);
    if (Number.isFinite(ileri) && Number.isFinite(geri)) {
      const hedefEgim = Math.atan2(ileri - geri, 16);
      this.egim += (hedefEgim - this.egim) * (1 - Math.exp(-dt * 3));
    }
  }

  render(gl, args) {
    if (this.gLat == null) return;
    // Mercator (0..1) → ekran: MapLibre'nin ana matrisi
    const mvp = args.defaultProjectionData?.mainMatrix || args.modelViewProjectionMatrix;
    if (!mvp) return;
    const t = performance.now() / 1000;
    const okYuk = this.kip === 'ok' ? 0.6 + Math.sin(t * Math.PI) * 0.15 : 0; // 2 sn periyot
    const mc = maplibregl.MercatorCoordinate.fromLngLat([this.gLng, this.gLat], this.yukseklik + okYuk);
    const s = mc.meterInMercatorCoordinateUnits();
    const l = new THREE.Matrix4().makeTranslation(mc.x, mc.y, mc.z)
      .scale(new THREE.Vector3(s, -s, s))
      .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    this.kamera.projectionMatrix = new THREE.Matrix4().fromArray(mvp).multiply(l);
    // Görsel ölçek: ekranda en az ~34 px boy; zoom 17 → 1×, her -1 zoom ×1,6, en çok 6×
    const zoom = this.map.getZoom();
    const mPx = 156543.03 * Math.cos(this.gLat * Math.PI / 180) / Math.pow(2, zoom); // m/px
    const taban = Math.pow(1.6, Math.max(0, 17 - zoom));
    const enAz34 = (34 * mPx) / 4.5;
    const olcek = Math.min(6, Math.max(1, taban, enAz34));
    this.kok.scale.setScalar(olcek);
    this.kok.rotation.set(0, 0, 0);
    this.kok.rotation.y = -this.gYon * Math.PI / 180;
    this.kok.rotateX(-this.egim);           // yokuş yukarı → burun kalkar
    if (this.kip === 'ok') this.ok.rotation.z = Math.sin(t * 1.3) * 0.04;
    // Arazi açıkken MapLibre ara tampona (FBO) çizer; three'nin durum sıfırlaması bağlı tamponu bozmasın
    const fbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    this.renderer.resetState();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    this.renderer.render(this.sahne, this.kamera);
    if (this.kip === 'ok') this.map.triggerRepaint();
  }
}

// Zemin gölgesi/kenarı: araç altında yarı saydam koyu disk + açık halka (zeminden ayrılsın)
function golgeDisk() {
  const g = new THREE.Group();
  const d = new THREE.Mesh(new THREE.CircleGeometry(3.2, 24), new THREE.MeshBasicMaterial({ color: 0x0B1030, transparent: true, opacity: 0.28, depthWrite: false }));
  d.rotation.x = -Math.PI / 2; d.position.y = 0.05;
  const h = new THREE.Mesh(new THREE.RingGeometry(3.0, 3.4, 32), new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, opacity: 0.85, depthWrite: false }));
  h.rotation.x = -Math.PI / 2; h.position.y = 0.06;
  g.add(d, h);
  return g;
}

// Stilize kutu araç (model ileri = -z)
function kutuArac() {
  const g = new THREE.Group();
  const lacivert = new THREE.MeshLambertMaterial({ color: LACIVERT });
  const cam = new THREE.MeshLambertMaterial({ color: 0x8FB7E8, transparent: true, opacity: 0.8 });
  const tekerlek = new THREE.MeshLambertMaterial({ color: 0x232A48 });
  const govde = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.7, 4.4), lacivert); govde.position.y = 0.65;
  const kabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 2.3), cam); kabin.position.set(0, 1.3, -0.2);
  const tavan = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 2.0), lacivert); tavan.position.set(0, 1.62, -0.2);
  g.add(govde, kabin, tavan);
  const tg = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 10); tg.rotateZ(Math.PI / 2);
  for (const [x, z] of [[-0.85, 1.4], [0.85, 1.4], [-0.85, -1.4], [0.85, -1.4]]) { const tk = new THREE.Mesh(tg, tekerlek); tk.position.set(x, 0.34, z); g.add(tk); }
  const far = new THREE.MeshBasicMaterial({ color: 0xFFF6D6 }), stop = new THREE.MeshBasicMaterial({ color: 0xD93A48 });
  for (const x of [-0.6, 0.6]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.18, 0.08), far); f.position.set(x, 0.75, -2.2); g.add(f);
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.08), stop); st.position.set(x, 0.75, 2.2); g.add(st);
  }
  return g;
}

// Süzülen ok imleci (Google Maps tarzı), ileri = -z
function okImlec() {
  const s = new THREE.Shape();
  s.moveTo(0, 3.2); s.lineTo(2.2, -2.2); s.lineTo(0, -1.1); s.lineTo(-2.2, -2.2); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 2 });
  geo.rotateX(-Math.PI / 2); // +y (ileri) → -z
  const m = new THREE.MeshLambertMaterial({ color: LACIVERT, emissive: 0x2F80ED, emissiveIntensity: 0.55 });
  const mesh = new THREE.Mesh(geo, m);
  const kenar = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xFFFFFF, side: THREE.BackSide }));
  kenar.scale.setScalar(1.08); kenar.position.y = -0.05;
  const g = new THREE.Group(); g.add(kenar, mesh);
  return g;
}

function mesafe(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180, R = 6371000;
  const a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lng2 - lng1) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
export function kerteriz(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180;
  const y = Math.sin((lng2 - lng1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lng2 - lng1) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
}
export { mesafe };
