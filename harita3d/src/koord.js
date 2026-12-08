// Koordinat dönüşümleri: WGS84 ↔ Web Mercator metre ↔ yerel sahne (araç başlangıcı orijin).
// Sahne ekseni: x doğu, z GÜNEY (three.js y yukarı; -z kuzey), y yükseklik.
// Mercator metre enleme bağlı büyür; cos(lat0) ile gerçek metreye yaklaştırılır (şerit 3,2 m doğru dursun).

export const R = 6378137;
const MAKS = Math.PI * R;

export function mercator(lat, lng) {
  const x = lng * Math.PI / 180 * R;
  const l = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
  const y = Math.log(Math.tan(Math.PI / 4 + l / 2)) * R;
  return [x, y];
}

export function tersMercator(x, y) {
  const lng = x / R * 180 / Math.PI;
  const lat = (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI;
  return [lat, lng];
}

// Karo numarası → Mercator sınırları
export function karoSinir(z, x, y) {
  const boyut = 2 * MAKS / Math.pow(2, z);
  const x0 = -MAKS + x * boyut;
  const yUst = MAKS - y * boyut;
  return { x0, yUst, boyut };
}

export function karoNo(lat, lng, z) {
  const n = Math.pow(2, z);
  const [mx, my] = mercator(lat, lng);
  const x = Math.floor((mx + MAKS) / (2 * MAKS) * n);
  const y = Math.floor((MAKS - my) / (2 * MAKS) * n);
  return [Math.max(0, Math.min(n - 1, x)), Math.max(0, Math.min(n - 1, y))];
}

export class Yerel {
  constructor(lat0, lng0) {
    [this.ox, this.oy] = mercator(lat0, lng0);
    this.olcek = Math.cos(lat0 * Math.PI / 180);
    this.lat0 = lat0; this.lng0 = lng0;
  }
  // Mercator → sahne
  mercYerel(mx, my) {
    return [(mx - this.ox) * this.olcek, -(my - this.oy) * this.olcek];
  }
  // enlem/boylam → sahne [x, z]
  konum(lat, lng) {
    const [mx, my] = mercator(lat, lng);
    return this.mercYerel(mx, my);
  }
  // sahne → enlem/boylam
  geri(x, z) {
    return tersMercator(x / this.olcek + this.ox, -z / this.olcek + this.oy);
  }
  // sahne x,z → hangi karo
  karo(x, z, zoom) {
    const [lat, lng] = this.geri(x, z);
    return karoNo(lat, lng, zoom);
  }
}

// İki nokta arası yaklaşık mesafe (m)
export function mesafeM(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
  // ortalama Dünya yarıçapı (Dart Geo.mesafeM ile aynı): 6378137 ile kalan mesafe %0,11 kayıyor, araç uzun rotada ileride görünüyordu (7 Ara)
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}
