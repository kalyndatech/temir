#!/usr/bin/env node
// Bölünmüş yol ölçümü: karodaki tek yönlü (oneway) ana yolların karşıt yönlü eşleri arasındaki iç kenar boşluğu (m).
import { mvtCoz } from '../src/mvt.js';
import { Yerel, karoSinir, karoNo } from '../src/koord.js';
import { yolGenisligi, yolSinifi } from '../src/yolsinif.js';
const Z = 14;
const [lat, lng] = process.argv.length > 3 ? [+process.argv[2], +process.argv[3]] : [36.7690, 28.8000];
const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const [x, y] = karoNo(lat, lng, Z);
const buf = new Uint8Array(await (await fetch(tj.tiles[0].replace('{z}', Z).replace('{x}', x).replace('{y}', y))).arrayBuffer());
const karo = mvtCoz(buf);
const yerel = new Yerel(lat, lng), sinir = karoSinir(Z, x, y);
const yol = karo.katmanlar.get('transportation');
const o = sinir.boyut / (yol.extent || 4096);
const don = (px, py) => yerel.mercYerel(sinir.x0 + px * o, sinir.yUst - py * o);
const tek = [];
for (const oz of yol.ozellikler) {
  if (oz.tur !== 2) continue; const p = oz.ozellikler; const s = yolSinifi(p);
  if (!(p.oneway === 1 || p.oneway === -1) || !s || s === 'service' || s === 'path') continue;
  for (const c of oz.geometri) tek.push({ p, s, yg: yolGenisligi(s, p) / 2, pts: c.map(q => don(q[0], q[1])) });
}
console.log('tek yönlü parça', tek.length);
const enYakin = (pts, X, Zz) => { let e = Infinity, pr = null; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1; let t = ((X - a[0]) * dx + (Zz - a[1]) * dz) / L; t = Math.max(0, Math.min(1, t)); const px = a[0] + dx * t, pz = a[1] + dz * t; const d = Math.hypot(X - px, Zz - pz); if (d < e) { e = d; pr = [dx, dz]; } } return { d: e, yon: pr }; };
const ciftler = new Map();
for (let i = 0; i < tek.length; i++) for (let j = 0; j < tek.length; j++) { if (i === j) continue; const A = tek[i], B = tek[j];
  for (let k = 1; k < A.pts.length; k++) { const a0 = A.pts[k - 1], a1 = A.pts[k]; const m = [(a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2]; const r = enYakin(B.pts, m[0], m[1]); if (r.d > 80) continue;
    const dx = a1[0] - a0[0], dz = a1[1] - a0[1]; const cos = (dx * r.yon[0] + dz * r.yon[1]) / ((Math.hypot(dx, dz) || 1) * (Math.hypot(...r.yon) || 1)); if (cos > -0.85) continue;
    const ic = r.d - A.yg - B.yg; const key = `${A.s}:${A.p.name || A.p.ref || '-'} ↔ ${B.s}:${B.p.name || B.p.ref || '-'}`; const l = ciftler.get(key) || []; l.push(ic); ciftler.set(key, l); } }
for (const [k, l] of ciftler) { l.sort((a, b) => a - b); console.log(k, 'n', l.length, 'iç boşluk min/medyan/max', l[0].toFixed(1), l[l.length >> 1].toFixed(1), l[l.length - 1].toFixed(1)); }
