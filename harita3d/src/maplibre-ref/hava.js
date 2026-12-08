// Hava efekti: harita üstünde saydam 2D tuval — yağmur çizgileri, kar taneleri, sis örtüsü (KD.hava guncel).
// Ucuz: en çok 30 fps, yalnız yağış varken çizilir; KD.dur ile durur.
export function havaTuru(k) {
  const kod = k?.kod ?? -1;
  if ((k?.kar ?? 0) > 0 || (kod >= 71 && kod <= 77) || kod === 85 || kod === 86) return 'kar';
  if ((k?.yagis ?? 0) > 0 || (kod >= 51 && kod <= 67) || (kod >= 80 && kod <= 82) || kod >= 95) return 'yagmur';
  if (kod === 45 || kod === 48) return 'sis';
  return 'acik';
}

export class HavaEfekti {
  constructor(kapsayici) {
    this.c = document.createElement('canvas');
    Object.assign(this.c.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '3' });
    kapsayici.appendChild(this.c);
    this.ctx = this.c.getContext('2d');
    this.tur = 'acik'; this.siddet = 0; this.parcalar = []; this.gece = false;
    this.son = 0;
  }
  boyut() {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const w = this.c.clientWidth, h = this.c.clientHeight;
    if (this.c.width !== Math.round(w * dpr)) { this.c.width = Math.round(w * dpr); this.c.height = Math.round(h * dpr); this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    return [w, h];
  }
  tema(gece) { this.gece = gece; }
  guncelle(guncel) {
    this.tur = havaTuru(guncel);
    const yagis = guncel?.yagis ?? 0, kar = guncel?.kar ?? 0;
    this.siddet = this.tur === 'yagmur' ? Math.min(1, 0.3 + yagis / 6) : this.tur === 'kar' ? Math.min(1, 0.3 + kar / 3) : this.tur === 'sis' ? 1 : 0;
    const [w, h] = this.boyut();
    const n = this.tur === 'yagmur' ? Math.round(120 + 200 * this.siddet) : this.tur === 'kar' ? Math.round(80 + 120 * this.siddet) : 0;
    this.parcalar = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, v: 0.6 + Math.random() * 0.8, f: Math.random() * Math.PI * 2 }));
    if (!n) this.ctx.clearRect(0, 0, w, h);
  }
  adim(dt) {
    if (this.tur === 'acik') return;
    const simdi = performance.now();
    if (simdi - this.son < 33) return;
    this.son = simdi;
    const [w, h] = this.boyut();
    const x = this.ctx;
    x.clearRect(0, 0, w, h);
    if (this.tur === 'sis') { x.fillStyle = this.gece ? 'rgba(16,23,66,0.35)' : 'rgba(233,238,244,0.45)'; x.fillRect(0, 0, w, h); return; }
    if (this.tur === 'yagmur') {
      x.strokeStyle = this.gece ? 'rgba(159,196,245,0.5)' : 'rgba(90,130,190,0.45)'; x.lineWidth = 1.2;
      x.beginPath();
      for (const p of this.parcalar) {
        p.y += (500 + 400 * p.v) * dt; p.x += 60 * dt;
        if (p.y > h) { p.y = -20; p.x = Math.random() * w; }
        x.moveTo(p.x, p.y); x.lineTo(p.x - 2, p.y + 10 + 8 * p.v);
      }
      x.stroke();
    } else {
      x.fillStyle = 'rgba(255,255,255,0.85)';
      for (const p of this.parcalar) {
        p.y += (40 + 50 * p.v) * dt; p.f += dt; p.x += Math.sin(p.f) * 20 * dt;
        if (p.y > h) { p.y = -5; p.x = Math.random() * w; }
        x.beginPath(); x.arc(p.x, p.y, 1.2 + p.v * 1.4, 0, Math.PI * 2); x.fill();
      }
    }
  }
}
