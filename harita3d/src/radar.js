// Yağış radarı (RainViewer, ücretsiz, atıf gerekir) — VERİ kaynağı. Radar çözünürlüğü (z7 ≈ 2,4 km/piksel) 3D sahnede zemine
// serilince tek renk leke oluyor (6 Ara 2026 denendi), bu yüzden resim yalnız 2D haritada gösterilir; 3D'de radardan çıkarılan
// GERÇEK yağış hücreleri (araca 60 km'ye kadar) yağış sütunu olarak çizilir ve en yakın yağışın uzaklığı / yönü /
// yaklaşıp uzaklaştığı köprüye bildirilir. 10 dk'da bir yenilenir; kapalıyken istek atılmaz (pil/veri).
import { karoNo, karoSinir } from './koord.js';

const Z = 7, KARE = 256, KENAR = 3;
const LISTE = 'https://api.rainviewer.com/public/weather-maps.json';

export class Radar {
  constructor() {
    this.acik = false;
    this.hucreler = [];           // sahne koordinatında [{x, z, yagis}] — en güçlü ≤6 hücre
    this.onDurum = null;          // ({enYakinKm, yonDeg, egilim: 'yaklasiyor'|'uzaklasiyor'|'sabit'|null, zaman}) → köprü
    this._listeMs = 0; this._merkez = null; this._yukleniyor = false;
    this._son = null; this._eski = null;   // {veri: Uint8ClampedArray, zaman}
    this._kutu = null; this._ornekMs = 0;
  }

  ayarla(acik) {
    this.acik = !!acik;
    if (!this.acik) { this.hucreler = []; this._son = this._eski = null; this._merkez = null; this._listeMs = 0; }
  }

  async _kare(j, f, tx, ty) {
    const n = Math.pow(2, Z), yari = (KENAR - 1) / 2;
    const tuval = document.createElement('canvas'); tuval.width = tuval.height = KARE * KENAR;
    const c = tuval.getContext('2d', { willReadFrequently: true });
    await Promise.all([...Array(KENAR * KENAR)].map((_, i) => new Promise((bitti) => {
      const dx = i % KENAR, dy = Math.floor(i / KENAR);
      const kx = ((tx - yari + dx) % n + n) % n, ky = ty - yari + dy;
      if (ky < 0 || ky >= n) return bitti();
      const r = new Image(); r.crossOrigin = 'anonymous';
      r.onload = () => { c.drawImage(r, dx * KARE, dy * KARE); bitti(); };
      r.onerror = () => bitti();
      r.src = `${j.host}${f.path}/${KARE}/${Z}/${kx}/${ky}/2/1_0.png`;   // 2 = mavi palet; koyu = şiddetli
    })));
    return { veri: c.getImageData(0, 0, KARE * KENAR, KARE * KENAR).data, zaman: f.time };
  }

  async _yukle(lat, lng, yerel) {
    if (this._yukleniyor) return;
    this._yukleniyor = true;
    try {
      const j = await (await fetch(LISTE)).json();
      const liste = j?.radar?.past || [];
      if (!liste.length) return;
      const [tx, ty] = karoNo(lat, lng, Z);
      const yari = (KENAR - 1) / 2;
      const s0 = karoSinir(Z, tx - yari, ty - yari);
      const [x0, z0] = yerel.mercYerel(s0.x0, s0.yUst);
      const [x1, z1] = yerel.mercYerel(s0.x0 + s0.boyut * KENAR, s0.yUst - s0.boyut * KENAR);
      const son = await this._kare(j, liste[liste.length - 1], tx, ty);
      const eski = liste.length > 3 ? await this._kare(j, liste[liste.length - 4], tx, ty) : null;   // 30 dk önce
      if (!this.acik) return;
      this._son = son; this._eski = eski; this._kutu = { x0, z0, x1, z1 };
      this._merkez = [tx, ty]; this._listeMs = performance.now(); this._ornekMs = 0;
    } catch (e) { console.warn('radar', e); this._listeMs = performance.now() - 8 * 60000; }   // hata: 2 dk sonra yeniden dene
    finally { this._yukleniyor = false; }
  }

  // piksel → yağış şiddeti (mm/sa, kaba): saydam = yok; mavi palette koyulaştıkça şiddet artar
  static _siddet(v, i) {
    const a = v[i + 3];
    if (a < 60) return 0;
    const parlak = (v[i] + v[i + 1] + v[i + 2]) / 3;
    return parlak > 215 ? 0.3 : parlak > 180 ? 1 : parlak > 140 ? 2.5 : parlak > 100 ? 5 : 9;
  }

  // Araç çevresinde (yarıçap m) hücreleri tara: [{x, z, yagis, uzak}] (yakından uzağa)
  _tara(kare, ax, az, yaricap) {
    const k = this._kutu, B = KARE * KENAR, out = [];
    const mPx = (k.x1 - k.x0) / B;                        // metre/piksel
    const px = (ax - k.x0) / mPx, pz = (az - k.z0) / ((k.z1 - k.z0) / B);
    const r = Math.ceil(yaricap / mPx);
    for (let dy = -r; dy <= r; dy += 2) for (let dx = -r; dx <= r; dx += 2) {
      if (dx * dx + dy * dy > r * r) continue;
      const u = Math.round(px + dx), v = Math.round(pz + dy);
      if (u < 0 || v < 0 || u >= B || v >= B) continue;
      const s = Radar._siddet(kare.veri, (v * B + u) * 4);
      if (s > 0) out.push({ x: k.x0 + (u + 0.5) * mPx, z: k.z0 + (v + 0.5) * ((k.z1 - k.z0) / B), yagis: s, uzak: Math.hypot(dx, dy) * mPx });
    }
    return out.sort((a, b) => a.uzak - b.uzak);
  }

  adim(aracPoz, yerel, lat, lng) {
    if (!this.acik || !yerel || !Number.isFinite(lat)) return;
    const simdi = performance.now();
    const [tx, ty] = karoNo(lat, lng, Z);
    const tasindi = this._merkez && (this._merkez[0] !== tx || this._merkez[1] !== ty);
    if (!this._yukleniyor && (!this._listeMs || tasindi || simdi - this._listeMs > 10 * 60000)) this._yukle(lat, lng, yerel);
    if (!this._son || (this._ornekMs && simdi - this._ornekMs < 15000)) return;   // 15 sn'de bir örnekle
    this._ornekMs = simdi;
    const yakin = this._tara(this._son, aracPoz.x, aracPoz.z, 60000);
    // 3D sütunlar: birbirinden ≥8 km uzak, en yakın 6 hücre
    const sec = [];
    for (const h of yakin) { if (sec.length >= 6) break; if (sec.every((s) => Math.hypot(s.x - h.x, s.z - h.z) > 8000)) sec.push(h); }
    this.hucreler = sec.map((h) => ({ x: h.x, z: h.z, yagis: h.yagis, kar: 0, kod: h.yagis >= 5 ? 82 : 61 }));
    let durum = { enYakinKm: null, yonDeg: null, egilim: null, zaman: this._son.zaman };
    if (yakin.length) {
      const e = yakin[0];
      durum.enYakinKm = Math.round(e.uzak / 100) / 10;
      durum.yonDeg = (Math.atan2(e.x - aracPoz.x, -(e.z - aracPoz.z)) * 180 / Math.PI + 360) % 360;   // 0 = kuzey
      durum.siddet = e.yagis;
      if (this._eski) {
        const o = this._tara(this._eski, aracPoz.x, aracPoz.z, 90000);
        if (o.length) { const fark = o[0].uzak - e.uzak; durum.egilim = fark > 4000 ? 'yaklasiyor' : fark < -4000 ? 'uzaklasiyor' : 'sabit'; }
        else durum.egilim = 'yaklasiyor';
      }
    }
    this.onDurum?.(durum);
  }
}
