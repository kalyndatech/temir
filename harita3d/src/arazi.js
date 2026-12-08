// Arazi: AWS Terrain Tiles (Terrarium PNG, ücretsiz, anahtar yok) z13 → zemin ağı gerçek yükseklikte.
// Yükseklik = R*256 + G + B/256 - 32768. Her karo 256 px; ağ 2 px adımla (129×129 tepe ≈ 30 m hücre).
// Tüm nesneler (yol, bina, su, rota, araç, kamera) `yukseklik(x,z)` ile araziye oturur; örnekleme ağın kendisinden
// (aynı çift doğrusal yüzey) yapılır → gömülme/havada kalma olmaz. Arazi örtüsü (landuse/landcover/su) tepe rengine boyanır.
import { ZC } from './zemincizim.js';
import * as THREE from 'three';
import { karoSinir, karoNo } from './koord.js';
import { renk, rgb } from './renk.js';
import { icindeMi, sinirKutu } from './geom.js';
import { zeminDokusuEkle, VERT_DUNYA } from './doku.js';

const URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const ARAZI_Z = 13;
const ADIM = 2;                 // px adımı
const N = 256 / ADIM + 1;       // 129 tepe/kenar

export class Arazi {
  constructor(sahne, yerel, gece) {
    this.sahne = sahne; this.yerel = yerel; this.gece = !!gece;
    this.grup = new THREE.Group(); sahne.add(this.grup);
    this.karolar = new Map();   // "x/y" → {x,y,yuk:Float32Array(N*N), mesh, rol:Uint8Array, x0,yUst,boyut, hazir}
    this.sozler = new Map();    // "x/y" → Promise
    this.acik = true;
    this.esYukselti = { value: 0 };   // eş yükselti çizgileri — 7 Ara: Serkan kaldırttı, varsayılan KAPALI (0 kapalı, 1 açık) — KD.ayarla({esYukselti})
    this.malzeme = this._esYukseltiBagla(zeminDokusuEkle(new THREE.MeshLambertMaterial({ vertexColors: true })));
    this.sonMerkez = null;
    this.oturtmalar = new Map();   // vektör karo → yol koridoru parçaları (sonradan yüklenen arazi karosuna da uygulanır)
    this.merkez = null;            // araç altındaki arazi karosu [x,y]
    this.denemeler = new Map();    // "x/y" → başarısız yükleme sayısı
    this.onKaro = null;            // (k) arazi karosu yüklendi → eksik araziyle inşa edilen vektör karolar yenilenir
    // ── Uydu görüntüsü (Serkan 2 Ara 2026: "gerçek 3D; haritada ne görüyorsan o") ──
    // Arazi ağı vektör renkleri yerine gerçek uydu fotoğrafıyla kaplanır: (1) her arazi karosuna z15 taban dokusu
    // (16 karo → 1024², ~3,7 m/px), (2) aracın çevresindeki ~2 km'lik kareye z17 yakın dokusu (64 karo → 2048², ~0,95 m/px),
    // gölgelendiricide dünya konumundan örneklenir (ayrı geometri yok → arazi oyulunca kendiliğinden uyar).
    // Yollar, binalar, levhalar ve araç bu zeminin üstünde 3D kalır. Kapalıyken eski vektör renkli zemin.
    this.uyduAcik = false;
    this.uyduUrl = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
    this.karOrtu = { value: 0 };   // 0…1: kar yağışında zemin beyazlaşır (uydu dokulu arazi)
    this.uyduYakin = { kutu: { value: new THREE.Vector4(0, 0, 1, 1) }, var_: { value: 0 }, doku: { value: null }, tuval: null, ctx: null, mx: null, my: null, kirli: false, sonYukleme: 0, resimler: new Map() };
  }

  // Araç konumu (sahne) çevresinde 3×3 arazi karosu
  guncelle(x, z) {
    this.sonMerkez = { x, z };
    if (!this.acik) return;
    const [cx, cy] = this.yerel.karo(x, z, ARAZI_Z);
    this.merkez = [cx, cy];
    if (this.sonKaro === cx + '/' + cy) return;
    this.sonKaro = cx + '/' + cy;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) this.hazirla(cx + dx, cy + dy);
    for (const [a, k] of this.karolar) if (Math.abs(k.x - cx) > 2 || Math.abs(k.y - cy) > 2) this._bosalt(a);
  }

  // Vektör karosu (z14) için gereken arazi karosu hazır olana dek bekle
  // Vektör karosunu (z/x/y) örten arazi karoları hazır olana dek bekle. (2 Ara 2026: bu çağrı yanlış parametreyle
  // yazılmıştı, hiç beklemiyordu → yavaş ağda yollar arazi gelmeden yanlış yüksekliğe kuruluyor, arazi de sonra o yanlış
  // yüksekliğe oyuluyordu: telefonda çukur/duvar.) z < 13 karolar yalnız araç çevresinde tutulan 3×3 araziyi bekler.
  vektorIcinHazirla(z, x, y) {
    if (!this.acik) return Promise.resolve(null);
    if (z >= ARAZI_Z) { const s = z - ARAZI_Z; return this.hazirla(x >> s, y >> s); }
    const s = ARAZI_Z - z, n = 1 << s, soz = [];
    for (let dx = 0; dx < n; dx++) for (let dy = 0; dy < n; dy++) { const tx = (x << s) + dx, ty = (y << s) + dy; if (this._isteniyor(tx, ty)) soz.push(this.hazirla(tx, ty)); }
    return Promise.all(soz);
  }
  _isteniyor(tx, ty) { return !!this.merkez && Math.abs(tx - this.merkez[0]) <= 1 && Math.abs(ty - this.merkez[1]) <= 1; }
  // Sahne (x,z) noktasının arazi karosu anahtarı ve yüklü mü
  karoAnahtari(x, z) { const [tx, ty] = this.yerel.karo(x, z, ARAZI_Z); return tx + '/' + ty; }

  hazirla(tx, ty) {
    const a = tx + '/' + ty;
    if (this.karolar.has(a)) return Promise.resolve(this.karolar.get(a));
    if (this.sozler.has(a)) return this.sozler.get(a);
    const p = this._yukle(tx, ty).then((k) => { this.denemeler.delete(a); return k; }).catch((e) => {
      console.warn('Arazi karosu yok', a, e?.message || e);
      // ağ hatasında yeniden dene (karo hâlâ gerekliyse); gelince onKaro eksik kalan yol karolarını yeniletir
      const n = (this.denemeler.get(a) || 0) + 1; this.denemeler.set(a, n);
      if (n <= 8) setTimeout(() => { if (this._isteniyor(tx, ty) && !this.karolar.has(a)) this.hazirla(tx, ty); }, Math.min(20000, 2500 * n));
      return null;
    }).finally(() => this.sozler.delete(a));
    this.sozler.set(a, p);
    return p;
  }

  async _yukle(tx, ty) {
    const url = URL.replace('{z}', ARAZI_Z).replace('{x}', tx).replace('{y}', ty);
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, 256, 256).data;
    bmp.close?.();
    const yuk = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const px = Math.min(255, i * ADIM), py = Math.min(255, j * ADIM);
      const o = (py * 256 + px) * 4;
      let h = d[o] * 256 + d[o + 1] + d[o + 2] / 256 - 32768;
      if (h < 0.5) h = 0; // deniz seviyesi / gürültü
      yuk[j * N + i] = h;
    }
    let en = Infinity; for (let i = 0; i < yuk.length; i++) if (yuk[i] < en) en = yuk[i];
    const sinir = karoSinir(ARAZI_Z, tx, ty);
    // ham: oyulmamış özgün yükseklikler. Yollar HER ZAMAN bundan okur (2 Ara 2026): oyulmuş araziden okuyan sonraki karo,
    // aynı yolun devamını 0,3–0,6 m farklı yüksekliğe kuruyordu (karo sınırında basamak, kavşakta altlı üstlü yollar)
    const k = { x: tx, y: ty, yuk, ham: yuk.slice(), min: en, ...sinir, rol: new Uint8Array(N * N) };
    for (const o of this.oturtmalar.values()) this._oturt(k, o, true);   // daha önce inşa edilen yolların koridoru
    for (const o of this.oturtmalar.values()) this._oturt(k, o, true, true);   // son geçiş: hiçbir yol üstünde toprak kalmasın
    k.mesh = this._mesh(k);
    this.grup.add(k.mesh);
    this.karolar.set(tx + '/' + ty, k);
    if (this.uyduAcik) this._uyduTaban(k);
    if (this.onKaro) { try { this.onKaro(k); } catch (e) { console.warn(e); } }
    return k;
  }

  _mesh(k) {
    const poz = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
    const adimM = k.boyut / (N - 1);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const [x, z] = this.yerel.mercYerel(k.x0 + i * adimM, k.yUst - j * adimM);
      const o = (j * N + i) * 3;
      poz[o] = x; poz[o + 1] = k.yuk[j * N + i]; poz[o + 2] = z;
    }
    const ind = new Uint32Array((N - 1) * (N - 1) * 6);
    let t = 0;
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
      const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
      ind[t++] = a; ind[t++] = c; ind[t++] = b; ind[t++] = b; ind[t++] = c; ind[t++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(poz, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    { const uv = new Float32Array(N * N * 2); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { uv[(j * N + i) * 2] = i / (N - 1); uv[(j * N + i) * 2 + 1] = j / (N - 1); } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }   // uydu dokusu (flipY kapalı: v = güneye doğru)
    g.setIndex(new THREE.BufferAttribute(ind, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.malzeme);
    m.receiveShadow = true;
    m.userData.arazi = true;
    this._renkle(k, g);
    return m;
  }

  // Roller: 0 taban, diğerleri ZEMIN_ROLLER (bina.js) ile aynı sıra
  _renkle(k, g) {
    const col = (g || k.mesh.geometry).getAttribute('color');
    const onb = new Map();
    for (let i = 0; i < N * N; i++) {
      const r = k.rol[i];
      let c = onb.get(r);
      if (!c) { c = rgb(r ? renk(ROL_ADLARI[r - 1] || 'zemin', this.gece) : renk('zemin', this.gece)); onb.set(r, c); }
      col.setXYZ(i, c[0], c[1], c[2]);
    }
    col.needsUpdate = true;
  }

  tema(gece) {
    this.gece = !!gece;
    for (const k of this.karolar.values()) this._renkle(k);
  }

  // Arazi örtüsünü tepelere boya: cokgenler [{dis:[[x,z]..], icler:[[..]], rol}] (sahne koordinatı); su düzleştirilir
  // oncelikli=false (orta/uzak halka): yalnız boyanmamış tepeler; su düzleme yalnız yakın halkada
  boya(cokgenler, oncelikli = true) {
    if (!cokgenler.length) return;
    for (const k of this.karolar.values()) {
      const poz = k.mesh.geometry.getAttribute('position');
      const bs = k.mesh.geometry.boundingSphere;
      let degisti = false, yukDegisti = false;
      for (const c of cokgenler) {
        const kutu = sinirKutu(c.dis);
        if (kutu.x1 < bs.center.x - bs.radius || kutu.x0 > bs.center.x + bs.radius || kutu.z1 < bs.center.z - bs.radius || kutu.z0 > bs.center.z + bs.radius) continue;
        let suMin = Infinity;
        for (let i = 0; i < N * N; i++) {
          const x = poz.getX(i), z = poz.getZ(i);
          if (x < kutu.x0 || x > kutu.x1 || z < kutu.z0 || z > kutu.z1) continue;
          if (!icindeMi(x, z, c.dis)) continue;
          let delik = false;
          for (const h of c.icler) if (icindeMi(x, z, h)) { delik = true; break; }
          if (delik) continue;
          if (!oncelikli && k.rol[i]) continue;
          k.rol[i] = c.rol + 1; degisti = true;
          if (c.su && oncelikli) { const y = poz.getY(i); if (y < suMin) suMin = y; c._idx = c._idx || []; c._idx.push(i); }
        }
        if (c.su && c._idx) { // su yüzeyi düz: en düşük tepe
          for (const i of c._idx) { poz.setY(i, Math.max(0, suMin)); k.yuk[i] = Math.max(0, suMin); k.ham[i] = k.yuk[i]; }
          c._idx = null; yukDegisti = true;
        }
      }
      if (degisti) this._renkle(k);
      if (yukDegisti) { poz.needsUpdate = true; k.mesh.geometry.computeVertexNormals(); }
    }
  }

  // Yol koridorunu araziye oturt (Serkan 1 Ara, Isparta fotoğrafları: yamaçta ve yarmada arazi yolun ve rota şeridinin
  // üstüne çıkıyor, bölünmüş yolun bir yönü tümüyle toprak altında kalıyordu). Arazi ağı ~30 m hücreli, yol ise yanlamasına
  // düz ve 20 m'de bir örnekli → yamaç tarafındaki tepeler yolun üstünde kalıyordu. Kural:
  //   iç koridor (yarı genişlik + 0,75 hücre): tepe yolun zemin profiline eşitlenir (yarma da dolgu da)
  //   dış koridor (yarı genişlik + 1,45 hücre): tepe yol zemininden yüksekse indirilir (yalnız yarma)
  // Böylece yola değen hiçbir arazi üçgeni yol yüzeyinin üstüne çıkamaz. Köprü, tünel, rampa ve patikalar oyulmaz.
  // eksik: inşa sırasında arazisi yüklü olmayan karo anahtarları — oradaki yol yüksekliği tahminidir, arazi ona OYULMAZ
  *yolaOturtAdim(anahtar, dizin, eksik = null) {
    const p = [];
    let no = 0;
    for (const d of dizin) {
      if (d.kopru || d.tunel || !d.zy || d.sinif === 'path' || d.sinif === 'pedestrian') continue;
      no++;
      for (let i = 1; i < d.pts.length; i++) {
        const ha = d.zy[i - 1], hb = d.zy[i];
        if (!Number.isFinite(ha) || !Number.isFinite(hb)) continue;
        if (!Number.isFinite(d.yariGen) || !Number.isFinite(d.pts[i][0]) || !Number.isFinite(d.pts[i][1]) || !Number.isFinite(d.pts[i - 1][0]) || !Number.isFinite(d.pts[i - 1][1])) continue;
        const ka = this.karoAnahtari(d.pts[i - 1][0], d.pts[i - 1][1]), kb = this.karoAnahtari(d.pts[i][0], d.pts[i][1]);
        if (!this.karolar.has(ka) || !this.karolar.has(kb) || (eksik && (eksik.has(ka) || eksik.has(kb)))) continue;
        p.push(d.pts[i - 1][0], d.pts[i - 1][1], ha, d.pts[i][0], d.pts[i][1], hb, d.yariGen, no);
      }
    }
    if (!p.length) { this.oturtmalar.delete(anahtar); return; }
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 8) { x0 = Math.min(x0, p[i], p[i + 3]); x1 = Math.max(x1, p[i], p[i + 3]); z0 = Math.min(z0, p[i + 1], p[i + 4]); z1 = Math.max(z1, p[i + 1], p[i + 4]); }
    const o = { p: new Float32Array(p), kutu: { x0: x0 - 80, x1: x1 + 80, z0: z0 - 80, z1: z1 + 80 } };
    this.oturtmalar.delete(anahtar); this.oturtmalar.set(anahtar, o);
    if (this.oturtmalar.size > 90) this.oturtmalar.delete(this.oturtmalar.keys().next().value);
    for (const k of this.karolar.values()) {
      const bs = k.mesh.geometry.boundingSphere;
      if (o.kutu.x1 < bs.center.x - bs.radius || o.kutu.x0 > bs.center.x + bs.radius || o.kutu.z1 < bs.center.z - bs.radius || o.kutu.z0 > bs.center.z + bs.radius) continue;
      if (this._oturt(k, o, false)) {
        // dış koridor kuralı bu karoya değen TÜM yollar için yeniden (yeni eşitleme komşu yolun üstüne çıkmasın)
        for (const b of this.oturtmalar.values()) if (b !== o) this._oturt(k, b, false, true);
        const g = k.mesh.geometry;
        g.getAttribute('position').needsUpdate = true; g.computeVertexNormals();
      }
      yield;
    }
  }

  // k: arazi karosu; o: koridor; yukleme: ağ henüz yok (yalnız k.yuk); yalnizKes: yalnız dış koridor (indirme)
  _oturt(k, o, yukleme, yalnizKes = false) {
    const ol = this.yerel.olcek, ox = this.yerel.ox, oy = this.yerel.oy;
    const hucre = k.boyut / (N - 1) * ol;   // sahne m
    const poz = yukleme ? null : k.mesh.geometry.getAttribute('position');
    const kx = (i) => (k.x0 + i * k.boyut / (N - 1) - ox) * ol;          // tepe i → sahne x
    const kz = (j) => -((k.yUst - j * k.boyut / (N - 1)) - oy) * ol;     // tepe j → sahne z
    const iU = (x) => ((x / ol + ox) - k.x0) / k.boyut * (N - 1), jV = (z) => (k.yUst - (-z / ol + oy)) / k.boyut * (N - 1);
    const a = o.p;
    let degisti = false;
    // eşitleme (0): tepe en yakın yolun zemin profiline. kesme (1): HER yol için kendi en yakın parçası, tepe bunların en
    // düşüğünden yüksek olamaz (dik yokuşta komşu parçanın ucu tepeyi fazladan indirmez; kavşakta hiçbir yolun üstünde toprak kalmaz)
    const enD = new Float32Array(N * N).fill(Infinity), enH = new Float32Array(N * N);
    const dokunulan = [];
    const uygula = (gec) => {
      for (const o2 of dokunulan) {
        const h = enH[o2]; enD[o2] = Infinity;
        if (gec === 0 ? Math.abs(k.yuk[o2] - h) < 0.01 : k.yuk[o2] <= h) continue;
        k.yuk[o2] = h; if (poz) poz.setY(o2, h);
        degisti = true;
      }
      dokunulan.length = 0;
    };
    for (let gec = yalnizKes ? 1 : 0; gec < 2; gec++) {
      let sonNo = -1;
      for (let s = 0; s < a.length; s += 8) {
        if (gec === 1 && a[s + 7] !== sonNo) { uygula(1); sonNo = a[s + 7]; }
        const ax = a[s], az = a[s + 1], ha = a[s + 2], bx = a[s + 3], bz = a[s + 4], hb = a[s + 5], yari = a[s + 6];
        const ic = yari + hucre * 0.75, dis = yari + hucre * 1.45, R = gec === 0 ? ic : dis;
        const i0 = Math.max(0, Math.floor(iU(Math.min(ax, bx) - R))), i1 = Math.min(N - 1, Math.ceil(iU(Math.max(ax, bx) + R)));
        const j0 = Math.max(0, Math.floor(jV(Math.min(az, bz) - R))), j1 = Math.min(N - 1, Math.ceil(jV(Math.max(az, bz) + R)));
        if (i0 > i1 || j0 > j1) continue;
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        for (let j = j0; j <= j1; j++) {
          const z = kz(j);
          for (let i = i0; i <= i1; i++) {
            const x = kx(i);
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
            const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
            if (d > R) continue;
            const o2 = j * N + i;
            if (enD[o2] === Infinity) dokunulan.push(o2);
            // pay: 15 cm (2 Ara: 3 cm'lik pay, eğimli/dalgalı profilde 30 m'lik arazi üçgeninin yolun 7–14 cm üstüne çıkmasına
            // yetmiyordu → yol üstünde üçgen toprak yaması, yol "kopuk" görünüyordu — Isparta D685)
            if (d < enD[o2]) { const h = ha + (hb - ha) * t - (ZC.acik ? 0 : 0.15); if (Number.isFinite(h)) { enD[o2] = d; enH[o2] = h; } }
          }
        }
      }
      uygula(gec);
    }
    return degisti;
  }

  // ───────── uydu görüntüsü ─────────
  uyduAyarla(acik, url) {
    if (url) this.uyduUrl = url;
    acik = !!acik;
    if (acik === this.uyduAcik) return;
    this.uyduAcik = acik;
    for (const k of this.karolar.values()) {
      if (acik) this._uyduTaban(k);
      else { k.mesh.material = this.malzeme; if (k.uyduM) { k.uyduM.map?.dispose(); k.uyduM.dispose(); k.uyduM = null; } }
    }
    if (!acik) this.uyduYakin.var_.value = 0; else if (this.sonMerkez) this.uyduGuncelle(this.sonMerkez.x, this.sonMerkez.z, true);
  }
  _uyduResim(z, x, y) {
    return new Promise((coz) => {
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => coz(im); im.onerror = () => coz(null);
      im.src = this.uyduUrl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    });
  }
  _uyduMalzeme(doku) {
    const m = new THREE.MeshLambertMaterial({ map: doku });
    const zc = this.zeminCizim;
    const Y = this.uyduYakin;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uYakin = Y.doku; sh.uniforms.uYakinKutu = Y.kutu; sh.uniforms.uYakinVar = Y.var_; sh.uniforms.uKar = this.karOrtu;
      VERT_DUNYA(sh);
      sh.fragmentShader = 'uniform sampler2D uYakin;\nuniform vec4 uYakinKutu;\nuniform float uYakinVar;\nuniform float uKar;\nvarying vec2 vDunya;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { vec2 yu = (vDunya - uYakinKutu.xy) / (uYakinKutu.zw - uYakinKutu.xy);
          float ic = uYakinVar * smoothstep(0.0, 0.04, yu.x) * smoothstep(0.0, 0.04, yu.y) * smoothstep(0.0, 0.04, 1.0 - yu.x) * smoothstep(0.0, 0.04, 1.0 - yu.y);
          if (ic > 0.001) { vec4 y4 = texture2D(uYakin, clamp(yu, 0.0, 1.0)); vec3 yk = pow(y4.rgb / max(y4.a, 0.001), vec3(2.2)); diffuseColor.rgb = mix(diffuseColor.rgb, yk, ic * y4.a); } }
        if (uKar > 0.001) { float parlak = dot(diffuseColor.rgb, vec3(0.33)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.90) + parlak * 0.15, uKar * 0.85); }`);   // henüz gelmemiş karo saydam → taban doku görünür
    };
    this._esYukseltiBagla(m);
    if (zc) zc.malzemeyeBagla(m);
    return m;
  }
  // Eş yükselti çizgileri (Serkan 6 Ara 2026, MapLibre "contour lines" örneği): arazide 10 m'de bir ince, 50 m'de bir kalın
  // çizgi. Gölgelendiricide dünya yüksekliğinden üretilir (ek veri/istek yok); ekranda ~1 piksel kalınlık (fwidth), çizgiler
  // sıklaşınca (uzak/dik yamaç) ince olanlar söner. Renk çarpımsal koyulaştırma: uydu görüntüsü ve düz zeminde aynı çalışır;
  // yol resmi sonradan üstüne bindiği için çizgi yolun altında kalır.
  _esYukseltiBagla(m) {
    const onceki = m.onBeforeCompile, E = this.esYukselti;
    m.onBeforeCompile = (sh, r) => {
      if (onceki) onceki(sh, r);
      sh.uniforms.uEsYuk = E;
      sh.vertexShader = 'varying float vEsY;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEsY = (modelMatrix * vec4(transformed, 1.0)).y;');
      sh.fragmentShader = 'uniform float uEsYuk;\nvarying float vEsY;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        if (uEsYuk > 0.5) {
          float ed = fwidth(vEsY);
          float i10 = vEsY / 10.0, i50 = vEsY / 50.0;
          float c10 = abs(fract(i10 - 0.5) - 0.5) * 10.0 / max(ed, 1e-4);   // çizgiye uzaklık (piksel)
          float c50 = abs(fract(i50 - 0.5) - 0.5) * 50.0 / max(ed, 1e-4);
          float ince = (1.0 - smoothstep(0.6, 1.4, c10)) * (1.0 - smoothstep(1.5, 4.0, ed)) * step(0.02, ed);   // düzlükte (ed≈0) çizgi yok
          float kalin = (1.0 - smoothstep(1.0, 2.0, c50)) * (1.0 - smoothstep(8.0, 20.0, ed)) * step(0.02, ed);
          diffuseColor.rgb *= 1.0 - max(ince * 0.22, kalin * 0.38);
        }`);
    };
    return m;
  }
  // Arazi karosunun taban dokusu: z15, 4×4 karo → 1024² tuval
  async _uyduTaban(k) {
    if (k.uyduYukleniyor || k.uyduM) return;
    k.uyduYukleniyor = true;
    try {
      const c = document.createElement('canvas'); c.width = c.height = 1024;
      const ctx = c.getContext('2d');
      const isler = [];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) isler.push(this._uyduResim(ARAZI_Z + 2, k.x * 4 + i, k.y * 4 + j).then((im) => { if (im) ctx.drawImage(im, i * 256, j * 256, 256, 256); return !!im; }));
      const sonuc = await Promise.all(isler);
      if (!this.uyduAcik || !this.karolar.has(k.x + '/' + k.y) || !sonuc.some(Boolean)) return;
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; t.generateMipmaps = true;
      k.uyduM = this._uyduMalzeme(t);
      k.mesh.material = k.uyduM;
    } catch (e) { console.warn('uydu taban', e?.message || e); } finally { k.uyduYukleniyor = false; }
  }
  // Aracın çevresi: z17, 8×8 karo → 2048² tuval; araç merkez karodan 2 karo uzaklaşınca yeniden ortalanır
  uyduGuncelle(x, z, zorla = false) {
    if (!this.uyduAcik) return;
    const Y = this.uyduYakin, Z = 17;
    const [cx, cy] = this.yerel.karo(x, z, Z);
    if (!zorla && Y.mx != null && Math.abs(cx - Y.mx) < 2 && Math.abs(cy - Y.my) < 2) return;
    Y.mx = cx; Y.my = cy;
    if (!Y.tuval) { Y.tuval = document.createElement('canvas'); Y.tuval.width = Y.tuval.height = 2048; Y.ctx = Y.tuval.getContext('2d'); const t = new THREE.CanvasTexture(Y.tuval); t.flipY = false; t.anisotropy = 4; Y.doku.value = t; }
    Y.ctx.clearRect(0, 0, 2048, 2048);
    const x0 = cx - 4, y0 = cy - 4, s0 = karoSinir(Z, x0, y0), s1 = karoSinir(Z, x0 + 7, y0 + 7);
    const [ax, az] = this.yerel.mercYerel(s0.x0, s0.yUst), [bx, bz] = this.yerel.mercYerel(s1.x0 + s1.boyut, s1.yUst - s1.boyut);
    Y.kutu.value.set(ax, az, bx, bz);
    Y.var_.value = 0; Y.eksik = 64; Y.tur = (Y.tur || 0) + 1;
    const tur = Y.tur;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const a = Z + '/' + (x0 + i) + '/' + (y0 + j);
      const ciz = (im) => { if (tur !== Y.tur) return; if (im) Y.ctx.drawImage(im, i * 256, j * 256, 256, 256); Y.eksik--; Y.kirli = true; };
      const var_ = Y.resimler.get(a);
      if (var_) ciz(var_); else this._uyduResim(Z, x0 + i, y0 + j).then((im) => { if (im) { Y.resimler.set(a, im); if (Y.resimler.size > 200) Y.resimler.delete(Y.resimler.keys().next().value); } ciz(im); });
    }
  }
  // her kare: yakın doku GPU'ya en sık 0,5 sn'de bir yüklenir (64 karo tek tek gelirken her birinde 16 MB yükleme olmasın)
  uyduAdim() {
    const Y = this.uyduYakin;
    if (!this.uyduAcik || !Y.kirli || !Y.doku.value) return;
    const t = performance.now();
    if (Y.eksik > 0 && t - Y.sonYukleme < 500) return;
    Y.sonYukleme = t; Y.kirli = false;
    Y.doku.value.needsUpdate = true;
    Y.var_.value = 1;
  }

  // Yüklü arazinin en alçak noktası (motor taban düzlemi bunun altında durur; yüksek rakımda ufukta görünmesin)
  enAlcak() { let en = Infinity; for (const k of this.karolar.values()) if (k.min < en) en = k.min; return Number.isFinite(en) ? en : 0; }

  // Sahne (x,z) → yükseklik (m); karo yoksa 0
  // eksik (Set) verilirse: bu noktanın arazi karosu yüklü değilse anahtarı eklenir (yükseklik o zaman tahmindir)
  yukseklikHam(x, z, eksik = null) { return this.yukseklik(x, z, eksik, true); }
  yukseklik(x, z, eksik = null, ham = false) {
    if (!this.acik) return 0;
    const [tx, ty] = this.yerel.karo(x, z, ARAZI_Z);
    const k = this.karolar.get(tx + '/' + ty);
    if (!k && eksik) eksik.add(tx + '/' + ty);
    if (!this.karolar.size) return 0;
    if (!k) return this._enYakin(x, z, ham);
    const mx = x / this.yerel.olcek + this.yerel.ox, my = -z / this.yerel.olcek + this.yerel.oy;
    const u = (mx - k.x0) / k.boyut * (N - 1), v = (k.yUst - my) / k.boyut * (N - 1);
    const i = Math.max(0, Math.min(N - 2, Math.floor(u))), j = Math.max(0, Math.min(N - 2, Math.floor(v)));
    const fu = Math.max(0, Math.min(1, u - i)), fv = Math.max(0, Math.min(1, v - j));
    const y = ham ? k.ham : k.yuk;
    const a = y[j * N + i], b = y[j * N + i + 1], c = y[(j + 1) * N + i], d = y[(j + 1) * N + i + 1];
    // ağ üçgenlemesiyle aynı yüzey (a-c-b, b-c-d)
    if (fu + fv <= 1) return a + (b - a) * fu + (c - a) * fv;
    return d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
  }
  _enYakin(x, z, ham = false) {
    let enIyi = null, enKisa = Infinity;
    for (const k of this.karolar.values()) { const bs = k.mesh.geometry.boundingSphere; const d = Math.hypot(bs.center.x - x, bs.center.z - z); if (d < enKisa) { enKisa = d; enIyi = k; } }
    if (!enIyi || enKisa > 12000) return 0;
    const bs = enIyi.mesh.geometry.boundingSphere;
    const r = Math.min(1, (bs.radius * 0.7) / enKisa);
    return this.yukseklik(bs.center.x + (x - bs.center.x) * r, bs.center.z + (z - bs.center.z) * r, null, ham);
  }

  _bosalt(a) {
    const k = this.karolar.get(a);
    if (!k) return;
    this.grup.remove(k.mesh); k.mesh.geometry.dispose();
    if (k.uyduM) { k.uyduM.map?.dispose(); k.uyduM.dispose(); k.uyduM = null; }
    this.karolar.delete(a);
  }
}

// bina.js ZEMIN_ROLLER sırası ile aynı (rol+1 saklanır; 0 = taban)
export const ROL_ADLARI = ['orman', 'cim', 'tarla', 'kum', 'sulak', 'kaya', 'buzul', 'konut', 'ticari', 'sanayi', 'kurum', 'mezarlik', 'park', 'havaalani', 'su', 'hastane', 'pist'];
