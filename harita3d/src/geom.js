// Geometri yardımcıları (three.js'e bağlı kısım): tepe renkli birleşik BufferGeometry toplayıcı, tema renk yazımı,
// çokgen üçgenleme. 2B saf yardımcılar geom2d.js'de (buradan yeniden dışa aktarılır).
import * as THREE from 'three';
import { rgb } from './renk.js';
export * from './geom2d.js';

// Rol → renk adı eşlemesi her modülde verilir; toplayıcı rolleri saklar, tema değişince renkleri yeniden yazar.
export class Toplayici {
  constructor() {
    this.poz = [];   // x,y,z
    this.rol = [];   // tepe başına rol (Uint8)
    this.ind = [];   // indeksler
    this.nrm = [];   // normaller (varsayılan yukarı)
    this.uv = [];    // isteğe bağlı doku koordinatı (tepeUV ile)
    this.yan = [];   // isteğe bağlı yana genişleme vektörü (rota şeridi; shader'da uzaklıkla genişler)
    this.n = 0;
  }
  tepe(x, y, z, rol, nx = 0, ny = 1, nz = 0) {
    this.poz.push(x, y, z);
    this.rol.push(rol);
    this.nrm.push(nx, ny, nz);
    if (this.uvHep) this.uv.push(-1, -1);   // uvHep: her tepede uv (uv'siz tepe = -1,-1; bina cephesi kat deseni)
    return this.n++;
  }
  // uv + yan vektörlü tepe (rota şeridi)
  tepeUV(x, y, z, rol, u, v, yx, yz, nx = 0, ny = 1, nz = 0) {
    const i = this.tepe(x, y, z, rol, nx, ny, nz);
    if (this.uvHep) { this.uv[i * 2] = u; this.uv[i * 2 + 1] = v; } else this.uv.push(u, v);
    this.yan.push(yx, yz);
    return i;
  }
  ucgen(a, b, c) { this.ind.push(a, b, c); }
  dortgen(a, b, c, d) { this.ind.push(a, b, c, a, c, d); }

  bosMu() { return this.n === 0; }

  // rolRenk(rol, gece) → onaltılık
  geometri(rolRenk, gece) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.poz, 3));
    g.setAttribute('rol', new THREE.Uint8BufferAttribute(this.rol, 1));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    if (this.uv.length === this.n * 2) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.yan.length === this.n * 2) g.setAttribute('yan', new THREE.Float32BufferAttribute(this.yan, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(this.n * 3), 3));
    g.setIndex(this.n > 65000 ? new THREE.Uint32BufferAttribute(this.ind, 1) : new THREE.Uint16BufferAttribute(this.ind, 1));
    renkYaz(g, rolRenk, gece);
    g.computeBoundingSphere();
    return g;
  }
}

// Geometrinin tepe renklerini rollerine göre yeniden yaz (tema değişimi)
export function renkYaz(g, rolRenk, gece) {
  const rol = g.getAttribute('rol');
  const renk = g.getAttribute('color');
  const onbellek = new Map();
  for (let i = 0; i < rol.count; i++) {
    const r = rol.getX(i);
    let c = onbellek.get(r);
    if (!c) { c = rgb(rolRenk(r, gece)); onbellek.set(r, c); }
    renk.setXYZ(i, c[0], c[1], c[2]);
  }
  renk.needsUpdate = true;
}

// Çokgen (dış + iç halkalar, [[x,z]]) → üst yüzey üçgenleri, yükseklik y
export function cokgenDoldur(top, dis, icler, y, rol) {
  const kontur = dis.map(p => new THREE.Vector2(p[0], p[1]));
  if (kontur.length > 1 && kontur[0].equals(kontur[kontur.length - 1])) kontur.pop();
  if (kontur.length < 3) return;
  const delikler = icler.map(h => {
    const v = h.map(p => new THREE.Vector2(p[0], p[1]));
    if (v.length > 1 && v[0].equals(v[v.length - 1])) v.pop();
    return v;
  }).filter(h => h.length >= 3);
  let ucgenler;
  try { ucgenler = THREE.ShapeUtils.triangulateShape(kontur, delikler); } catch { return; }
  const ilk = top.n;
  const tumu = kontur.concat(...delikler);
  for (const v of tumu) top.tepe(v.x, y, v.y, rol);
  for (const u of ucgenler) {
    // x-z düzleminde yukarı bakan yüz: (x, z) sağ el → ters sıra
    top.ucgen(ilk + u[0], ilk + u[2], ilk + u[1]);
  }
}

