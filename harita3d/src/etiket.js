// Etiketler: POI (poi katmanı: simge noktası + ad), yer adları (place: şehir/ilçe/mahalle, büyük), işletmeler (KD.isletmeler,
// öncelikli). Canvas dokulu sprite; ekranda çakışanlar gizlenir (öncelik: işletme > yer > POI rank); güvenli alan dışında
// (ustBosluk/altBosluk) çizilmez; kamera uzaklığına göre görünür. Dokununca köprüye 'isletme'.
import * as THREE from 'three';
import { RENK } from './renk.js';

const GOSTER = new Set(['restaurant', 'cafe', 'fast_food', 'bar', 'fuel', 'charging_station', 'hospital', 'pharmacy', 'hotel', 'lodging', 'supermarket', 'grocery', 'bakery', 'bank', 'atm', 'parking', 'car_repair', 'car', 'shop', 'mall', 'school', 'college', 'university', 'townhall', 'police', 'fire_station', 'bus', 'railway', 'airport', 'aerodrome', 'ferry_terminal', 'attraction', 'museum', 'park', 'beach', 'pitch', 'stadium', 'marina', 'harbor', 'post', 'library', 'cinema', 'theatre', 'place_of_worship', 'dentist', 'doctors', 'clinic', 'veterinary', 'hairdresser', 'laundry', 'kiosk', 'bus_stop', 'office']);
const YER_BOY = { city: 22, town: 20, village: 17, suburb: 15, neighbourhood: 14, quarter: 14, hamlet: 13, island: 15 };

export class Etiketler {
  constructor(sahne) {
    this.grup = new THREE.Group();
    sahne.add(this.grup);
    this.dokular = new Map();
    this.liste = [];
    this.gece = false;
    this.ray = new THREE.Raycaster();
    this.enCok = 150;
    this.dil = 'tr';
    this.ustBosluk = 0; this.altBosluk = 0;
  }

  bosluk(ust, alt) { if (Number.isFinite(ust)) this.ustBosluk = ust; if (Number.isFinite(alt)) this.altBosluk = alt; }

  tema(gece) {
    this.gece = gece;
    for (const d of this.dokular.values()) d.doku.dispose();
    this.dokular.clear();
    for (const e of this.liste) this._dokuAta(e);
  }

  // Karo etiketleri: tur 'poi' | 'yer'
  karoEkle(anahtar, ozellikler, donustur, geri, yuk, tur) {
    let sayac = 0;
    for (const oz of ozellikler) {
      if (oz.tur !== 1) continue;
      const p = oz.ozellikler;
      const ad = tur === 'no' ? String(p.housenumber || '') : (p['name:' + this.dil] || p.name || p['name:en']);
      if (!ad || (tur === 'no' && ad.length > 8)) continue;
      let sinif = p.subclass || p.class, oncelik = 0, boy = 13;
      if (tur === 'no') { boy = 10; oncelik = 0.2; sinif = 'adres'; }
      else if (tur === 'poi') {
        if ((p.rank ?? 1) > 80) continue;
        oncelik = (GOSTER.has(p.class) || GOSTER.has(sinif) ? 1 : 0.6) + Math.max(0, 80 - (p.rank ?? 10)) / 80;
      } else {
        boy = YER_BOY[p.class]; if (!boy) continue;
        oncelik = 4 + (boy - 13) / 10;
      }
      for (const q of oz.geometri) {
        const [x, z] = donustur(q[0], q[1]);
        const [lat, lng] = geri(x, z);
        this._ekle({ id: 'osm:' + (oz.id ?? (anahtar + ':' + sayac)), ad, tur: sinif, lat, lng }, x, z, anahtar, { oncelik, boy, yer: tur === 'yer', no: tur === 'no', y: yuk ? yuk(x, z) : 0 });
        sayac++;
      }
      if (sayac > (tur === 'no' ? 400 : 320)) break;
    }
  }

  karoSil(anahtar) {
    this.liste = this.liste.filter(e => {
      if (e.karoAnahtar !== anahtar && e.karoAnahtar !== anahtar + ':no') return true;
      this.grup.remove(e.sprite); e.sprite.material.dispose();
      return false;
    });
  }

  isletmeler(dizi, yerel, yuk) {
    this.karoSil('isletme');
    for (const i of dizi || []) {
      if (!Number.isFinite(i.lat) || !Number.isFinite(i.lng)) continue;
      const [x, z] = yerel.konum(i.lat, i.lng);
      this._ekle({ id: i.id, ad: i.ad, tur: i.tur, lat: i.lat, lng: i.lng }, x, z, 'isletme', { oncelik: 9, boy: 15, isletme: true, y: yuk ? yuk(x, z) : 0 });
    }
  }

  _ekle(veri, x, z, anahtar, b) {
    const m = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
    const sprite = new THREE.Sprite(m);
    sprite.position.set(x, (b.y || 0) + (b.yer ? 2 : 4), z);
    sprite.center.set(0.5, 0);
    sprite.renderOrder = 10 + (b.oncelik | 0);
    const e = { sprite, x, z, veri, karoAnahtar: anahtar, ...b };
    sprite.userData.etiket = e;
    this._dokuAta(e);
    this.grup.add(sprite);
    this.liste.push(e);
  }

  _dokuAta(e) {
    const d = this._doku(e);
    e.sprite.material.map = d.doku;
    e.sprite.material.needsUpdate = true;
    e.oran = d.en / d.boy; e.pxBoy = d.boy / 2;
  }

  // Google tarzı: küçük simge noktası + ad (beyaz/lacivert hale); yer adları büyük ve kalın, işletmeler mavi nokta
  _doku(e) {
    const anahtar = (e.yer ? 'Y' : e.isletme ? 'I' : e.no ? 'N' : 'P') + e.boy + ':' + e.veri.ad;
    let d = this.dokular.get(anahtar);
    if (d) return d;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const boy = e.boy * 2; // 2× çözünürlük
    const font = `${e.yer ? 700 : 600} ${boy}px -apple-system, Roboto, "Segoe UI", sans-serif`;
    ctx.font = font;
    const metinEn = Math.min(420, ctx.measureText(e.veri.ad).width);
    const nokta = (e.yer || e.no) ? 0 : boy * 1.3;   // 8 Ara: işletme rozeti büyüdü (renkli daire + beyaz halka + beyaz göbek)
    c.width = Math.ceil(metinEn + nokta + 16); c.height = Math.ceil(boy * 1.5);
    ctx.font = font; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const g = this.gece;
    if (nokta) {
      const t = String(e.veri.tur || '');
      const kat = /restaurant|cafe|fast_food|bar|pub|bakery|food|ice_cream/.test(t) ? '#D9507C' : /hospital|pharmacy|doctor|clinic|dentist/.test(t) ? '#D83A4A'
        : /park|garden|pitch|beach|stadium|playground/.test(t) ? '#2E9E6A' : /hotel|lodging|hostel|guest/.test(t) ? '#7A5BD0' : /fuel|charging|parking|car/.test(t) ? '#19256F' : '#2F80ED';
      ctx.fillStyle = e.isletme ? '#2F80ED' : kat;
      ctx.beginPath(); ctx.arc(nokta / 2 + 2, c.height / 2, nokta * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(nokta / 2 + 2, c.height / 2, nokta * 0.14, 0, Math.PI * 2); ctx.fill();
    }
    ctx.lineJoin = 'round'; ctx.lineWidth = e.yer ? 7 : 5;
    ctx.strokeStyle = g ? RENK.yaziHale.gece : RENK.yaziHale.gun;
    ctx.strokeText(e.veri.ad, nokta + 8, c.height / 2, c.width - nokta - 12);
    ctx.fillStyle = e.yer ? (g ? RENK.yerYazi.gece : RENK.yerYazi.gun) : (g ? RENK.yazi.gece : RENK.yazi.gun);
    ctx.fillText(e.veri.ad, nokta + 8, c.height / 2, c.width - nokta - 12);
    const doku = new THREE.CanvasTexture(c);
    doku.minFilter = THREE.LinearFilter; doku.colorSpace = THREE.SRGBColorSpace;
    d = { doku, en: c.width, boy: c.height };
    this.dokular.set(anahtar, d);
    return d;
  }

  // Her kare: uzaklık, ekran çakışması, güvenli alan
  guncelle(kamera, kip, ekranEn, ekranBoy) {
    const cam = kamera.aktif;
    // pil/hız: tam seçim 4 karede bir; aradaki karelerde yalnız görünen etiketlerin ekran boyu güncellenir (görüntü aynı)
    this._sayac = (this._sayac || 0) + 1;
    if (this._sayac % 4 !== 1 && this._sonKip === kip && this._sonAdet === this.liste.length) {
      const tn = Math.tan(cam.fov * Math.PI / 360);
      for (const e of this.liste) {
        if (!e.sprite.visible) continue;
        const h = e.pxBoy;
        const dunyaBoy = kip === '2d' ? (kamera.ortoYari * 2) / ekranBoy * h : 2 * e.sprite.position.distanceTo(cam.position) * tn / ekranBoy * h;
        e.sprite.scale.set(dunyaBoy * e.oran, dunyaBoy, 1);
      }
      return;
    }
    this._sonKip = kip; this._sonAdet = this.liste.length;
    const sinir = (kip === 'arac' || kip === 'yakin' || kip === 'rota' || kip === 'kuzey' || kip === 'sinematik') ? 700 : (kip === 'uzak' || kip === 'genis' || kip === 'tepe') ? 1200 : (kip === 'kus' || kip === 'genel') ? 2500 : kip === '2d' ? kamera.ortoYari * 2.2 : 1200;
    const cp = cam.position;
    const adaylar = [];
    for (const e of this.liste) {
      const d = Math.hypot(e.x - cp.x, e.z - cp.z);
      e.uzaklik = d;
      const yerSinir = e.yer ? sinir * 4 : e.no ? 170 : sinir;
      if (d < yerSinir || e.isletme) adaylar.push(e); else e.sprite.visible = false;
    }
    adaylar.sort((a, b) => (b.oncelik - a.oncelik) || (a.uzaklik - b.uzaklik));
    const kutular = [];
    const v = new THREE.Vector3();
    let gosterilen = 0;
    for (const e of adaylar) {
      if (gosterilen >= this.enCok) { e.sprite.visible = false; continue; }
      v.copy(e.sprite.position).project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) { e.sprite.visible = false; continue; }
      const px = (v.x + 1) / 2 * ekranEn, py = (1 - v.y) / 2 * ekranBoy;
      const w = e.pxBoy * e.oran, h = e.pxBoy;
      const kutu = { x0: px - w / 2, x1: px + w / 2, y0: py - h, y1: py };
      // güvenli alan
      if (kutu.y0 < this.ustBosluk || kutu.y1 > ekranBoy - this.altBosluk) { e.sprite.visible = false; continue; }
      let cakisir = false;
      for (const k of kutular) if (kutu.x0 < k.x1 + 4 && kutu.x1 > k.x0 - 4 && kutu.y0 < k.y1 + 2 && kutu.y1 > k.y0 - 2) { cakisir = true; break; }
      if (cakisir) { e.sprite.visible = false; continue; }
      kutular.push(kutu);
      e.sprite.visible = true; gosterilen++;
      // piksel sabit boy
      let dunyaBoy;
      if (kip === '2d') dunyaBoy = (kamera.ortoYari * 2) / ekranBoy * h;
      else { const uz = e.sprite.position.distanceTo(cp); dunyaBoy = 2 * uz * Math.tan(cam.fov * Math.PI / 360) / ekranBoy * h; }
      e.sprite.scale.set(dunyaBoy * e.oran, dunyaBoy, 1);
    }
  }

  vur(px, py, kamera) {
    const r = kamera.canvas.getBoundingClientRect();
    const nd = new THREE.Vector2(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(nd, kamera.aktif);
    const gorunen = this.liste.filter(e => e.sprite.visible).map(e => e.sprite);
    const h = this.ray.intersectObjects(gorunen, false);
    return h.length ? h[0].object.userData.etiket.veri : null;
  }
}
