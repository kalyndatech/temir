// Rota ve işaretler (GeoJSON kaynak + katmanlar): casing + çizgi (#2F80ED) + geçilen kısım gri-mavi + akan kesik çizgi
// (chevron etkisi), hava durumu segment rengi, manevra ok ikonları (tur/aci'ye göre; 30 m kala büyük), hava noktaları,
// menzil dairesi, hedef bayrağı, işletmeler. Tüm ikonlar canvas'tan çizilir (map.addImage).
import { kerteriz, mesafe } from './arac.js';

const RENK = { kuru: '#2F80ED', islak: '#5FB0FF', kar: '#DDEBFF', buz: '#E63946', gecilen: '#7F9CC9', kenar: '#1B4FA0', gecilenKenar: '#5A6F99' };
const DASH = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0], [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]];
const DONUS = ['sol', 'sag', 'hafif_sol', 'hafif_sag', 'keskin_sol', 'keskin_sag', 'u', 'donel', 'donel_sol', 'donel_sag', 'duz'];

export class Rota {
  constructor(map) {
    this.map = map;
    this.koordinatlar = []; this.uz = []; this.manevralar = []; this.gecilenIdx = 0;
    this.havaNoktalari = []; this.aktifManevra = null;
    this.dashAdim = 0; this.sonDash = 0;
    this.kuruldu = false;
  }

  // style.load sonrası (idempotent)
  kur() {
    const m = this.map;
    for (const [ad, cizim] of Object.entries(ikonlar())) if (!m.hasImage(ad)) m.addImage(ad, cizim, { pixelRatio: 2 });
    const bos = { type: 'FeatureCollection', features: [] };
    for (const id of ['kd-rota', 'kd-manevra', 'kd-hava', 'kd-menzil', 'kd-hedef', 'kd-isletme']) if (!m.getSource(id)) m.addSource(id, { type: 'geojson', data: bos });
    const once = m.getLayer('road_one_way_arrow') ? 'road_one_way_arrow' : undefined; // yol üstü, etiket altı
    if (!m.getLayer('kd-menzil-dolgu')) {
      m.addLayer({ id: 'kd-menzil-dolgu', type: 'fill', source: 'kd-menzil', paint: { 'fill-color': '#2F80ED', 'fill-opacity': 0.07 } }, once);
      m.addLayer({ id: 'kd-menzil-cizgi', type: 'line', source: 'kd-menzil', paint: { 'line-color': '#2F80ED', 'line-width': 3, 'line-opacity': 0.7 } }, once);
      m.addLayer({ id: 'kd-rota-kenar', type: 'line', source: 'kd-rota', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['case', ['get', 'gecildi'], RENK.gecilenKenar, RENK.kenar], 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 12, 4, 16, 10, 19, 16] } }, once);
      m.addLayer({ id: 'kd-rota-cizgi', type: 'line', source: 'kd-rota', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['case', ['get', 'gecildi'], RENK.gecilen, ['get', 'renk']], 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 12, 2.5, 16, 7, 19, 11] } }, once);
      m.addLayer({ id: 'kd-rota-akis', type: 'line', source: 'kd-rota', filter: ['!', ['get', 'gecildi']], layout: { 'line-join': 'round' },
        paint: { 'line-color': '#FFFFFF', 'line-opacity': 0.75, 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 12, 1.2, 16, 3, 19, 5], 'line-dasharray': [0, 4, 3] } }, once);
    }
    if (!m.getLayer('kd-hava')) {
      m.addLayer({ id: 'kd-hava', type: 'circle', source: 'kd-hava', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4, 16, 7], 'circle-color': ['get', 'renk'], 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 1.5 } });
      m.addLayer({ id: 'kd-manevra', type: 'symbol', source: 'kd-manevra', layout: {
        'icon-image': ['get', 'ikon'], 'icon-rotate': ['get', 'aci'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 13, ['case', ['get', 'buyuk'], 0.72, 0.4], 16, ['case', ['get', 'buyuk'], 1.45, 0.8], 19, ['case', ['get', 'buyuk'], 2.0, 1.1]] }, minzoom: 12 });
      m.addLayer({ id: 'kd-hedef', type: 'symbol', source: 'kd-hedef', layout: { 'icon-image': 'kd-bayrak', 'icon-anchor': 'bottom-left', 'icon-size': 0.9, 'icon-allow-overlap': true,
        'text-field': ['get', 'ad'], 'text-size': 13, 'text-offset': [0.6, -2.4], 'text-anchor': 'left', 'text-font': ['Noto Sans Bold'], 'text-optional': true },
        paint: { 'text-color': '#19256F', 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.5 } });
      m.addLayer({ id: 'kd-isletme', type: 'symbol', source: 'kd-isletme', layout: { 'icon-image': 'kd-isletme', 'icon-size': 0.9, 'icon-anchor': 'bottom', 'text-field': ['get', 'ad'], 'text-size': 12,
        'text-offset': [0, 0.5], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'], 'text-optional': true, 'icon-allow-overlap': false },
        paint: { 'text-color': '#19256F', 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.4 }, minzoom: 12 });
    }
    this.kuruldu = true;
    this._rotaYaz(); this._manevraYaz(); this._havaYaz();
  }

  tema(gece) {
    const m = this.map;
    if (!m.getLayer('kd-hedef')) return;
    for (const id of ['kd-hedef', 'kd-isletme']) { m.setPaintProperty(id, 'text-color', gece ? '#DDE4F5' : '#19256F'); m.setPaintProperty(id, 'text-halo-color', gece ? '#0B1030' : '#FFFFFF'); }
  }

  // KD.rota
  ayarla(veri) {
    const k = (veri?.koordinatlar || []).filter(c => Number.isFinite(c?.[0]) && Number.isFinite(c?.[1]));
    this.koordinatlar = k;
    this.uz = [0];
    for (let i = 1; i < k.length; i++) this.uz.push(this.uz[i - 1] + mesafe(k[i - 1][0], k[i - 1][1], k[i][0], k[i][1]));
    this.manevralar = (veri?.manevralar || []).map(x => ({ ...x, idx: Math.max(0, Math.min(k.length - 1, x.idx | 0)) }));
    this.gecilenIdx = 0; this.aktifManevra = null;
    this._rotaYaz(); this._manevraYaz();
  }
  sil() { this.koordinatlar = []; this.uz = []; this.manevralar = []; this.aktifManevra = null; this._rotaYaz(); this._manevraYaz(); }

  // Nokta i'nin hava durumu rengi (en yakın hava noktası ≤ 15 km)
  _durum(lat, lng) {
    let enIyi = null, enKisa = 15000;
    for (const h of this.havaNoktalari) { const d = mesafe(lat, lng, h.lat, h.lng); if (d < enKisa) { enKisa = d; enIyi = h; } }
    return enIyi ? yolDurumu(enIyi) : 'kuru';
  }

  _rotaYaz() {
    if (!this.kuruldu) return;
    const k = this.koordinatlar, features = [];
    if (k.length >= 2) {
      // durum+geçildi aynı olan ardışık parçaları birleştir
      let bas = 0;
      const ozellik = (i) => (i < this.gecilenIdx ? 'G' : 'I') + this._durum(k[i][0], k[i][1]);
      for (let i = 1; i <= k.length; i++) {
        if (i === k.length || ozellik(i) !== ozellik(bas)) {
          const son = Math.min(i, k.length - 1);
          const coords = k.slice(bas, son + 1).map(c => [c[1], c[0]]);
          if (coords.length >= 2) features.push({ type: 'Feature', properties: { gecildi: bas < this.gecilenIdx, renk: RENK[this._durum(k[bas][0], k[bas][1])] }, geometry: { type: 'LineString', coordinates: coords } });
          bas = son;
        }
      }
    }
    this.map.getSource('kd-rota')?.setData({ type: 'FeatureCollection', features });
  }

  _manevraYaz() {
    if (!this.kuruldu) return;
    const k = this.koordinatlar, features = [];
    for (const m of this.manevralar) {
      if (k.length < 2) break;
      const tur = m.tur || (m.aci > 25 ? 'sag' : m.aci < -25 ? 'sol' : 'duz');
      const i = m.idx, o = k[Math.max(0, i - 1)], p = k[i];
      const aci = (i > 0) ? kerteriz(o[0], o[1], p[0], p[1]) : 0;
      const buyuk = this.aktifManevra && this.aktifManevra.idx === m.idx && (this.aktifManevra.kalanM ?? 999) <= 30;
      features.push({ type: 'Feature', properties: { ikon: 'kd-ok-' + (DONUS.includes(tur) ? tur : 'duz'), aci, buyuk: !!buyuk }, geometry: { type: 'Point', coordinates: [p[1], p[0]] } });
    }
    this.map.getSource('kd-manevra')?.setData({ type: 'FeatureCollection', features });
  }

  // KD.manevra {idx, kalanM}
  manevra(m) {
    this.aktifManevra = m || null;
    this._manevraYaz();
    if (!m) return null;
    const man = this.manevralar.find(q => q.idx === m.idx) || this.manevralar[m.idx];
    if (!man) return null;
    const t = man.tur || '';
    const yon = t.includes('sol') || t === 'u' ? -1 : t.includes('sag') ? 1 : (Number.isFinite(man.aci) && Math.abs(man.aci) > 25 ? Math.sign(man.aci) : 0);
    return { kalanM: m.kalanM, yon };
  }

  // Araç konumu → geçilen kısım
  ilerle(lat, lng) {
    const k = this.koordinatlar;
    if (k.length < 2) return;
    let enIyi = this.gecilenIdx, enKisa = Infinity;
    const ara = (b, s) => { for (let i = b; i < s; i++) { const d = mesafe(lat, lng, k[i][0], k[i][1]); if (d < enKisa) { enKisa = d; enIyi = i; } } };
    ara(Math.max(0, this.gecilenIdx - 2), Math.min(k.length, this.gecilenIdx + 60));
    if (enKisa > 60) ara(0, k.length);
    if (enKisa < 120 && enIyi !== this.gecilenIdx) { this.gecilenIdx = enIyi; this._rotaYaz(); }
  }

  // Rota kamera kipi: ilerideki nokta [lat,lng]
  ileriNokta(ileri) {
    const k = this.koordinatlar; if (k.length < 2) return null;
    const s = this.uz[Math.min(this.gecilenIdx, k.length - 1)] + ileri;
    for (let i = 1; i < k.length; i++) if (this.uz[i] >= s) {
      const t = (s - this.uz[i - 1]) / Math.max(1e-6, this.uz[i] - this.uz[i - 1]);
      return [k[i - 1][0] + (k[i][0] - k[i - 1][0]) * t, k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t];
    }
    return k[k.length - 1];
  }
  sinir() {
    const k = this.koordinatlar; if (!k.length) return null;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const c of k) { if (c[1] < w) w = c[1]; if (c[1] > e) e = c[1]; if (c[0] < s) s = c[0]; if (c[0] > n) n = c[0]; }
    return [[w, s], [e, n]];
  }

  // Akan kesik çizgi (chevron etkisi): MapLibre "animate a line" dizisi; adım hıza orantılı, en az 2 m/sn
  adim(dt, hizMs) {
    if (!this.kuruldu || !this.koordinatlar.length || !this.map.getLayer('kd-rota-akis')) return;
    this.dashAdim += Math.max(2, hizMs || 0) * dt * 1.6;
    const simdi = performance.now();
    if (simdi - this.sonDash < 66) return; // ~15 fps yeter
    this.sonDash = simdi;
    const i = Math.floor(this.dashAdim) % DASH.length;
    if (i !== this._sonDashIdx) { this._sonDashIdx = i; this.map.setPaintProperty('kd-rota-akis', 'line-dasharray', DASH[i]); }
  }

  // KD.hava noktaları
  hava(noktalar) {
    this.havaNoktalari = (noktalar || []).filter(n => Number.isFinite(n.lat) && Number.isFinite(n.lng));
    this._havaYaz(); this._rotaYaz();
  }
  _havaYaz() {
    if (!this.kuruldu) return;
    const features = this.havaNoktalari.map(n => ({ type: 'Feature', properties: { renk: RENK[yolDurumu(n)], durum: yolDurumu(n) }, geometry: { type: 'Point', coordinates: [n.lng, n.lat] } }));
    this.map.getSource('kd-hava')?.setData({ type: 'FeatureCollection', features });
  }

  // KD.menzil {km, lat, lng} → daire poligonu
  menzil(m) {
    if (!this.kuruldu) return;
    const features = [];
    if (m && Number.isFinite(m.km) && m.km > 0) {
      const halka = [];
      const dLat = m.km / 111.32, dLng = m.km / (111.32 * Math.cos(m.lat * Math.PI / 180));
      for (let i = 0; i <= 72; i++) { const a = i / 72 * Math.PI * 2; halka.push([m.lng + Math.cos(a) * dLng, m.lat + Math.sin(a) * dLat]); }
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [halka] } });
    }
    this.map.getSource('kd-menzil')?.setData({ type: 'FeatureCollection', features });
  }

  hedef(h) {
    if (!this.kuruldu) return;
    const features = h && Number.isFinite(h.lat) ? [{ type: 'Feature', properties: { ad: h.ad || '' }, geometry: { type: 'Point', coordinates: [h.lng, h.lat] } }] : [];
    this.map.getSource('kd-hedef')?.setData({ type: 'FeatureCollection', features });
  }

  isletmeler(d) {
    if (!this.kuruldu) return;
    const features = (d || []).filter(i => Number.isFinite(i.lat) && Number.isFinite(i.lng)).map(i => ({ type: 'Feature', properties: { id: i.id, ad: i.ad || '', tur: i.tur || '' }, geometry: { type: 'Point', coordinates: [i.lng, i.lat] } }));
    this.map.getSource('kd-isletme')?.setData({ type: 'FeatureCollection', features });
  }
}

// Hava noktası → yol durumu
export function yolDurumu(n) {
  if (n?.yol) return n.yol;
  const kod = n?.kod ?? -1, s = n?.sicaklik;
  const kar = (n?.kar ?? 0) > 0 || (kod >= 71 && kod <= 77) || kod === 85 || kod === 86;
  const yagmur = (n?.yagis ?? 0) > 0 || (kod >= 51 && kod <= 67) || (kod >= 80 && kod <= 82) || kod >= 95;
  if (kar) return s != null && s <= 0 ? 'buz' : 'kar';
  if (yagmur) return s != null && s <= 1 ? 'buz' : 'islak';
  if (s != null && s <= -2) return 'buz';
  return 'kuru';
}

// ---------- Canvas ikonlar ----------
function tuval(w, h, ciz) { const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; const x = c.getContext('2d'); x.scale(2, 2); ciz(x, w, h); return x.getImageData(0, 0, w * 2, h * 2); }

function okCiz(tur) {
  return tuval(48, 48, (x, w, h) => {
    x.translate(w / 2, h / 2);
    // daire zemin
    x.fillStyle = '#19256F'; x.beginPath(); x.arc(0, 0, 22, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#FFFFFF'; x.lineWidth = 2; x.stroke();
    x.strokeStyle = '#FFFFFF'; x.lineWidth = 5; x.lineCap = 'round'; x.lineJoin = 'round';
    const bas = (px, py, aci) => { x.save(); x.translate(px, py); x.rotate(aci); x.beginPath(); x.moveTo(-6, 4); x.lineTo(0, -4); x.lineTo(6, 4); x.stroke(); x.restore(); };
    if (tur === 'duz') { x.beginPath(); x.moveTo(0, 12); x.lineTo(0, -8); x.stroke(); bas(0, -9, 0); }
    else if (tur === 'u') { x.beginPath(); x.moveTo(6, 12); x.lineTo(6, -2); x.arc(0, -2, 6, 0, Math.PI, true); x.lineTo(-6, 6); x.stroke(); bas(-6, 7, Math.PI); }
    else if (tur.startsWith('donel')) { x.beginPath(); x.arc(0, 0, 9, 0, Math.PI * 2); x.stroke(); x.beginPath(); x.moveTo(0, 14); x.lineTo(0, 9); x.stroke(); const s = tur.endsWith('sol') ? -1 : 1; bas(s * 9, -4, s * Math.PI / 2 * 0.5); }
    else {
      const sol = tur.includes('sol'), keskin = tur.startsWith('keskin'), hafif = tur.startsWith('hafif');
      const s = sol ? -1 : 1;
      const aci = keskin ? 140 : hafif ? 45 : 90;
      x.beginPath(); x.moveTo(0, 12); x.lineTo(0, 0);
      const r = aci * Math.PI / 180;
      const ex = s * Math.sin(r) * 10, ey = -Math.cos(r) * 10;
      x.lineTo(ex, ey); x.stroke();
      bas(ex + s * Math.sin(r) * 2, ey - Math.cos(r) * 2, s * r);
    }
  });
}

function ikonlar() {
  const out = {};
  for (const t of DONUS) out['kd-ok-' + t] = okCiz(t);
  out['kd-bayrak'] = tuval(28, 40, (x) => {
    x.strokeStyle = '#E6EAF5'; x.lineWidth = 3; x.beginPath(); x.moveTo(3, 40); x.lineTo(3, 2); x.stroke();
    x.fillStyle = '#E63946'; x.beginPath(); x.moveTo(4, 2); x.lineTo(27, 9); x.lineTo(4, 16); x.closePath(); x.fill();
  });
  out['kd-isletme'] = tuval(26, 32, (x) => {
    x.fillStyle = '#2F80ED'; x.beginPath(); x.arc(13, 12, 11, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.moveTo(4, 18); x.lineTo(13, 31); x.lineTo(22, 18); x.closePath(); x.fill();
    x.fillStyle = '#FFFFFF'; x.beginPath(); x.arc(13, 12, 4.5, 0, Math.PI * 2); x.fill();
  });
  out['kd-isik'] = tuval(16, 36, (x) => {
    x.fillStyle = '#4A5278'; x.fillRect(7, 18, 2, 18);
    x.fillStyle = '#2A3150'; x.beginPath(); x.roundRect(3, 1, 10, 22, 3); x.fill();
    for (const [y, r] of [[5, '#E63946'], [11.5, '#F4C542'], [18, '#2EC46E']]) { x.fillStyle = r; x.beginPath(); x.arc(8, y, 2.6, 0, Math.PI * 2); x.fill(); }
  });
  out['kd-yaya'] = tuval(24, 24, (x) => {
    x.fillStyle = '#19256F'; x.beginPath(); x.roundRect(1, 1, 22, 22, 4); x.fill();
    x.fillStyle = '#FFFFFF'; for (let i = 0; i < 4; i++) x.fillRect(4 + i * 5, 5, 3, 14);
  });
  out['kd-durak'] = tuval(22, 26, (x) => {
    x.fillStyle = '#2E5A80'; x.beginPath(); x.roundRect(1, 1, 20, 20, 4); x.fill();
    x.fillStyle = '#FFFFFF'; x.beginPath(); x.roundRect(5, 5, 12, 10, 2); x.fill();
    x.fillStyle = '#2E5A80'; x.fillRect(7, 8, 8, 3); x.fillStyle = '#FFFFFF'; x.fillRect(6, 16, 3, 3); x.fillRect(13, 16, 3, 3);
    x.fillRect(10, 21, 2, 5);
  });
  out['kd-dur'] = tuval(22, 22, (x) => {
    x.fillStyle = '#E63946'; x.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; x.lineTo(11 + Math.cos(a) * 10.5, 11 + Math.sin(a) * 10.5); } x.closePath(); x.fill();
    x.strokeStyle = '#FFFFFF'; x.lineWidth = 1.5; x.stroke();
    x.fillStyle = '#FFFFFF'; x.fillRect(5, 9, 12, 4);
  });
  return out;
}
