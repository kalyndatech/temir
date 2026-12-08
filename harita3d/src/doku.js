// Dünya koordinatlı yordamsal dokular (Serkan 30 Kas: "orman dokusu, deniz/göl dokusu, yol dokusu"):
// UV gerekmez — vertex shader dünya xz'sini fragment'e taşır, doku dünya metresiyle örneklenir (karo dikişi yok).
//   asfalt : ince taneli gri gürültü (yol rengiyle çarpılır; beyaz yol gri-beyaz asfalt olur)
//   orman  : yeşil tonlu alanlarda ağaç tacı kümeleri (koyu/açık leke), çim/tarla alanlarında ince doku
//   su     : iki katmanlı kayan dalga deseni + güneş parıltısı (zaman uniform'u motorun karesinde ilerler)
import * as THREE from 'three';

export const dokuZaman = { value: 0 };
export const islaklik = { value: 0 };   // 0 kuru … 1 sırılsıklam (hava motoru atar): yol koyulaşır ve parlar

let _asfalt, _orman, _dalga;

function tuval(boyut, ciz) {
  const c = document.createElement('canvas'); c.width = c.height = boyut;
  const x = c.getContext('2d'); ciz(x, boyut);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
function rasgele(tohum) { let s = tohum >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// Değer gürültüsü (döşenebilir): k×k ızgara, kosinüs ara değer
function gurultuIzgara(x, n, k, r, min, max) {
  const g = []; for (let i = 0; i < k * k; i++) g.push(r());
  const img = x.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = i / n * k, v = j / n * k, i0 = Math.floor(u), j0 = Math.floor(v);
    const fu = (1 - Math.cos((u - i0) * Math.PI)) / 2, fv = (1 - Math.cos((v - j0) * Math.PI)) / 2;
    const a = g[(j0 % k) * k + (i0 % k)], b = g[(j0 % k) * k + ((i0 + 1) % k)], c = g[((j0 + 1) % k) * k + (i0 % k)], d = g[((j0 + 1) % k) * k + ((i0 + 1) % k)];
    const val = (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
    const o = (j * n + i) * 4, w = Math.round((min + (max - min) * val) * 255);
    img.data[o] = img.data[o + 1] = img.data[o + 2] = w; img.data[o + 3] = 255;
  }
  return img;
}

// asfalt taneciği gücü (0 = dümdüz boya, 0,8 = taneli); Menekşe temasında pürüzsüz (Serkan 8 Ara: "yolların kaplaması smooth olsun")
export const asfaltPuruz = { value: 0.8 };
export function asfaltDoku() {
  if (_asfalt) return _asfalt;
  _asfalt = tuval(256, (x, n) => {
    const r = rasgele(7);
    x.putImageData(gurultuIzgara(x, n, 16, r, 0.90, 1.0), 0, 0);
    // ince taneler (agrega)
    for (let i = 0; i < 2600; i++) { const v = 200 + Math.floor(r() * 55); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.floor(r() * n), Math.floor(r() * n), 1, 1); }
    // seyrek yama/onarım lekeleri
    for (let i = 0; i < 5; i++) { x.fillStyle = 'rgba(0,0,0,0.05)'; x.beginPath(); x.ellipse(r() * n, r() * n, 8 + r() * 22, 4 + r() * 10, r() * 3, 0, 7); x.fill(); }
  });
  return _asfalt;
}

export function ormanDoku() {
  if (_orman) return _orman;
  _orman = tuval(256, (x, n) => {
    const r = rasgele(31);
    x.fillStyle = 'rgb(205,205,205)'; x.fillRect(0, 0, n, n);
    // ağaç tacı kümeleri: gölgeli daireler (sarmalı çizim → döşenebilir)
    for (let i = 0; i < 420; i++) {
      const cx = r() * n, cy = r() * n, rr = 4 + r() * 9, ton = 120 + Math.floor(r() * 110);
      for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) {
        const gr = x.createRadialGradient(cx + ox - rr * 0.3, cy + oy - rr * 0.3, rr * 0.1, cx + ox, cy + oy, rr);
        gr.addColorStop(0, `rgb(${ton + 40},${ton + 40},${ton + 40})`); gr.addColorStop(1, `rgb(${ton - 60},${ton - 60},${ton - 60})`);
        x.fillStyle = gr; x.beginPath(); x.arc(cx + ox, cy + oy, rr, 0, 7); x.fill();
      }
    }
  });
  return _orman;
}

export function dalgaDoku() {
  if (_dalga) return _dalga;
  _dalga = tuval(256, (x, n) => x.putImageData(gurultuIzgara(x, n, 12, rasgele(99), 0.0, 1.0), 0, 0));
  return _dalga;
}

export const VERT_DUNYA = (sh) => {
  sh.vertexShader = 'varying vec2 vDunya;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDunya = (modelMatrix * vec4(transformed, 1.0)).xz;');
  // worldpos_vertex bazı malzemelerde koşullu; yedek: begin_vertex sonrası
  if (!sh.vertexShader.includes('vDunya = ')) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvDunya = (modelMatrix * vec4(transformed, 1.0)).xz;');
};

/** Yol malzemesine asfalt dokusu + ıslak yol (koyulaşma). Var olan onBeforeCompile korunur. */
export function yolDokusuEkle(m) {
  const onceki = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (onceki) onceki(sh, r);
    sh.uniforms.uAsfalt = { value: asfaltDoku() };
    sh.uniforms.uIslak = islaklik;
    VERT_DUNYA(sh);
    sh.fragmentShader = 'uniform sampler2D uAsfalt;\nuniform float uIslak;\nvarying vec2 vDunya;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float tane = texture2D(uAsfalt, vDunya / 6.0).r * texture2D(uAsfalt, vDunya / 41.0 + 0.37).r;
      diffuseColor.rgb *= mix(1.0, tane * 1.06, 0.85);
      diffuseColor.rgb *= 1.0 - 0.28 * uIslak;`);
  };
  m.needsUpdate = true;
  return m;
}

/** Arazi / zemin örtüsü: yeşil (orman/park) alanlarda ağaç tacı dokusu, diğerlerinde ince toprak/çim gürültüsü. */
export function zeminDokusuEkle(m) {
  const onceki = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (onceki) onceki(sh, r);
    sh.uniforms.uOrman = { value: ormanDoku() };
    sh.uniforms.uGurultu = { value: asfaltDoku() };
    VERT_DUNYA(sh);
    sh.fragmentShader = 'uniform sampler2D uOrman;\nuniform sampler2D uGurultu;\nvarying vec2 vDunya;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 c0 = diffuseColor.rgb;
      float yesil = clamp((c0.g - max(c0.r, c0.b) - 0.06) * 14.0, 0.0, 1.0);   // yalnız orman (tam) / çim (yarı); tarla ve yerleşim 0
      // orman: iki ölçekli tepe kümesi (11 m ve 47 m) — yakında iri baloncuk olmasın, kontrast ılımlı
      float tac = texture2D(uOrman, vDunya / 11.0).r * 0.55 + texture2D(uOrman, vDunya / 47.0 + 0.31).r * 0.45;
      float ince = mix(0.94, 1.03, texture2D(uGurultu, vDunya / 23.0).r);
      diffuseColor.rgb *= mix(ince, 0.80 + 0.30 * tac, yesil * 0.75);`);
  };
  m.needsUpdate = true;
  return m;
}

/** Su: iki katmanlı kayan dalga deseni, ufka doğru gök rengi, güneş parıltısı. */
export function suDokusuEkle(m) {
  const onceki = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (onceki) onceki(sh, r);
    sh.uniforms.uDalga = { value: dalgaDoku() };
    sh.uniforms.uZaman = dokuZaman;
    VERT_DUNYA(sh);
    sh.fragmentShader = 'uniform sampler2D uDalga;\nuniform float uZaman;\nvarying vec2 vDunya;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float d1 = texture2D(uDalga, vDunya / 24.0 + vec2(uZaman * 0.020, uZaman * 0.012)).r;
      float d2 = texture2D(uDalga, vDunya / 9.0 - vec2(uZaman * 0.031, -uZaman * 0.017)).r;
      float dalga = d1 * 0.6 + d2 * 0.4;
      diffuseColor.rgb *= 0.86 + 0.26 * dalga;
      diffuseColor.rgb += vec3(0.55, 0.65, 0.75) * pow(max(0.0, dalga - 0.62) * 2.6, 3.0) * 0.55;`);
  };
  m.needsUpdate = true;
  return m;
}

export function dokuAdim(dt) { dokuZaman.value += dt; }

/** Kameraya çok yakın parçaları çizme (Serkan 1 Ara: kamera yol kenarı ağacının içinden geçince ekranı yeşil koni kaplıyordu).
 *  Ağaç/çalı malzemelerine uygulanır; [uzaklik] m'den yakın parça atılır (InstancedMesh dahil — mvPosition örnek matrisini içerir). */
export function kameraYakiniGizle(m, uzaklik = 9) {
  const onceki = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    onceki?.call(m, sh, r);
    sh.vertexShader = 'varying float vKamUz;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvKamUz = length(mvPosition.xyz);');
    sh.fragmentShader = 'varying float vKamUz;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif (vKamUz < ' + uzaklik.toFixed(1) + ') discard;');
  };
  m.customProgramCacheKey = () => 'kamYakin' + uzaklik;
  return m;
}
