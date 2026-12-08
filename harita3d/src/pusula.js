// Ekran üstü kamera katmanı: sağ üstte 3D görünümlü pusula (halka kamera yönüne döner, 'N' kuzeyi, lacivert ok araç
// yönünü gösterir; dokununca 'kuzey' kipi ↔ önceki kip), altında kip döngü düğmesi, 'kus' kipinde kuzey/yön yukarı
// düğmesi, 'serbest' kipte araç ekran dışındaysa merkeze düğmesi. Metin yok (yalnız N harfi ve simgeler).
export class Pusula {
  constructor(kamera, onKullanici) {
    this.k = kamera;
    this.onKullanici = onKullanici;
    const kok = document.createElement('div');
    kok.id = 'kd-pusula';
    kok.innerHTML = `
<style>
#kd-pusula{position:fixed;right:12px;top:calc(12px + env(safe-area-inset-top));display:flex;flex-direction:column;align-items:center;gap:8px;z-index:5;user-select:none;-webkit-user-select:none;font-family:-apple-system,Roboto,sans-serif}
#kd-pusula .p{width:58px;height:58px;perspective:160px;cursor:pointer}
#kd-pusula .halka{width:100%;height:100%;border-radius:50%;background:rgba(25,37,111,.72);border:2px solid rgba(255,255,255,.55);position:relative;transform-style:preserve-3d;transform:rotateX(38deg);box-shadow:0 4px 10px rgba(11,16,48,.45)}
#kd-pusula .halka .n{position:absolute;left:50%;top:3px;transform:translateX(-50%);color:#fff;font:700 12px/1 -apple-system,Roboto,sans-serif}
#kd-pusula .halka .cizgi{position:absolute;left:50%;top:50%;width:2px;height:6px;background:rgba(255,255,255,.6);margin-left:-1px;transform-origin:50% -21px;margin-top:21px}
#kd-pusula .arac{position:absolute;left:50%;top:50%;width:0;height:0;margin:-14px 0 0 -8px;border-left:8px solid transparent;border-right:8px solid transparent;border-bottom:26px solid #2F80ED;transform-origin:50% 14px;filter:drop-shadow(0 0 2px rgba(0,0,0,.35))}
#kd-pusula .kam{position:absolute;left:50%;top:-6px;width:0;height:0;margin-left:-4px;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:8px solid #fff}
#kd-pusula button{width:40px;height:40px;border-radius:50%;border:0;background:rgba(25,37,111,.78);color:#fff;font-size:18px;line-height:1;cursor:pointer;box-shadow:0 3px 8px rgba(11,16,48,.4);display:none;align-items:center;justify-content:center}
#kd-pusula button.g{display:flex}
#kd-pusula button svg{width:22px;height:22px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
</style>
<div class="p"><div class="halka"><span class="n">N</span>
  <i class="cizgi" style="transform:rotate(90deg)"></i><i class="cizgi" style="transform:rotate(180deg)"></i><i class="cizgi" style="transform:rotate(270deg)"></i>
  <div class="arac"></div></div><div class="kam"></div></div>
<button class="kip g" title=""><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg></button>
<button class="kuzey"><svg viewBox="0 0 24 24"><path d="M12 20V5M7 10l5-5 5 5"/></svg></button>
<button class="merkez"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="12" cy="12" r="3"/></svg></button>`;
    document.body.appendChild(kok);
    this.kok = kok;
    // atıf: sol altta küçük ⓘ düğmesi; dokununca "© OpenStreetMap · OpenFreeMap" 4 sn görünür (lisans gereği kaldırılmaz)
    this.atif = document.createElement('button');
    this.atif.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';
    Object.assign(this.atif.style, { position: 'fixed', left: '8px', bottom: '8px', width: '28px', height: '28px', border: '0', borderRadius: '50%', background: 'rgba(25,37,111,.75)', color: '#fff', padding: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: '5', cursor: 'pointer' });
    this.atifMetin = document.createElement('div');
    this._atifTaban = '© OpenStreetMap · OpenFreeMap · Bina yüksekliği: GHSL © EU JRC (CC BY 4.0) · Ek binalar: Microsoft Global ML Building Footprints (ODbL)';
    this.atifMetin.textContent = this._atifTaban;
    Object.assign(this.atifMetin.style, { position: 'fixed', left: '42px', bottom: '12px', font: '11px -apple-system, Roboto, sans-serif', color: 'rgba(25,37,111,.95)', background: 'rgba(255,255,255,.85)', padding: '3px 8px', borderRadius: '6px', zIndex: '5', display: 'none', pointerEvents: 'none' });
    this.atif.addEventListener('click', () => { this.atifMetin.style.display = 'block'; clearTimeout(this._atifZaman); this._atifZaman = setTimeout(() => { this.atifMetin.style.display = 'none'; }, 4000); });
    this.atif.style.display = 'none';   // Serkan 6 Ara 2026: haritada bilgi düğmesi yok; atıf Hesap ekranında ("Harita verisi") durur
    document.body.appendChild(this.atif); document.body.appendChild(this.atifMetin);
    this.halka = kok.querySelector('.halka');
    this.arac = kok.querySelector('.arac');
    this.kipB = kok.querySelector('.kip');
    this.kuzeyB = kok.querySelector('.kuzey');
    this.merkezB = kok.querySelector('.merkez');
    kok.querySelector('.p').addEventListener('click', () => this.k.kuzeyDegistir());
    this.kipB.addEventListener('click', () => this.k.kipDongusu());
    this.kuzeyB.addEventListener('click', () => this.k.kuzeyYukariDegistir());
    this.merkezB.addEventListener('click', () => this.k.merkeze());
    this._sonYaw = null;
  }

  goster(acik) { this.kok.style.display = acik ? '' : 'none'; }
  bosluk(ust, alt) {
    if (Number.isFinite(ust)) this.kok.style.top = `calc(${12 + ust}px + env(safe-area-inset-top))`;
    if (Number.isFinite(alt)) { this.atif.style.bottom = (8 + alt) + 'px'; this.atifMetin.style.bottom = (12 + alt) + 'px'; }
  }
  tema(gece) { this.atifMetin.style.color = gece ? 'rgba(221,228,245,.95)' : 'rgba(25,37,111,.95)'; this.atifMetin.style.background = gece ? 'rgba(11,16,48,.8)' : 'rgba(255,255,255,.85)'; }

  // Her kare (ucuz: yalnız değişince DOM yazar)
  uyduAtif(acik) { if (this.atifMetin) this.atifMetin.textContent = this._atifTaban + (acik ? ' · Uydu görüntüsü: Esri, Maxar, Earthstar Geographics' : ''); }
  guncelle() {
    const k = this.k;
    const yaw = k.kameraYaw, yon = k.yon;
    const halkaD = Math.round(-yaw / Math.PI * 180), aracD = Math.round((yon - yaw) / Math.PI * 180);
    if (halkaD !== this._sonYaw) { this.halka.style.transform = `rotateX(38deg) rotateZ(${halkaD}deg)`; this._sonYaw = halkaD; }
    if (aracD !== this._sonArac) { this.arac.style.transform = `rotate(${aracD - halkaD}deg)`; this._sonArac = aracD; }
    const kus = k.kip === 'kus';
    if (kus !== this._sonKus) { this.kuzeyB.classList.toggle('g', kus); this._sonKus = kus; }
    if (kus) {
      const ky = k.kuzeyYukari;
      if (ky !== this._sonKY) { this.kuzeyB.style.opacity = ky ? '1' : '.6'; this.kuzeyB.querySelector('svg').style.transform = ky ? '' : 'rotate(45deg)'; this._sonKY = ky; }
    }
    const merkez = k.kip === 'serbest' && !k.aracEkranda();
    if (merkez !== this._sonMerkez) { this.merkezB.classList.toggle('g', merkez); this._sonMerkez = merkez; }
  }
}
