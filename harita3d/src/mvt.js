// MVT (Mapbox Vector Tile) kodlayıcı — dış paket yok.
// Protobuf okuyucu + vector-tile şeması (spec 2.1). Tarayıcıda ve Node'da aynı dosya çalışır.
//
// Kullanım:
//   const karo = mvtCoz(new Uint8Array(buf));
//   karo.katmanlar.get('transportation').ozellikler[i] → { id, tur, ozellikler:{}, geometri:[[ [x,y],... ], ...] }
//   tur: 1 nokta, 2 çizgi, 3 çokgen. Koordinatlar karo uzayında (0..extent).
//   Çokgenlerde geometri = halka listesi; halkaKutupla(...) ile dış/iç halkalara ayrılır.

// ---------- Protobuf okuyucu ----------
class Pbf {
  constructor(veri) {
    this.buf = veri;
    this.poz = 0;
    this.son = veri.length;
    this.gorunum = new DataView(veri.buffer, veri.byteOffset, veri.byteLength);
    this.metinCozucu = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
  }

  // varint (en çok 64 bit); JS sayı aralığında güvenli olanlar kullanılır
  varint() {
    const b = this.buf;
    let sonuc = 0, kaydir = 0, bayt;
    // ilk 4 bayt 32 bit içinde kalır
    do {
      bayt = b[this.poz++];
      if (kaydir < 28) {
        sonuc |= (bayt & 0x7f) << kaydir;
      } else {
        // 28+ bit: çarpma ile (bit kaydırma 32 bitte taşar)
        sonuc += (bayt & 0x7f) * Math.pow(2, kaydir);
      }
      kaydir += 7;
    } while (bayt >= 0x80 && kaydir < 70);
    // 32 bitlik yoldan gelen negatif işaret düzeltmesi
    if (kaydir <= 28 && sonuc < 0) sonuc += 4294967296;
    return sonuc;
  }

  // İşaretli varint (int32/int64 alanları — zigzag değil, iki'nin tümleyeni)
  varintIsaretli() {
    const v = this.varint();
    // 64 bit negatifler JS'te yaklaşık gelir; karo verisinde nadir
    return v > 9223372036854775807 ? v - 18446744073709551616 : v;
  }

  // zigzag (sint32/sint64)
  svarint() {
    const v = this.varint();
    return (v % 2 === 1) ? -(v + 1) / 2 : v / 2;
  }

  boolean() { return this.varint() !== 0; }

  fixed32() { const v = this.gorunum.getUint32(this.poz, true); this.poz += 4; return v; }
  float() { const v = this.gorunum.getFloat32(this.poz, true); this.poz += 4; return v; }
  double() { const v = this.gorunum.getFloat64(this.poz, true); this.poz += 8; return v; }
  fixed64() {
    const alt = this.gorunum.getUint32(this.poz, true);
    const ust = this.gorunum.getUint32(this.poz + 4, true);
    this.poz += 8;
    return ust * 4294967296 + alt;
  }

  bayt() {
    const n = this.varint();
    const dilim = this.buf.subarray(this.poz, this.poz + n);
    this.poz += n;
    return dilim;
  }

  metin() {
    const dilim = this.bayt();
    if (this.metinCozucu) return this.metinCozucu.decode(dilim);
    // yedek: basit UTF-8
    let s = '';
    for (let i = 0; i < dilim.length; i++) s += String.fromCharCode(dilim[i]);
    try { return decodeURIComponent(escape(s)); } catch { return s; }
  }

  // Alan türüne göre atla
  atla(tel) {
    switch (tel) {
      case 0: this.varint(); break;
      case 1: this.poz += 8; break;
      case 2: this.poz += this.varint(); break;
      case 5: this.poz += 4; break;
      default: throw new Error('Bilinmeyen tel türü ' + tel);
    }
  }

  // Alanları gezer: okuyucu(alanNo, pbf) her alan için çağrılır; `son` sınırına kadar
  alanlar(okuyucu, sonuc, son) {
    son = son === undefined ? this.son : son;
    while (this.poz < son) {
      const anahtar = this.varint();
      const alan = anahtar >> 3;
      const tel = anahtar & 7;
      const basla = this.poz;
      okuyucu(alan, sonuc, this, tel);
      if (this.poz === basla) this.atla(tel); // okuyucu tüketmedi
    }
    return sonuc;
  }

  // Gömülü mesaj
  mesaj(okuyucu, sonuc) {
    const n = this.varint();
    const son = this.poz + n;
    const eskiSon = this.son;
    this.son = son;
    this.alanlar(okuyucu, sonuc, son);
    this.son = eskiSon;
    this.poz = son;
    return sonuc;
  }

  // Paketlenmiş varint dizisi (ya da tek değer)
  paketVarint(dizi, tel) {
    if (tel === 2) {
      const son = this.varint() + this.poz;
      while (this.poz < son) dizi.push(this.varint());
    } else {
      dizi.push(this.varint());
    }
    return dizi;
  }
}

// ---------- Vector tile şeması ----------
function degerOku(alan, d, pbf) {
  if (alan === 1) d.v = pbf.metin();
  else if (alan === 2) d.v = pbf.float();
  else if (alan === 3) d.v = pbf.double();
  else if (alan === 4) d.v = pbf.varintIsaretli();
  else if (alan === 5) d.v = pbf.varint();
  else if (alan === 6) d.v = pbf.svarint();
  else if (alan === 7) d.v = pbf.boolean();
}

function ozellikOku(alan, oz, pbf, tel) {
  if (alan === 1) oz.id = pbf.varint();
  else if (alan === 2) pbf.paketVarint(oz._etiketler, tel);
  else if (alan === 3) oz.tur = pbf.varint();
  else if (alan === 4) pbf.paketVarint(oz._geo, tel);
}

function katmanOku(alan, k, pbf, tel) {
  if (alan === 15) k.surum = pbf.varint();
  else if (alan === 1) k.ad = pbf.metin();
  else if (alan === 5) k.extent = pbf.varint();
  else if (alan === 2) k._ham.push(pbf.mesaj(ozellikOku, { id: undefined, tur: 0, _etiketler: [], _geo: [] }));
  else if (alan === 3) k.anahtarlar.push(pbf.metin());
  else if (alan === 4) k.degerler.push(pbf.mesaj(degerOku, { v: null }).v);
}

function karoOku(alan, karo, pbf) {
  if (alan === 3) {
    const k = pbf.mesaj(katmanOku, { surum: 1, ad: '', extent: 4096, anahtarlar: [], degerler: [], _ham: [] });
    karo.katmanlar.set(k.ad, k);
  }
}

// Geometri komutlarını halka/çizgi listesine çevir: [[ [x,y], ... ], ...]
export function geometriCoz(komutlar, tur) {
  const parcalar = [];
  let parca = null;
  let x = 0, y = 0;
  let i = 0;
  const n = komutlar.length;
  while (i < n) {
    const kc = komutlar[i++];
    const komut = kc & 7;
    const sayi = kc >> 3;
    if (komut === 1) { // MoveTo
      for (let j = 0; j < sayi; j++) {
        x += zz(komutlar[i++]); y += zz(komutlar[i++]);
        parca = [[x, y]];
        parcalar.push(parca);
      }
    } else if (komut === 2) { // LineTo
      for (let j = 0; j < sayi; j++) {
        x += zz(komutlar[i++]); y += zz(komutlar[i++]);
        if (!parca) { parca = []; parcalar.push(parca); }
        parca.push([x, y]);
      }
    } else if (komut === 7) { // ClosePath
      if (parca && parca.length) {
        const ilk = parca[0];
        const son = parca[parca.length - 1];
        if (ilk[0] !== son[0] || ilk[1] !== son[1]) parca.push([ilk[0], ilk[1]]);
      }
    } else {
      throw new Error('Bilinmeyen geometri komutu ' + komut);
    }
  }
  if (tur === 1) {
    // nokta: her MoveTo tek nokta
    return parcalar.map(p => p[0]);
  }
  return parcalar;
}

function zz(v) { return (v % 2 === 1) ? -(v + 1) / 2 : v / 2; }

// İşaretli alan (karo uzayı, y aşağı). MVT: dış halka pozitif, iç halka negatif.
export function halkaAlan(halka) {
  let a = 0;
  for (let i = 0, n = halka.length, j = n - 1; i < n; j = i++) {
    a += (halka[j][0] - halka[i][0]) * (halka[i][1] + halka[j][1]);
  }
  return a / 2;
}

// Halkaları çokgenlere ayır: [{dis:[...], icler:[[...],...]}, ...]
export function halkaKutupla(halkalar) {
  const cokgenler = [];
  let aktif = null;
  for (const h of halkalar) {
    if (h.length < 4) continue;
    const alan = halkaAlan(h);
    if (alan === 0) continue;
    if (alan > 0) {
      aktif = { dis: h, icler: [] };
      cokgenler.push(aktif);
    } else if (aktif) {
      aktif.icler.push(h);
    } else {
      // dış halka gelmeden iç halka geldi: dış kabul et (bozuk veri toleransı)
      aktif = { dis: h, icler: [] };
      cokgenler.push(aktif);
    }
  }
  return cokgenler;
}

/**
 * Ham karo baytlarını çözer.
 * @param {Uint8Array} veri
 * @returns {{katmanlar: Map<string, {ad, extent, surum, ozellikler: Array}>}}
 */
export function mvtCoz(veri) {
  if (!(veri instanceof Uint8Array)) veri = new Uint8Array(veri);
  const pbf = new Pbf(veri);
  const karo = pbf.alanlar(karoOku, { katmanlar: new Map() });
  for (const k of karo.katmanlar.values()) {
    k.ozellikler = k._ham.map(h => {
      const oz = {};
      const e = h._etiketler;
      for (let i = 0; i + 1 < e.length; i += 2) {
        const anahtar = k.anahtarlar[e[i]];
        if (anahtar !== undefined) oz[anahtar] = k.degerler[e[i + 1]];
      }
      return { id: h.id, tur: h.tur, ozellikler: oz, geometri: geometriCoz(h._geo, h.tur) };
    });
    delete k._ham;
  }
  return karo;
}

export { Pbf };
