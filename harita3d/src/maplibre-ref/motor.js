// Kalynda Drive harita motoru — MapLibre GL JS (OpenFreeMap liberty, ücretsiz, anahtar yok) + three.js araç katmanı.
// window.KD API'si KOPRU.md sözleşmesidir; Flutter'a DriveUyg.postMessage ile ileti gider.
import * as maplibregl from 'maplibre-gl';
import { STIL_URL, paletUygula, araziKur, dilUygula, palet, stilDonustur } from './stil.js';
import { Arac } from './arac.js';
import { Kamera } from './kamera.js';
import { Rota } from './rota.js';
import { Noktalar } from './nokta.js';
import { HavaEfekti } from './hava.js';
import isciKod from '../build/isci.worker.txt';

// MapLibre işçisi (worker) pakete gömülü: file:// (WKWebView) ve http altında aynı çalışır; '#.cjs' → klasik işçi yolu
maplibregl.setWorkerUrl('data:text/javascript;charset=utf-8,' + encodeURIComponent(isciKod) + '#.cjs');

export function gonder(obj) {
  const s = JSON.stringify(obj);
  try { if (window.DriveUyg?.postMessage) { window.DriveUyg.postMessage(s); return; } } catch { /* tarayıcı */ }
  console.log('[KD→Flutter]', s);
  window.dispatchEvent(new CustomEvent('kd-ileti', { detail: obj }));
}

const POI_KATMANLARI = ['poi_r1', 'poi_r7', 'poi_r20', 'poi_transit', 'kd-isletme'];

export class Motor {
  constructor(eskiCanvas) {
    this.gece = false; this.dil = 'tr';
    this.ustBosluk = 0; this.altBosluk = 0;
    this.calisiyor = true; this.sonKare = 0; this.hazir = false;
    this.bekleyen = [];   // stil yüklenmeden gelen komutlar
    // kapsayıcı
    document.body.style.background = palet('zemin', false);
    if (eskiCanvas) eskiCanvas.style.display = 'none';
    this.kap = document.createElement('div');
    this.kap.id = 'kd-harita';
    Object.assign(this.kap.style, { position: 'fixed', left: '0', right: '0', top: '0', bottom: '0', webkitTouchCallout: 'none', userSelect: 'none', webkitUserSelect: 'none' });
    document.body.appendChild(this.kap);
    maplibregl.setMaxParallelImageRequests?.(8);
    this.map = new maplibregl.Map({
      container: this.kap, style: STIL_URL, center: [28.8010, 36.7708], zoom: 15, pitch: 60, bearing: 0,
      maxPitch: 60, antialias: false, attributionControl: false, pixelRatio: Math.min(2, window.devicePixelRatio || 1),
      doubleClickZoom: true, touchZoomRotate: true, touchPitch: true, dragRotate: true, fadeDuration: 150, maxZoom: 19.5,
      transformStyle: stilDonustur,
    });
    gonder({ t: 'karo', yuklenen: 0, bekleyen: 1 });
    // eksik sprite ikonları (swimming_pool, office, gate…): 1×1 saydam görsel ile sustur
    this.map.on('styleimagemissing', (e) => { if (!this.map.hasImage(e.id)) this.map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); });
    this.map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '© OpenStreetMap · OpenFreeMap' }), 'bottom-left');
    this.arac = new Arac(this.map);
    this.kamera = new Kamera(this.map, this.arac);
    this.rota = new Rota(this.map);
    this.noktalar = new Noktalar(this.map);
    this.havaEfekti = new HavaEfekti(this.kap);
    this.kamera.onKip = (k) => gonder({ t: 'kamera', kip: k });
    this.kamera.rotaIleri = (m) => this.rota.ileriNokta(m);
    this.kamera.rotaSinir = () => this.rota.sinir();
    this.map.on('style.load', () => this._stilHazir());
    this.map.on('error', (e) => { const m = e?.error?.message || ''; if (!/404|Failed to fetch|AbortError/.test(m)) console.warn('harita', m); });
    this._etkilesim();
    this._dongu = (t) => this._kare(t);
    requestAnimationFrame(this._dongu);
  }

  _stilHazir() {
    try {
      araziKur(this.map);
      paletUygula(this.map, this.gece);
      dilUygula(this.map, this.dil);
      this.rota.kur(); this.rota.tema(this.gece);
      this.noktalar.kur();
      if (!this.map.getLayer('kd-arac')) this.map.addLayer(this.arac);
    } catch (e) { console.error(e); gonder({ t: 'hata', mesaj: 'stil: ' + (e?.message || e) }); }
    this.hazir = true;
    for (const f of this.bekleyen) { try { f(); } catch (e) { console.error(e); } }
    this.bekleyen = [];
    gonder({ t: 'karo', yuklenen: 1, bekleyen: 0 });
    // atıf başta kapalı (kompakt düğme); dokununca açılır
    this.kap.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    // stil yeniden yüklenir ya da geç gelen katmanlar olursa paleti bir daha uygula
    this.map.once('idle', () => paletUygula(this.map, this.gece));
  }
  _hazirsa(f) { if (this.hazir) f(); else this.bekleyen.push(f); }

  // ---------- KD API ----------
  ayarla(s) {
    if (s.dil) { this.dil = String(s.dil).toLowerCase(); this._hazirsa(() => dilUygula(this.map, this.dil)); }
    if (s.gece !== undefined) this.tema(!!s.gece);
    if (s.ustBosluk !== undefined || s.altBosluk !== undefined) this.bosluk(s.ustBosluk, s.altBosluk);
    if (s.noktaUrl !== undefined) this._hazirsa(() => this.noktalar.ayarla(s.noktaUrl));
    if (s.imlec) this.imlec(s.imlec);
  }

  bosluk(ust, alt) {
    if (Number.isFinite(ust)) { this.ustBosluk = ust; this.kap.style.top = ust + 'px'; }
    if (Number.isFinite(alt)) {
      this.altBosluk = alt;
      const ctl = this.kap.querySelector('.maplibregl-ctrl-bottom-left'); if (ctl) ctl.style.bottom = alt + 'px';
    }
    this.map.resize();
    this.kamera.bosluk(this.ustBosluk, this.altBosluk);
  }

  tema(gece) {
    this.gece = !!gece;
    document.body.style.background = palet('zemin', this.gece);
    this.havaEfekti.tema(this.gece);
    this._hazirsa(() => { paletUygula(this.map, this.gece); this.rota.tema(this.gece); this.map.once('idle', () => paletUygula(this.map, this.gece)); });
  }

  konum(k) {
    if (!k || !Number.isFinite(k.lat) || !Number.isFinite(k.lng)) return;
    this.arac.konum(k);
    this.rota.ilerle(k.lat, k.lng);
    this._hazirsa(() => this.noktalar.guncelle(k.lat, k.lng));
  }
  rotaAyarla(r) { this._hazirsa(() => this.rota.ayarla(r)); }
  rotaSil() { this._hazirsa(() => this.rota.sil()); }
  manevra(m) { this._hazirsa(() => this.kamera.manevra(this.rota.manevra(m))); }
  hava(h) { this.havaEfekti.guncelle(h?.guncel); this._hazirsa(() => this.rota.hava(h?.noktalar)); }
  menzil(m) { this._hazirsa(() => this.rota.menzil(m)); }
  hedef(h) { this._hazirsa(() => this.rota.hedef(h)); }
  isletmeler(d) { this._hazirsa(() => this.rota.isletmeler(d)); }
  kameraKip(k) { this.kamera.kipAyarla(k, false); }
  kameraAyar(a) { this.kamera.ayar(a || {}); }
  yakinlastir(d) { this.kamera.yakinlastir(d); }
  imlec(k) { this.arac.imlec(k); }
  dur() { this.calisiyor = false; }
  devam() { if (!this.calisiyor) { this.calisiyor = true; this.sonKare = 0; requestAnimationFrame(this._dongu); } this.map.triggerRepaint(); }

  // ---------- Etkileşim ----------
  _etkilesim() {
    const m = this.map;
    // POI / işletme dokunuşu
    m.on('click', (e) => {
      const katmanlar = POI_KATMANLARI.filter(id => m.getLayer(id));
      const f = m.queryRenderedFeatures(e.point, { layers: katmanlar })[0];
      if (!f) return;
      const p = f.properties || {};
      const c = f.geometry?.type === 'Point' ? f.geometry.coordinates : [e.lngLat.lng, e.lngLat.lat];
      const ad = p.ad || p['name:' + this.dil] || p.name || p['name:latin'] || '';
      gonder({ t: 'isletme', id: p.id ?? ('osm:' + (f.id ?? '')), ad, tur: p.tur || p.subclass || p.class || '', lat: +c[1].toFixed(6), lng: +c[0].toFixed(6) });
    });
    // uzun basma → dokun: (1) MapLibre olayları 550 ms, (2) iOS contextmenu, (3) ham touch 500 ms / 10 px; tekilleştirilir (900 ms)
    let sonDokun = 0;
    const dokunGonder = (lng, lat) => {
      const simdi = performance.now();
      if (simdi - sonDokun < 900) return;
      sonDokun = simdi;
      gonder({ t: 'dokun', lat: +lat.toFixed(6), lng: +lng.toFixed(6) });
    };
    let basla = null, zaman = null;
    const kaldir = () => { if (zaman) { clearTimeout(zaman); zaman = null; } };
    const bas = (e) => {
      const p = e.point; basla = p;
      kaldir();
      zaman = setTimeout(() => { const ll = m.unproject(p); dokunGonder(ll.lng, ll.lat); zaman = null; }, 550);
    };
    const hareket = (e) => { if (basla && zaman && Math.hypot(e.point.x - basla.x, e.point.y - basla.y) > 14) kaldir(); };
    m.on('touchstart', (e) => { if (e.points?.length === 1) bas(e); else kaldir(); });
    m.on('mousedown', bas);
    m.on('touchmove', hareket); m.on('mousemove', hareket);
    for (const ev of ['touchend', 'touchcancel', 'mouseup', 'movestart']) m.on(ev, kaldir);
    m.on('contextmenu', (e) => { e.preventDefault?.(); dokunGonder(e.lngLat.lng, e.lngLat.lat); });
    // ham dokunma (WKWebView güvencesi)
    let hamBas = null, hamZaman = null;
    const hamKaldir = () => { if (hamZaman) { clearTimeout(hamZaman); hamZaman = null; } };
    const kapKonum = (t) => { const r = this.kap.getBoundingClientRect(); return { x: t.clientX - r.left, y: t.clientY - r.top }; };
    this.kap.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { hamKaldir(); return; }
      hamBas = kapKonum(e.touches[0]); hamKaldir();
      hamZaman = setTimeout(() => { const ll = m.unproject([hamBas.x, hamBas.y]); dokunGonder(ll.lng, ll.lat); hamZaman = null; }, 500);
    }, { passive: true });
    this.kap.addEventListener('touchmove', (e) => { if (hamBas && hamZaman && e.touches.length === 1) { const p = kapKonum(e.touches[0]); if (Math.hypot(p.x - hamBas.x, p.y - hamBas.y) > 10) hamKaldir(); } else hamKaldir(); }, { passive: true });
    this.kap.addEventListener('touchend', hamKaldir, { passive: true });
    this.kap.addEventListener('touchcancel', hamKaldir, { passive: true });
  }

  // ---------- Kare döngüsü ----------
  _kare(t) {
    if (!this.calisiyor) return;
    requestAnimationFrame(this._dongu);
    if (t - this.sonKare < 32) return; // 30 fps tavan
    const dt = this.sonKare ? Math.min(0.25, (t - this.sonKare) / 1000) : 0.033;
    this.sonKare = t;
    this.arac.adim(dt);
    this.kamera.adim(dt);
    this.rota.adim(dt, this.arac.hizMs);
    this.havaEfekti.adim(dt);
  }
}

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
    hava: guvenli((h) => m.hava(h)),
    menzil: guvenli((x) => m.menzil(x)),
    kamera: guvenli((k) => m.kameraKip(typeof k === 'string' ? k : k?.kip)),
    kameraAyar: guvenli((a) => m.kameraAyar(a)),
    yakinlastir: guvenli((d) => m.yakinlastir(d)),
    hedef: guvenli((h) => m.hedef(h)),
    isletmeler: guvenli((d) => m.isletmeler(d)),
    imlec: guvenli((k) => m.imlec(typeof k === 'string' ? k : k?.imlec)),
    dur: guvenli(() => m.dur()),
    devam: guvenli(() => m.devam()),
    _motor: m,
  };
  return m;
}
