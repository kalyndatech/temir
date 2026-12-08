// Zemin çizimi (6 Ara 2026 denemesi — Serkan: "MapLibre tarzını kendimiz yapalım, tüm dünyada hatasız").
// Zemine değen yollar 3D şerit olarak KURULMAZ: düz (yüksekliksiz) 2D çizim olarak dokulara basılır ve arazi bu dokuları
// dünya konumundan örnekleyerek üstüne giyer. Yol zeminin boyası olduğundan havada kalamaz, gömülemez, kavşakta basamak
// yapamaz; üst üste boyanan yollar kendiliğinden kaynaşır (önce tüm kenarlar, sonra sınıf sırasıyla dolgu + çizgiler).
// Zeminden ayrılanlar (köprü, yükselen rampa, tünel) yol.js'te 3D kalır.
//
// Dört kademe (araç merkezli, her biri 2048²): 160 m (≈8 cm/px) · 640 m · 2,56 km · 10,24 km. Araç ilerledikçe kademe
// merkezi ızgaraya oturarak kayar ve yeniden çizilir (tek çizim çağrısı; doku yüklemesi yok).
import * as THREE from 'three';
import { renk } from './renk.js';
import { BORDUR } from './yolsinif.js';
import { asfaltDoku, islaklik, asfaltPuruz } from './doku.js';
import { cizgiKurali } from './ulke.js';
const trafikYonu = { value: 0 };   // 1 = sol trafik (orta çizgi aynalanır)

export const ZC = { acik: true };   // 6 Ara: deneme sürümü — varsayılan AÇIK (KD.ayarla({zeminCizim:false}) ile eski yöntem)
const BOY = 2048;
const KADEME = [160, 640, 2560, 10240];
const SIRA = { path: 0, pedestrian: 0, track: 1, service: 2, minor: 3, busway: 3, raceway: 3, tertiary: 4, secondary: 5, primary: 6, trunk: 7, motorway: 8 };
const CIZGISIZ = new Set(['service', 'track', 'path', 'pedestrian', 'rail', 'transit']);

const VERT = `
attribute vec4 aK;      // enine (m, işaretli), boyuna (m), toplam uzunluk, yarı genişlik
attribute vec3 aRenk;
attribute vec3 aKenar;  // kenar rengi (x < 0: kenar yok)
attribute vec4 aTip;    // şerit sayısı (gidiş yönü), tek yön, çizgi var, uç bayrağı (1 baş, 2 son kavşak → çizgi söner)
varying vec4 vK; varying vec3 vRenk; varying vec3 vKenar; varying vec4 vTip;
void main() { vK = aK; vRenk = aRenk; vKenar = aKenar; vTip = aTip; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const ORTAK = `
varying vec4 vK; varying vec3 vRenk; varying vec3 vKenar; varying vec4 vTip;
uniform vec3 uCizgi; uniform vec3 uOrta; uniform float uSol;
float uzaklik() { float b = vK.y < 0.0 ? -vK.y : max(0.0, vK.y - vK.z); return length(vec2(vK.x, b)); }
float kenarA(float d, float w) { float aa = max(fwidth(d), 0.0001); return 1.0 - smoothstep(w - aa, w + aa, d); }
float cizgi(float x, float merkez, float yari) { float d = abs(x - merkez); float aa = max(fwidth(x), 0.0001); return 1.0 - smoothstep(yari - aa, yari + aa, d); }`;
const FRAG_KENAR = ORTAK + `
void main() { if (vKenar.x < 0.0) discard; float a = kenarA(uzaklik(), vK.w + ${BORDUR.toFixed(2)}); if (a < 0.003) discard; gl_FragColor = vec4(vKenar, a); }`;
const FRAG_DOLGU = ORTAK + `
void main() {
  float a = kenarA(uzaklik(), vK.w); if (a < 0.003) discard;
  vec3 c = vRenk;
  if (vTip.z > 0.5 && vK.y > 0.0 && vK.y < vK.z) {
    float w = vK.w, x = vK.x;
    // uç sönmesi: kavşağa bağlanan uçta çizgi yok (yol genişliğine göre 9 m + 2,2 × yarı genişlik)
    float son = 1.0;
    float uc = vTip.w;
    float ucM = 9.0 + vK.w * 2.2;   // geniş yolda kavşak alanı da geniş: çizgi daha erken söner
    if (uc == 1.0 || uc == 3.0) son *= smoothstep(ucM, ucM + 6.0, vK.y);
    if (uc >= 2.0) son *= smoothstep(ucM, ucM + 6.0, vK.z - vK.y);
    float kesik = step(fract(vK.y / 9.0), 0.34);          // 3 m çizgi, 6 m boşluk
    float m = 0.0; vec3 mc = uCizgi;
    m = max(m, cizgi(abs(x), w - 0.28, 0.07));              // kenar çizgileri
    float n = max(1.0, vTip.x);
    if (vTip.y > 0.5) {                                      // tek yön: şerit ayırıcılar
      float sw = 2.0 * w / n;
      for (int i = 1; i < 6; i++) { if (float(i) >= n) break; m = max(m, kesik * cizgi(x, -w + float(i) * sw, 0.06)); }
    } else {                                                 // çift yön: orta çizgi (+ yön başına şerit ayırıcı)
      // ileri (çizim yönü) ve geri şerit: vTip.x = ileri + 16 × geri; geri = 0 ise simetrik (n = yön başına)
      float nf = mod(vTip.x, 16.0), nb = floor(vTip.x / 16.0 + 0.001);
      if (nb < 0.5) { nf = n; nb = n; }
      float sw = 2.0 * w / (nf + nb);
      // sağ trafikte ileri şeritler +x yanında: orta çizgi = w − nf·sw; sol trafikte aynalı
      float sg = uSol > 0.5 ? -1.0 : 1.0;
      float xc = sg * (w - nf * sw);
      float o = (nf >= 2.0 && nb >= 2.0) ? max(cizgi(x, xc + 0.12, 0.05), cizgi(x, xc - 0.12, 0.05)) : kesik * cizgi(x, xc, 0.06);
      if (o > m) { m = o; mc = uOrta; }
      for (int i = 1; i < 8; i++) { if (float(i) >= nf) break; m = max(m, kesik * cizgi(x, xc + sg * float(i) * sw, 0.06)); }
      for (int i = 1; i < 8; i++) { if (float(i) >= nb) break; m = max(m, kesik * cizgi(x, xc - sg * float(i) * sw, 0.06)); }
    }
    c = mix(c, mc, m * son);
  }
  gl_FragColor = vec4(c, a);
}`;

// Rota katmanı (7 Ara, Serkan: "yollar haritanın üzerine çizilecekti; animasyonlu rota yolun dışına çıkıyor, sade yap"):
// rota da yollar gibi zemine BOYANIR. Her parça kendi dikdörtgeninde parçaya uzaklıkla çizilir → yuvarlak eklem, sivri gönye
// ve kanat olmaz; havada kalamaz, binaya taşamaz. Geçilen kısım uGecilen (rota üzerindeki metre) ile silinir. Animasyon yok.
const VERT_ROTA = `
attribute vec4 aK; attribute vec3 aRenk; attribute float aS;
varying vec4 vK; varying vec3 vRenk; varying float vS;
void main() { vK = aK; vRenk = aRenk; vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const ROTA_ORTAK = `
varying vec4 vK; varying vec3 vRenk; varying float vS; uniform float uGecilen; uniform vec3 uKenar;
float uzaklik() { float b = vK.y < 0.0 ? -vK.y : max(0.0, vK.y - vK.z); return length(vec2(vK.x, b)); }
float kenarA(float d, float w) { float aa = max(fwidth(d), 0.0001); return 1.0 - smoothstep(w - aa, w + aa, d); }
bool gecildi() { return vS + clamp(vK.y, 0.0, vK.z) < uGecilen; }`;
const FRAG_ROTA_KENAR = ROTA_ORTAK + `
void main() { if (gecildi()) discard; float a = kenarA(uzaklik(), vK.w); if (a < 0.003) discard; gl_FragColor = vec4(uKenar, a); }`;
const FRAG_ROTA_DOLGU = ROTA_ORTAK + `
void main() { if (gecildi()) discard; float a = kenarA(uzaklik(), vK.w - 0.32); if (a < 0.003) discard; gl_FragColor = vec4(vRenk, a); }`;

export class ZeminCizim {
  constructor(renderer) {
    this.renderer = renderer;
    this._ucOnbellek = new WeakMap();   // düz alan → üçgen köşeleri (x,z)
    this.sahne = new THREE.Scene();
    this.kam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    this.kam.up.set(0, 0, -1);
    this.kademeler = KADEME.map((boy) => {
      const rt = new THREE.WebGLRenderTarget(BOY, BOY, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
      rt.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return { boy, rt, kutu: { value: new THREE.Vector4(0, 0, 1, 1) }, doku: { value: rt.texture }, mx: null, mz: null, surum: -1 };
    });
    this.var_ = { value: 0 };
    this.surum = 0; this.kirli = true; this.meshler = [];
    const ortak = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide };
    this.uCizgi = { value: new THREE.Color() }; this.uOrta = { value: new THREE.Color() }; this.uSol = trafikYonu;
    this.mKenar = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_KENAR, uniforms: { uCizgi: this.uCizgi, uOrta: this.uOrta, uSol: this.uSol }, ...ortak });
    this.mDolgu = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_DOLGU, uniforms: { uCizgi: this.uCizgi, uOrta: this.uOrta, uSol: this.uSol }, ...ortak });
    this.gece = false;
    this.uGecilen = { value: -1e9 }; this.uRotaKenar = { value: new THREE.Color() };
    const ru = { uGecilen: this.uGecilen, uKenar: this.uRotaKenar };
    this.mRotaKenar = new THREE.ShaderMaterial({ vertexShader: VERT_ROTA, fragmentShader: FRAG_ROTA_KENAR, uniforms: ru, ...ortak });
    this.mRotaDolgu = new THREE.ShaderMaterial({ vertexShader: VERT_ROTA, fragmentShader: FRAG_ROTA_DOLGU, uniforms: ru, ...ortak });
    this.rotaMeshler = []; this._sonGecilen = -1e9;
  }

  // pts: [[x,z]…], uz: her noktanın rota üzerindeki metresi, yari: yarı genişlik (m), renkler: [[r,g,b]…], kenar: 0xRRGGBB
  rotaAyarla(pts, uz, yari, renkler, kenar, atla = null) {
    this.rotaSil();
    const n = pts ? pts.length : 0;
    if (n < 2) return;
    const P = [], K = [], R = [], S = [], I = [];
    let v = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 0.01 || (atla && atla[i] && atla[i + 1])) continue;   // köprü üstü: zemine değil tabliyeye çizilir (rota.js)
      const tx = dx / L, tz = dz / L, nx = -tz, nz = tx, w = (yari[i] + yari[i + 1]) / 2, e = w + 0.6;
      const c = renkler[i] || [0.13, 0.92, 1];
      for (const [bo, en] of [[-e, e], [-e, -e], [L + e, e], [L + e, -e]]) {
        P.push(a[0] + tx * bo + nx * en, 0, a[1] + tz * bo + nz * en);
        K.push(en, bo, L, w); R.push(c[0], c[1], c[2]); S.push(uz[i]);
      }
      I.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); v += 4;
    }
    if (!v) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4));
    g.setAttribute('aRenk', new THREE.Float32BufferAttribute(R, 3));
    g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 1));
    g.setIndex(v > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1));
    this.uRotaKenar.value.set(kenar);
    // önce tüm kenarlar, sonra tüm dolgu: eklemde bir parçanın kenar halkası öteki parçanın içinde görünmez
    const k = new THREE.Mesh(g, this.mRotaKenar), d = new THREE.Mesh(g, this.mRotaDolgu);
    k.renderOrder = 10; d.renderOrder = 11; k.frustumCulled = d.frustumCulled = false;
    this.sahne.add(k, d); this.rotaMeshler.push(k, d);
    this.surum++;
  }
  rotaSil() {
    if (!this.rotaMeshler.length) return;
    this.rotaMeshler[0].geometry.dispose();
    for (const m of this.rotaMeshler) this.sahne.remove(m);
    this.rotaMeshler = []; this.surum++;
  }
  // geçilen kısım: doku yeniden çizimi pahalı olmasın diye 8 m'de bir (araç modeli aradaki parçayı zaten örter)
  rotaIlerle(s) {
    this.uGecilen.value = s;
    if (this.rotaMeshler.length && Math.abs(s - this._sonGecilen) > 8) { this._sonGecilen = s; this.surum++; }
  }

  kirlet() { this.kirli = true; }
  tema(gece) { if (this.gece !== !!gece) { this.gece = !!gece; this.kirli = true; } }

  // Arazi malzemesine bağla: kademeler kabadan inceye örneklenir; ince kademe kendi alanında kabayı tümüyle değiştirir
  // (karışmaz → keskin yolun çevresinde kaba yolun halesi kalmaz); alan kenarında %6'lık yumuşak geçiş.
  malzemeyeBagla(m) {
    const onceki = m.onBeforeCompile, K = this.kademeler, V = this.var_;
    m.onBeforeCompile = (sh, r) => {
      if (onceki) onceki(sh, r);
      for (let i = 0; i < K.length; i++) { sh.uniforms['uZc' + i] = K[i].doku; sh.uniforms['uZcK' + i] = K[i].kutu; }
      sh.uniforms.uZcVar = V; sh.uniforms.uZcAsfalt = { value: asfaltDoku() }; sh.uniforms.uZcIslak = islaklik; sh.uniforms.uZcPuruz = asfaltPuruz;
      if (!sh.vertexShader.includes('vDunya')) sh.vertexShader = 'varying vec2 vDunya;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvDunya = (modelMatrix * vec4(transformed, 1.0)).xz;');
      let tanim = 'uniform float uZcVar;\nuniform sampler2D uZcAsfalt;\nuniform float uZcIslak;\nuniform float uZcPuruz;\n', govde = 'if (uZcVar > 0.5) { vec4 zy = vec4(0.0);\n';
      for (let i = K.length - 1; i >= 0; i--) {
        tanim += `uniform sampler2D uZc${i}; uniform vec4 uZcK${i};\n`;
        govde += `{ vec2 u = (vDunya - uZcK${i}.xy) / (uZcK${i}.zw - uZcK${i}.xy); float ic = smoothstep(0.0, 0.06, u.x) * smoothstep(0.0, 0.06, u.y) * smoothstep(0.0, 0.06, 1.0 - u.x) * smoothstep(0.0, 0.06, 1.0 - u.y);
          if (ic > 0.001) zy = mix(zy, texture2D(uZc${i}, vec2(u.x, 1.0 - u.y)), ic); }\n`;
      }
      govde += 'float zt = texture2D(uZcAsfalt, vDunya / 6.0).r * texture2D(uZcAsfalt, vDunya / 41.0 + 0.37).r; zy.rgb *= mix(1.0, zt * 1.06, uZcPuruz) * (1.0 - 0.38 * uZcIslak);\n';
      govde += 'diffuseColor.rgb = diffuseColor.rgb * (1.0 - zy.a) + zy.rgb; }\n';
      sh.fragmentShader = (sh.fragmentShader.includes('varying vec2 vDunya') ? '' : 'varying vec2 vDunya;\n') + tanim + sh.fragmentShader.replace('#include <alphamap_fragment>', govde + '#include <alphamap_fragment>');
    };
    m.needsUpdate = true;
    return m;
  }

  // Yol dizininden düz çizim ağı (sınıf sırasına göre; her yol: iki yana genişletilmiş şerit + uç payı)
  _kur(dizin, duz = []) {
    for (const m of this.meshler) { this.sahne.remove(m); m.geometry.dispose(); }
    this.meshler = [];
    /* küçük zemin örtüsü alanları (park, çim, otopark…): yolların ALTINA düz çizilir */
    if (duz.length) {
      const DP = [], DR = [], dc = new THREE.Color();
      for (const d of duz.slice().sort((a, b) => a.sira - b.sira)) {
        // üçgenleme alan başına bir kez (7 Ara): her karo gelişinde tüm alanlar yeniden üçgenleniyor, sürüşte ana iş parçacığı takılıyordu
        let xy = this._ucOnbellek.get(d);
        if (xy === undefined) {
          xy = null;
          const kontur = d.dis.map((p) => new THREE.Vector2(p[0], p[1]));
          if (kontur.length > 1 && kontur[0].equals(kontur[kontur.length - 1])) kontur.pop();
          if (kontur.length >= 3) {
            const delik = d.icler.map((h) => { const v = h.map((p) => new THREE.Vector2(p[0], p[1])); if (v.length > 1 && v[0].equals(v[v.length - 1])) v.pop(); return v; }).filter((h) => h.length >= 3);
            try {
              const uc = THREE.ShapeUtils.triangulateShape(kontur, delik), tum = kontur.concat(...delik);
              xy = new Float32Array(uc.length * 6); let j = 0;
              for (const u of uc) for (let k = 0; k < 3; k++) { const v = tum[u[k]]; xy[j++] = v.x; xy[j++] = v.y; }
            } catch { xy = null; }
          }
          this._ucOnbellek.set(d, xy);
        }
        if (!xy) continue;
        const rr = dc.set(renk(d.ad, this.gece)).toArray();
        for (let j = 0; j < xy.length; j += 2) { DP.push(xy[j], 0, xy[j + 1]); DR.push(rr[0], rr[1], rr[2]); }
      }
      if (DP.length) {
        const dg = new THREE.BufferGeometry();
        dg.setAttribute('position', new THREE.Float32BufferAttribute(DP, 3)); dg.setAttribute('color', new THREE.Float32BufferAttribute(DR, 3));
        const dm = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false }));
        dm.renderOrder = -2; dm.frustumCulled = false; this.sahne.add(dm); this.meshler.push(dm);
      }
    }
    const yollar = dizin.filter((y) => !y.kopru && !y.tunel && !y.hayalet && y.pts?.length >= 2 && SIRA[y.sinif] !== undefined)
      .sort((a, b) => (SIRA[a.sinif] - SIRA[b.sinif]) || (a.yariGen - b.yariGen));
    const P = [], K = [], R = [], KR = [], T = [], I = [];
    const c = new THREE.Color();
    let n = 0;
    for (const y of yollar) {
      // yükselen rampa bölümü 3D çizilir; burada yalnız zemine yakın (< 0,5 m) kısmı
      const parcalar = [];
      if (y.rampa) { let p = []; y.pts.forEach((q, i) => { if (y.rampa[i] < 0.5) p.push(q); else { if (p.length > 1) parcalar.push(p); p = []; } }); if (p.length > 1) parcalar.push(p); }
      else parcalar.push(y.pts);
      const w = y.yariGen, pay = w + BORDUR + 0.6;
      const [r, g, b] = c.set(renk(y.dolgu || 'sokak', this.gece)).toArray();
      const kr = y.kenar ? c.set(renk(y.kenar, this.gece)).toArray() : [-1, 0, 0];
      const tekYon = y.oneway === 1 || y.oneway === -1 || y.doner;
      const cizgi = !CIZGISIZ.has(y.sinif) && !y.kap && w >= 2.2 ? 1 : 0;
      // 8 Ara: yön başına şerit yolun kaydından. Çift yönde ileri + 16 × geri paketlenir (gölgelendirici asimetrik orta çizgiyi
      // buna göre koyar); kayıt yoksa genişlikten simetrik
      const kayitli = (y.seritIleri || 0) + (y.seritGeri || 0) > 0;
      const serit = tekYon ? (kayitli ? Math.max(y.seritIleri || 0, y.seritGeri || 0) : Math.max(1, Math.round(2 * w / 3.4)))
        : (kayitli && !y.dar ? Math.min(15, y.seritIleri) + 16 * Math.min(15, y.seritGeri) : Math.max(1, Math.round(w / 3.4)));
      for (const pts of parcalar) {
        const m = pts.length, kapali = m > 3 && pts[0][0] === pts[m - 1][0] && pts[0][1] === pts[m - 1][1];
        const L = [0]; for (let i = 1; i < m; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        const top = L[m - 1]; if (top < 0.05) continue;
        const uc = kapali ? 0 : (y.basKenar ? 0 : 1) + (y.sonKenar ? 0 : 2);
        const yon = (i) => { const a = pts[Math.max(0, i - 1)], bq = pts[Math.min(m - 1, i + 1)]; const l = Math.hypot(bq[0] - a[0], bq[1] - a[1]) || 1; return [(bq[0] - a[0]) / l, (bq[1] - a[1]) / l]; };
        const kesit = (x, z, tx, tz, boyuna, olcek = 1) => {
          const nx = -tz, nz = tx, e = pay * olcek;
          P.push(x + nx * e, 0, z + nz * e, x - nx * e, 0, z - nz * e);
          K.push(pay, boyuna, top, w, -pay, boyuna, top, w);
          for (let k = 0; k < 2; k++) { R.push(r, g, b); KR.push(kr[0], kr[1], kr[2]); T.push(serit, tekYon ? 1 : 0, cizgi, uc); }
          n += 2;
        };
        // köşe diskleri şeritten ÖNCE eklenir (şeridin çizgileri diskin üstünde kalır): L = 0 → uzaklık merkeze göre
        const diskler = [];
        for (let i = 1; i < m - 1; i++) {
          const a = pts[i - 1], q = pts[i], bq = pts[i + 1];
          const l1 = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, l2 = Math.hypot(bq[0] - q[0], bq[1] - q[1]) || 1;
          if (((q[0] - a[0]) * (bq[0] - q[0]) + (q[1] - a[1]) * (bq[1] - q[1])) / (l1 * l2) < 0.94) {
            const x = q[0], z = q[1], b0 = n;
            for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
              P.push(x + dx * pay, 0, z + dz * pay); K.push(dx * pay, dz * pay, 0, w);
              R.push(r, g, b); KR.push(kr[0], kr[1], kr[2]); T.push(serit, tekYon ? 1 : 0, 0, 0); n++;
            }
            I.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2);
          }
        }
        const bas = n;
        let adet = 0;
        if (!kapali) { const [tx, tz] = yon(0); kesit(pts[0][0] - tx * pay, pts[0][1] - tz * pay, tx, tz, -pay); adet++; }
        for (let i = 0; i < m; i++) {
          let tx, tz, olcek = 1;
          if (kapali && (i === 0 || i === m - 1)) { const a = pts[m - 2], bq = pts[1]; const l = Math.hypot(bq[0] - a[0], bq[1] - a[1]) || 1; tx = (bq[0] - a[0]) / l; tz = (bq[1] - a[1]) / l; }
          else [tx, tz] = yon(i);
          if (i > 0 && i < m - 1) {   // gönye: köşede genişlik korunur (en çok 2 kat)
            const a = pts[i - 1], q = pts[i], bq = pts[i + 1];
            const l1 = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, l2 = Math.hypot(bq[0] - q[0], bq[1] - q[1]) || 1;
            const cs = ((q[0] - a[0]) * (bq[0] - q[0]) + (q[1] - a[1]) * (bq[1] - q[1])) / (l1 * l2);
            olcek = Math.min(1.12, 1 / Math.sqrt(Math.max(0.25, (1 + cs) / 2)));

          }
          kesit(pts[i][0], pts[i][1], tx, tz, L[i], olcek); adet++;
        }
        if (!kapali) { const [tx, tz] = yon(m - 1); kesit(pts[m - 1][0] + tx * pay, pts[m - 1][1] + tz * pay, tx, tz, top + pay); adet++; }
        for (let i = 0; i < adet - 1; i++) { const a = bas + i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    }
    // döner kavşak göbeği: kapalı halkanın içi yeşil ada (kenarların altında, ayrı ağ)
    const AP = [], AR = [];
    const ada = c.set(renk('refuj', this.gece)).toArray();
    for (const y of yollar) {
      if (!y.doner) continue; const q = y.pts, m = q.length;
      if (m < 4 || q[0][0] !== q[m - 1][0] || q[0][1] !== q[m - 1][1]) continue;
      let cx = 0, cz = 0; for (let i = 0; i < m - 1; i++) { cx += q[i][0]; cz += q[i][1]; } cx /= m - 1; cz /= m - 1;
      for (let i = 0; i < m - 1; i++) { AP.push(cx, 0, cz, q[i][0], 0, q[i][1], q[i + 1][0], 0, q[i + 1][1]); for (let k = 0; k < 3; k++) AR.push(ada[0], ada[1], ada[2]); }
    }
    if (AP.length) {
      const ag = new THREE.BufferGeometry();
      ag.setAttribute('position', new THREE.Float32BufferAttribute(AP, 3)); ag.setAttribute('color', new THREE.Float32BufferAttribute(AR, 3));
      const am = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false }));
      am.renderOrder = -1; am.frustumCulled = false; this.sahne.add(am); this.meshler.push(am);
    }
    // Kavşak köşeleri (8 Ara, Serkan: "yollar köşeli olmayacak, kavşak köşeleri yuvarlak"): iki yolun buluştuğu iç köşe kaldırım
    // yayıyla doldurulur (yarıçap yol genişliğine göre 4–12 m). Önce kenar renginde biraz geniş yay, üstüne dolgu renginde yay.
    { const { kenarU, dolguU } = koseYuvarla(yollar, (y) => c.set(renk(y.dolgu || 'sokak', this.gece)).toArray(), (y) => y.kenar ? c.set(renk(y.kenar, this.gece)).toArray() : null);
      for (const [U, sira] of [[kenarU, 1.4], [dolguU, 1.5]]) {
        if (!U.P.length) continue;
        const kg = new THREE.BufferGeometry();
        kg.setAttribute('position', new THREE.Float32BufferAttribute(U.P, 3)); kg.setAttribute('color', new THREE.Float32BufferAttribute(U.R, 3));
        const km = new THREE.Mesh(kg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false }));
        km.renderOrder = sira; km.frustumCulled = false; this.sahne.add(km); this.meshler.push(km);
      } }
    if (!n) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4));
    g.setAttribute('aRenk', new THREE.Float32BufferAttribute(R, 3));
    g.setAttribute('aKenar', new THREE.Float32BufferAttribute(KR, 3));
    g.setAttribute('aTip', new THREE.Float32BufferAttribute(T, 4));
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1));
    const kenar = new THREE.Mesh(g, this.mKenar), dolgu = new THREE.Mesh(g, this.mDolgu);
    kenar.renderOrder = 0; dolgu.renderOrder = 1; kenar.frustumCulled = dolgu.frustumCulled = false;
    this.sahne.add(kenar, dolgu); this.meshler.push(kenar, dolgu);
    this.uCizgi.value.set(renk('seritCizgi', this.gece)); this.uOrta.value.set(renk('seritCizgi', this.gece));
    trafikYonu.value = cizgiKurali.solTrafik ? 1 : 0;
  }

  // Her kare: dizin değiştiyse ağı yeniden kur; merkezi kayan ya da eskiyen kademeleri yeniden çiz (karede en çok 2)
  guncelle(x, z, dizinAl, duzAl) {
    if (!ZC.acik) { this.var_.value = 0; return; }
    if (this.kirli) { this.kirli = false; this._kur(dizinAl(), duzAl ? duzAl() : []); this.surum++; }
    let cizilen = 0;
    for (const k of this.kademeler) {
      const adim = k.boy / 8, mx = Math.round(x / adim) * adim, mz = Math.round(z / adim) * adim;
      if (k.surum === this.surum && k.mx === mx && k.mz === mz) continue;
      if (cizilen >= 2) break;
      k.mx = mx; k.mz = mz; k.surum = this.surum;
      const y = k.boy / 2;
      this.kam.left = -y; this.kam.right = y; this.kam.top = y; this.kam.bottom = -y;
      this.kam.position.set(mx, 500, mz); this.kam.lookAt(mx, 0, mz); this.kam.updateProjectionMatrix(); this.kam.updateMatrixWorld();
      const r = this.renderer, eskiHedef = r.getRenderTarget(), eskiRenk = r.getClearColor(new THREE.Color()), eskiA = r.getClearAlpha(), eskiTon = r.toneMapping, eskiGolge = r.shadowMap.autoUpdate;
      r.toneMapping = THREE.NoToneMapping; r.shadowMap.autoUpdate = false;
      r.setRenderTarget(k.rt); r.setClearColor(0x000000, 0); r.clear();
      r.render(this.sahne, this.kam);
      r.setRenderTarget(eskiHedef); r.setClearColor(eskiRenk, eskiA); r.toneMapping = eskiTon; r.shadowMap.autoUpdate = eskiGolge;
      k.kutu.value.set(mx - y, mz - y, mx + y, mz + y);
      cizilen++;
    }
    this.var_.value = this.meshler.length || this.rotaMeshler.length ? 1 : 0;
  }
}

// Kavşak köşe yayı. Uçları ya da ara köşeleri aynı noktada (≤ 0,8 m) buluşan FARKLI yollar kavşaktır; her kol (kavşaktan çıkan
// yön, ~10 m ötedeki noktaya) açıya göre sıralanır, komşu iki kol arasındaki köşe (20°–160°) yuvarlanır:
//   C = iki kolun birbirine bakan kenar doğrularının kesişimi (blok köşesi), teğet noktaları C'den t = R / tan(açı/2) uzakta,
//   eklenen yüzey = C, teğet A, yay (merkez O blok içinde), teğet B.
const _ust = (a, b) => a[0] * b[1] - a[1] * b[0];
function koseYuvarla(yollar, dolguRenk, kenarRenk) {
  const kenarU = { P: [], R: [] }, dolguU = { P: [], R: [] };
  const H = 0.8, izgara = new Map(), anahtar = (x, z) => Math.round(x / H) + ',' + Math.round(z / H);
  yollar.forEach((y, yi) => { if (y.doner || y.kap || y.sinif === 'pedestrian' || y.sinif === 'track') return; const p = y.pts; for (let i = 0; i < p.length; i++) { const k = anahtar(p[i][0], p[i][1]); let l = izgara.get(k); if (!l) izgara.set(k, l = []); l.push(yi, i); } });
  const kolYonu = (p, i, adim) => { let j = i, top = 0; while (j + adim >= 0 && j + adim < p.length && top < 10) { top += Math.hypot(p[j + adim][0] - p[j][0], p[j + adim][1] - p[j][1]); j += adim; } if (j === i) return null; const dx = p[j][0] - p[i][0], dz = p[j][1] - p[i][1], l = Math.hypot(dx, dz); return l < 1 ? null : { u: [dx / l, dz / l], uzun: top }; };
  for (const liste of izgara.values()) {
    const yolSet = new Set(); for (let k = 0; k < liste.length; k += 2) yolSet.add(liste[k]);
    if (yolSet.size < 2 || liste.length > 16) continue;
    const J = yollar[liste[0]].pts[liste[1]], kollar = [];
    for (let k = 0; k < liste.length; k += 2) {
      const y = yollar[liste[k]], i = liste[k + 1];
      for (const adim of [-1, 1]) { const d = kolYonu(y.pts, i, adim); if (d) kollar.push({ y, u: d.u, uzun: d.uzun, a: Math.atan2(d.u[1], d.u[0]) }); }
    }
    if (kollar.length < 2) continue;
    kollar.sort((p, q) => p.a - q.a);
    for (let k = 0; k < kollar.length; k++) {
      const A = kollar[k], B = kollar[(k + 1) % kollar.length];
      let aci = B.a - A.a; if (aci <= 0) aci += Math.PI * 2;
      if (kollar.length === 2 && k === 1) { /* iki kolda öteki taraf da denenir */ }
      if (aci < 20 * Math.PI / 180 || aci > 160 * Math.PI / 180) continue;
      // A'nın B'ye bakan kenarı A'nın sol normali (saat tersi), B'nin A'ya bakan kenarı B'nin sağ normali
      const nA = [-A.u[1], A.u[0]], nB = [B.u[1], -B.u[0]], wA = A.y.yariGen, wB = B.y.yariGen;
      const pA = [J[0] + nA[0] * wA, J[1] + nA[1] * wA], pB = [J[0] + nB[0] * wB, J[1] + nB[1] * wB];
      const den = _ust(A.u, B.u); if (Math.abs(den) < 1e-3) continue;
      const t1 = _ust([pB[0] - pA[0], pB[1] - pA[1]], B.u) / den;
      const C = [pA[0] + A.u[0] * t1, pA[1] + A.u[1] * t1];
      const R = Math.max(4, Math.min(12, Math.min(wA, wB) * 1.3 + 2));
      let t = R / Math.tan(aci / 2);
      t = Math.min(t, Math.max(0, Math.min(A.uzun, B.uzun) * 0.7));
      if (t < 1) continue;
      const Rg = t * Math.tan(aci / 2);   // kısaltılmış t'ye uyan yarıçap
      const TA = [C[0] + A.u[0] * t, C[1] + A.u[1] * t], TB = [C[0] + B.u[0] * t, C[1] + B.u[1] * t];
      const bis = [(A.u[0] + B.u[0]), (A.u[1] + B.u[1])], bl = Math.hypot(bis[0], bis[1]) || 1;
      const dO = Rg / Math.sin(aci / 2), O = [C[0] + bis[0] / bl * dO, C[1] + bis[1] / bl * dO];
      const yay = (r) => { const a0 = Math.atan2(TA[1] - O[1], TA[0] - O[0]), a1 = Math.atan2(TB[1] - O[1], TB[0] - O[0]); let d = a1 - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; const N = Math.max(4, Math.ceil(Math.abs(d) / 0.12)), out = []; for (let i = 0; i <= N; i++) { const a = a0 + d * i / N; out.push([O[0] + Math.cos(a) * r, O[1] + Math.sin(a) * r]); } return out; };
      const dar = (A.y.yariGen <= B.y.yariGen ? A.y : B.y);
      const yuz = (U, r, renkD, uzat) => { const ark = yay(r), ca = [C[0] - bis[0] / bl * uzat, C[1] - bis[1] / bl * uzat]; for (let i = 0; i < ark.length - 1; i++) { U.P.push(ca[0], 0, ca[1], ark[i][0], 0, ark[i][1], ark[i + 1][0], 0, ark[i + 1][1]); for (let q = 0; q < 3; q++) U.R.push(renkD[0], renkD[1], renkD[2]); } };
      const kr = kenarRenk(dar); if (kr) yuz(kenarU, Math.max(0.5, Rg - BORDUR), kr, 0);
      yuz(dolguU, Rg, dolguRenk(dar), 0.3);
    }
  }
  return { kenarU, dolguU };
}
