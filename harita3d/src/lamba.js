// Sokak lambaları (Serkan 30 Kas "yol içindeki ışıklar"): ana yollar boyunca her 40 m'de direk + armatür;
// gece armatür parlar (bloom) ve yol üstünde sıcak ışık havuzu görünür. OSM'de lamba verisi seyrek olduğundan
// konumlar yol geometrisinden türetilir (tek yön: sağ kenar; çift yön: iki kenar dönüşümlü). Karo başına en çok 260.
import * as THREE from 'three';
import { Toplayici, renkYaz } from './geom.js';
import { renk } from './renk.js';

const ARALIK = 40, TAVAN = 260, BOY = 7.5;
let _direkM, _armM, _havuzM;
function malzemeler() {
  if (!_direkM) {
    _direkM = new THREE.MeshLambertMaterial({ vertexColors: true });
    _armM = new THREE.MeshBasicMaterial({ color: 0xDADDE4, toneMapped: false });
    _havuzM = new THREE.MeshBasicMaterial({ color: 0xFFD9A0, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  }
  return { _direkM, _armM, _havuzM };
}
export function lambaTema(gece) {
  const m = malzemeler();
  m._armM.color.setHex(gece ? 0xFFE9BF : 0xDADDE4);
  m._havuzM.opacity = gece ? 0.32 : 0;
}

export function lambaInsa(dizin, yuk, gece) {
  const direk = new Toplayici(), arm = new Toplayici(), havuz = new Toplayici();
  let adet = 0;
  for (const y of dizin) {
    if (adet >= TAVAN) break;
    if (y.tunel || !(y.sinif === 'trunk' || y.sinif === 'primary' || y.sinif === 'secondary' || y.sinif === 'tertiary' || y.sinif === 'motorway')) continue;
    const tek = y.oneway === 1 || y.oneway === -1;
    const pts = y.pts; let s = ARALIK / 2, uz = 0, sira = 0;
    for (let i = 1; i < pts.length && adet < TAVAN; i++) {
      const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (s <= uz + l && adet < TAVAN) {
        const t = (s - uz) / (l || 1);
        const cx = a[0] + (b[0] - a[0]) * t, cz = a[1] + (b[1] - a[1]) * t, cy = y.ys[i - 1] + (y.ys[i] - y.ys[i - 1]) * t;
        const ux = (b[0] - a[0]) / (l || 1), uz2 = (b[1] - a[1]) / (l || 1);
        let sx = -uz2, sz = ux;                       // çizim yönünün sağı
        if (y.oneway === -1) { sx = -sx; sz = -sz; }  // ters tek yön: gidiş yönünün sağı
        if (!tek && sira % 2 === 1) { sx = -sx; sz = -sz; }
        const px = cx + sx * (y.yariGen + 1.1), pz = cz + sz * (y.yariGen + 1.1);
        const hx = cx + sx * (y.yariGen - 1.2), hz = cz + sz * (y.yariGen - 1.2);   // armatür yolun üstünde
        // direk (ince kare prizma) + kol
        prizma(direk, px, cy - 0.1, pz, 0.09, BOY);
        cubuk(direk, px, cy + BOY, pz, hx, cy + BOY, hz, 0.06);
        // armatür
        kutu(arm, hx, cy + BOY - 0.12, hz, 0.42, 0.14, 0.2, Math.atan2(sz, sx));
        // ışık havuzu (yol üstünde elips; gece toplamalı)
        disk(havuz, hx, cy + 0.05, hz, 7.5, ux, uz2);
        s += ARALIK; adet++; sira++;
      }
      uz += l;
    }
  }
  if (!adet) return null;
  const m = malzemeler();
  const g = new THREE.Group();
  const dm = new THREE.Mesh(direk.geometri(() => renk('direk', gece), gece), m._direkM); dm.geometry.computeVertexNormals();
  dm.userData.tema = (gc) => renkYaz(dm.geometry, () => renk('direk', gc), gc);
  const am = new THREE.Mesh(arm.geometri(() => 0xFFFFFF, false), m._armM);
  const hm = new THREE.Mesh(havuz.geometri((rol) => rol === 1 ? 0xFFFFFF : 0x000000, false), m._havuzM);   // merkez parlak, kenar sönük (toplamalı: yumuşak geçiş) hm.renderOrder = 3;
  g.add(dm, am, hm);
  lambaTema(gece);
  return g;
}

function prizma(top, x, y, z, r, h) {
  const ilk = top.n;
  for (const [sx, sz] of [[-r, -r], [r, -r], [r, r], [-r, r]]) { top.tepe(x + sx, y, z + sz, 0); top.tepe(x + sx, y + h, z + sz, 0); }
  for (let i = 0; i < 4; i++) { const a = ilk + i * 2, b = ilk + ((i + 1) % 4) * 2; top.dortgen(a, b, b + 1, a + 1); }
}
function cubuk(top, x0, y0, z0, x1, y1, z1, r) {
  const ilk = top.n;
  for (const [x, y, z] of [[x0, y0, z0], [x1, y1, z1]]) { top.tepe(x, y - r, z, 0); top.tepe(x, y + r, z, 0); }
  const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = -dz / l * r, nz = dx / l * r;
  const a = top.tepe(x0 + nx, y0, z0 + nz, 0), b = top.tepe(x1 + nx, y1, z1 + nz, 0), c = top.tepe(x1 - nx, y1, z1 - nz, 0), d = top.tepe(x0 - nx, y0, z0 - nz, 0);
  top.dortgen(ilk, ilk + 2, ilk + 3, ilk + 1); top.dortgen(a, b, c, d); top.dortgen(d, c, b, a);
}
function kutu(top, cx, y0, cz, ex, ey, ez, aci) {
  const c = Math.cos(aci), s = Math.sin(aci);
  const ilk = top.n;
  for (const [sx, sz] of [[-ex, -ez], [ex, -ez], [ex, ez], [-ex, ez]]) { const x = cx + sx * c - sz * s, z = cz + sx * s + sz * c; top.tepe(x, y0, z, 0); top.tepe(x, y0 + ey, z, 0); }
  for (let i = 0; i < 4; i++) { const a = ilk + i * 2, b = ilk + ((i + 1) % 4) * 2; top.dortgen(a, b, b + 1, a + 1); top.dortgen(a + 1, b + 1, b, a); }
  top.dortgen(ilk, ilk + 2, ilk + 4, ilk + 6); top.dortgen(ilk + 6, ilk + 4, ilk + 2, ilk);   // alt yüz (aşağıdan görünür)
}
function disk(top, x, y, z, r, ux, uz) {
  // iki halka: merkez (rol 1, parlak) → orta halka (rol 1 yarı etkisi için ayrı tepe yok) → dış kenar (rol 0, siyah)
  const m = top.tepe(x, y, z, 1), n = 18, ic = top.n;
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a) * r * 0.45, s2 = Math.sin(a) * r * 0.28; top.tepe(x + ux * c - uz * s2, y, z + uz * c + ux * s2, 1); }
  const dis = top.n;
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a) * r * 1.6, s2 = Math.sin(a) * r * 0.95; top.tepe(x + ux * c - uz * s2, y, z + uz * c + ux * s2, 0); }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    top.ucgen(m, ic + j, ic + i); top.ucgen(m, ic + i, ic + j);
    top.dortgen(ic + i, ic + j, dis + j, dis + i); top.dortgen(dis + i, dis + j, ic + j, ic + i);
  }
}
