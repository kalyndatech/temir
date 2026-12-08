// Yol noktaları (trafik ışığı, yaya geçidi, durak, dur, hız sınırı): Kalynda R2 z12 karo JSON'u.
// KD.ayarla({noktaUrl:'https://veri.kalyndatech.com/tr/nokta/{z}/{x}/{y}.json'}) — z=12 sabit, araç çevresinde 5×5 karo, önbellek.
// Biçim: {"n":[[lat,lng,tur,ek],...], "y":[[lat,lng,maxspeed],...]}  tur ∈ 'isik'|'yaya'|'durak'|'dur'.
// noktaUrl yoksa ya da karo 404 ise hiç çizilmez, hata üretilmez. Canlı sorgu (Overpass vb.) YOK.
const Z = 12;

export class Noktalar {
  constructor(map) {
    this.map = map; this.url = null;
    this.karolar = new Map();   // "x/y" → {n:[], y:[]} | null (404)
    this.bekleyen = new Set();
    this.sonMerkez = null; this.kuruldu = false;
    this.devreDisi = 0;         // ağ hatası (alan adı yok vb.) → 5 dk deneme yok
  }

  kur() {
    const m = this.map;
    if (!m.getSource('kd-nokta')) m.addSource('kd-nokta', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    if (!m.getSource('kd-hiz')) m.addSource('kd-hiz', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    if (!m.getLayer('kd-nokta')) {
      m.addLayer({ id: 'kd-nokta', type: 'symbol', source: 'kd-nokta', minzoom: 15, layout: {
        'icon-image': ['concat', 'kd-', ['get', 'tur']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 15, 0.55, 18, 1], 'icon-anchor': 'bottom', 'icon-allow-overlap': false, 'icon-padding': 1,
      } });
      m.addLayer({ id: 'kd-hiz', type: 'symbol', source: 'kd-hiz', minzoom: 15.5, layout: {
        'text-field': ['to-string', ['get', 'hiz']], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': false, 'text-padding': 6,
      }, paint: { 'text-color': '#E63946', 'text-halo-color': '#FFFFFF', 'text-halo-width': 2 } });
    }
    this.kuruldu = true;
    this._yaz();
  }

  ayarla(url) {
    if (url === this.url) return;
    this.url = url || null;
    this.karolar.clear(); this.bekleyen.clear();
    if (this.sonMerkez) this.guncelle(this.sonMerkez.lat, this.sonMerkez.lng, true);
    else this._yaz();
  }

  guncelle(lat, lng, zorla = false) {
    this.sonMerkez = { lat, lng };
    if (!this.url || Date.now() < this.devreDisi) return;
    const n = 2 ** Z;
    const cx = Math.floor((lng + 180) / 360 * n);
    const r = lat * Math.PI / 180;
    const cy = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
    if (!zorla && this.sonKaro === cx + '/' + cy) return;
    this.sonKaro = cx + '/' + cy;
    const gerekli = new Set();
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) { const a = (cx + dx) + '/' + (cy + dy); gerekli.add(a); if (!this.karolar.has(a) && !this.bekleyen.has(a)) this._yukle(a, cx + dx, cy + dy); }
    // uzak karoları önbellekten at (en çok 60 tut)
    if (this.karolar.size > 60) for (const a of [...this.karolar.keys()]) { if (!gerekli.has(a)) this.karolar.delete(a); if (this.karolar.size <= 40) break; }
    this._yaz();
  }

  async _yukle(a, x, y) {
    this.bekleyen.add(a);
    try {
      const u = this.url.replace('{z}', Z).replace('{x}', x).replace('{y}', y);
      const r = await fetch(u);
      if (!r.ok) { this.karolar.set(a, null); return; }
      const d = await r.json();
      this.karolar.set(a, { n: Array.isArray(d?.n) ? d.n : [], y: Array.isArray(d?.y) ? d.y : [] });
      this._yaz();
    } catch (e) { this.karolar.set(a, null); if (e instanceof TypeError) this.devreDisi = Date.now() + 300000; }
    finally { this.bekleyen.delete(a); }
  }

  _yaz() {
    if (!this.kuruldu) return;
    const noktalar = [], hizlar = [];
    for (const k of this.karolar.values()) {
      if (!k) continue;
      for (const [lat, lng, tur, ek] of k.n) if (['isik', 'yaya', 'durak', 'dur'].includes(tur)) noktalar.push({ type: 'Feature', properties: { tur, ek: ek ?? '' }, geometry: { type: 'Point', coordinates: [lng, lat] } });
      for (const [lat, lng, hiz] of k.y) if (Number.isFinite(+hiz)) hizlar.push({ type: 'Feature', properties: { hiz: +hiz }, geometry: { type: 'Point', coordinates: [lng, lat] } });
    }
    this.map.getSource('kd-nokta')?.setData({ type: 'FeatureCollection', features: noktalar });
    this.map.getSource('kd-hiz')?.setData({ type: 'FeatureCollection', features: hizlar });
  }
}
