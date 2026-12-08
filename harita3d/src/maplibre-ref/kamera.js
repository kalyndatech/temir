// Kamera kipleri (MapLibre): 'arac' (pitch 60, bearing=heading, araç alt üçte birde, hıza göre zoom 17.5→15.5 ve
// pitch 60→50), 'rota' (bearing = rotanın 150 m ilerisine kerteriz), 'kus' (pitch 0, zoom 15, kuzeyYukari ise bearing 0),
// 'kuzey' (pitch 55, bearing 0), 'serbest' (kullanıcı dokunuşu; 8 sn sonra önceki takip kipine easeTo), 'genel' (fitBounds rota),
// '2d' (pitch 0, bearing 0). Geçişler easeTo 600 ms; takipte her kare jumpTo (yumuşatılmış değerler).
// Kavşağa 150 m kala zoom +0,5 ve dönüş yönüne hafif pan. KD.yakinlastir → takip kiplerinde kalıcı zoom ofseti.
import { kerteriz } from './arac.js';

const KIPLER = new Set(['arac', 'rota', 'kus', 'kuzey', 'serbest', 'genel', '2d']);
const TAKIP = new Set(['arac', 'rota', 'kuzey', 'kus']);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const aciFark = (a, b) => ((b - a + 540) % 360) - 180;

export class Kamera {
  constructor(map, arac) {
    this.map = map; this.arac = arac;
    this.kip = 'arac'; this.oncekiKip = 'arac'; this.sonTakip = 'arac';
    this.kuzeyYukari = true; this.fovTaban = 58;
    this.zoomOfset = 0;          // KD.yakinlastir (takip)
    this.gecis = false;          // easeTo sürüyor
    this.sonDokunma = 0;
    this.kavsak = null;          // {yon:-1|1, kalan}
    this.rotaIleri = null;       // (m) → [lat,lng] | null
    this.rotaSinir = null;       // () → [[w,s],[e,n]] | null
    this.onKip = null;
    this.ustBosluk = 0; this.altBosluk = 0;
    // yumuşatılmış durum
    this.bearing = 0; this.zoom = 17; this.pitch = 60; this.ilk = true;
    this._olaylar();
  }

  ayar(a) {
    if (!a) return;
    if (a.kuzeyYukari !== undefined) this.kuzeyYukari = !!a.kuzeyYukari;
    if (Number.isFinite(a.fovTaban)) this.fovTaban = a.fovTaban;
    if (a.kip) this.kipAyarla(a.kip, false);
  }

  bosluk(ust, alt) {
    if (Number.isFinite(ust)) this.ustBosluk = ust;
    if (Number.isFinite(alt)) this.altBosluk = alt;
    this._padding();
  }
  // Araç takip kiplerinde ekranın alt üçte birinde durur: üst dolgu = görünür alanın %30'u
  _padding() {
    const h = this.map.getContainer().clientHeight || 600;
    const takip = this.kip === 'arac' || this.kip === 'rota' || this.kip === 'kuzey';
    const gorunur = Math.max(100, h - this.altBosluk);
    this.map.setPadding({ top: takip ? Math.round(gorunur * 0.3) : 0, bottom: this.altBosluk, left: 0, right: 0 });
  }

  kipAyarla(k, kullaniciMi = false) {
    if (k === 'takip') k = 'arac';
    if (!KIPLER.has(k) || k === this.kip) return;
    this.oncekiKip = this.kip;
    this.kip = k;
    if (TAKIP.has(k)) this.sonTakip = k;
    this._padding();
    this.ilk = true;
    if (k === 'genel') this._genel();
    else if (k === '2d') this._gecisYap({ pitch: 0, bearing: 0 });
    else if (k === 'serbest') this.sonDokunma = performance.now();
    else {
      const h = this._hedef();
      if (h) this._gecisYap(h);
    }
    if (kullaniciMi && this.onKip) this.onKip(k);
  }

  kuzeyYukariDegistir() { this.kuzeyYukari = !this.kuzeyYukari; }

  yakinlastir(delta) {
    const d = Number(delta) || 0;
    if (this.kip === 'serbest' || this.kip === '2d' || this.kip === 'genel') { this.map.easeTo({ zoom: Math.max(13, Math.min(19, this.map.getZoom() + d)), duration: 300 }); return; }
    this.zoomOfset = Math.max(-3, Math.min(3, this.zoomOfset + d));   // kalıcı tercih
    const h = this._hedef();
    if (!h) return;
    this.zoom = h.zoom;
    this.gecis = true;
    this.map.easeTo({ zoom: h.zoom, duration: 300, essential: true });
    this.map.once('moveend', () => { this.gecis = false; });
  }

  // Manevra yaklaşımı: {kalanM, yon} ya da null
  manevra(m) { this.kavsak = m && Number.isFinite(m.kalanM) && m.kalanM <= 150 ? m : null; }

  _hizParam() {
    const h = this.arac.hizKmh;
    const t = smooth(0, 120, h);
    return { zoom: 17.5 - 2 * t, pitch: 60 - 10 * t };
  }

  // Takip hedefi (yumuşatma öncesi)
  _hedef() {
    const g = this.arac.goruntu;
    if (!g) return null;
    const hp = this._hizParam();
    let bearing = g.yon, zoom = Math.max(13, Math.min(19, hp.zoom + this.zoomOfset)), pitch = hp.pitch, center = [g.lng, g.lat];
    if (this.kip === 'rota' && this.rotaIleri) {
      const p = this.rotaIleri(150);
      if (p) { const b = kerteriz(g.lat, g.lng, p[0], p[1]); bearing = g.yon + aciFark(g.yon, b) * 0.6; }
    } else if (this.kip === 'kuzey') { bearing = 0; pitch = Math.min(55, pitch); }
    else if (this.kip === 'kus') { bearing = this.kuzeyYukari ? 0 : g.yon; pitch = 0; zoom = Math.max(13, Math.min(19, 15 + this.zoomOfset)); }
    if (this.kavsak && this.kip !== 'kus') {
      zoom += 0.5;
      // dönüş yönüne hafif pan (merkez 15 m yana)
      const r = (g.yon + 90 * this.kavsak.yon) * Math.PI / 180;
      const mLat = 111320, mLng = 111320 * Math.cos(g.lat * Math.PI / 180);
      center = [g.lng + Math.sin(r) * 15 / mLng, g.lat + Math.cos(r) * 15 / mLat];
    }
    return { center, bearing, zoom, pitch };
  }

  _gecisYap(h) {
    this.gecis = true;
    this.bearing = h.bearing ?? this.map.getBearing(); this.zoom = h.zoom ?? this.map.getZoom(); this.pitch = h.pitch ?? this.map.getPitch();
    this.map.easeTo({ ...h, duration: 600, essential: true });
    this.map.once('moveend', () => { this.gecis = false; this.ilk = false; });
  }

  _genel() {
    const s = this.rotaSinir?.();
    const g = this.arac.goruntu;
    if (!s && !g) return;
    const sinir = s ? [[Math.min(s[0][0], g?.lng ?? s[0][0]), Math.min(s[0][1], g?.lat ?? s[0][1])], [Math.max(s[1][0], g?.lng ?? s[1][0]), Math.max(s[1][1], g?.lat ?? s[1][1])]] : [[g.lng - 0.01, g.lat - 0.01], [g.lng + 0.01, g.lat + 0.01]];
    this.gecis = true;
    this.map.fitBounds(sinir, { padding: { top: 60, bottom: 60 + this.altBosluk, left: 40, right: 40 }, pitch: 0, bearing: 0, duration: 600, maxZoom: 16 });
    this.map.once('moveend', () => { this.gecis = false; });
  }

  // Her kare
  adim(dt) {
    if (this.kip === 'serbest') {
      if (performance.now() - this.sonDokunma > 8000) this.kipAyarla(this.sonTakip, true);
      return;
    }
    if (this.kip === 'genel' || this.kip === '2d' || this.gecis) {
      if (this.kip === '2d') { const g = this.arac.goruntu; if (g && !this.gecis) this.map.jumpTo({ center: [g.lng, g.lat] }); }
      return;
    }
    const h = this._hedef();
    if (!h) return;
    const k = 1 - Math.exp(-dt * 4);
    if (this.ilk) { this.bearing = h.bearing; this.zoom = h.zoom; this.pitch = h.pitch; this.ilk = false; }
    else {
      this.bearing += aciFark(this.bearing, h.bearing) * k;
      this.zoom += (h.zoom - this.zoom) * k;
      this.pitch += (h.pitch - this.pitch) * k;
    }
    this.map.jumpTo({ center: h.center, bearing: this.bearing, zoom: this.zoom, pitch: this.pitch });
  }

  // Kullanıcı etkileşimi → serbest
  _olaylar() {
    const serbest = (e) => {
      if (!e.originalEvent) return; // programatik hareketler değil
      this.sonDokunma = performance.now();
      if (this.kip !== 'serbest' && this.kip !== '2d' && this.kip !== 'genel') this.kipAyarla('serbest', true);
    };
    for (const ev of ['dragstart', 'rotatestart', 'pitchstart', 'zoomstart']) this.map.on(ev, serbest);
    this.map.on('dblclick', (e) => { if (e.originalEvent) this.sonDokunma = performance.now(); });
  }
}
