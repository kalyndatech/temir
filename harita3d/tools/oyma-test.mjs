// Arazi yol koridoru oyma testi (sentetik yamaç): yol üstünde toprak kalmamalı
import { Arazi } from '../src/arazi.js';
import { Yerel, karoSinir, karoNo } from '../src/koord.js';
const lat = 37.8797, lng = 30.4761;
const yerel = new Yerel(lat, lng);
const sahne = { add() {} };
const a = new Arazi(sahne, yerel, false);
const [tx, ty] = karoNo(lat, lng, 13);
const N = 129, yuk = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) yuk[j * N + i] = 1000 + i * 9 + Math.sin(j / 5) * 6;   // doğuya %30 yamaç
const k = { x: tx, y: ty, yuk, ...karoSinir(13, tx, ty), rol: new Uint8Array(N * N) };
k.mesh = a._mesh(k); a.karolar.set(tx + '/' + ty, k);
// kuzey-güney yol (yamaca dik değil, boyunca) + çapraz yol; zemin profili merkez hattından
const yol = (pts, yari) => ({ pts, zy: pts.map(p => a.yukseklik(p[0], p[1])), yariGen: yari, sinif: 'primary' });
const P1 = []; for (let z = -900; z <= 900; z += 20) P1.push([30 * Math.sin(z / 200), z]);
const P2 = []; for (let x = -900; x <= 900; x += 20) P2.push([x, 150 + x * 0.3]);
const d = [yol(P1, 6), yol(P2, 4)];
for (const _ of a.yolaOturtAdim('14/1/1', d));
let enKotu = 0, aracFark = 0;
for (const y of d) for (let i = 1; i < y.pts.length; i++) {
  const p = y.pts[i - 1], q = y.pts[i];
  for (let t = 0; t <= 1; t += 0.1) for (let s = -1; s <= 1; s += 0.25) {
    const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l;
    const x = p[0] + dx * t + nx * s * y.yariGen, z = p[1] + dz * t + nz * s * y.yariGen;
    { const [ttx, tty] = yerel.karo(x, z, 13); if (ttx !== tx || tty !== ty) continue; }
    const yol = y.zy[i - 1] + (y.zy[i] - y.zy[i - 1]) * t + 0.10;
    const f = a.yukseklik(x, z) - yol; if (f > enKotu) { enKotu = f; globalThis.yer = [y.yariGen, x.toFixed(0), z.toFixed(0), s]; }
    if (s === 0) { const f2 = Math.abs(a.yukseklik(x, z) - (yol - 0.10)); if (f2 > aracFark) { aracFark = f2; globalThis.yer2 = [y.yariGen, x.toFixed(0), z.toFixed(0), i, y.pts.length, a.yukseklik(x,z).toFixed(1), yol.toFixed(1)]; } }
  }
}
console.log(globalThis.yer, globalThis.yer2, yerel.karo(0,0,13), tx, ty, 'yol yüzeyinin üstüne çıkan en fazla toprak (m):', enKotu.toFixed(3), '| merkezde araç yüksekliği sapması (m):', aracFark.toFixed(2));
{
  const x = 782, z = 385, ol = yerel.olcek;
  const u = ((x / ol + yerel.ox) - k.x0) / k.boyut * (N - 1), v = (k.yUst - (-z / ol + yerel.oy)) / k.boyut * (N - 1);
  const i = Math.floor(u), j = Math.floor(v);
  console.log('u v', u.toFixed(2), v.toFixed(2));
  for (let jj = j - 1; jj <= j + 2; jj++) console.log([i - 1, i, i + 1, i + 2].map(ii => (k.yuk[jj * N + ii] - 1000).toFixed(1) + '/' + (1000 + ii * 9 + Math.sin(jj / 5) * 6 - 1000).toFixed(0)).join('  '));
}
{
  const o2 = 59 * N + 90; const ol = yerel.olcek;
  const x = (k.x0 + 90 * k.boyut / (N - 1) - yerel.ox) * ol, z = -((k.yUst - 59 * k.boyut / (N - 1)) - yerel.oy) * ol;
  console.log('tepe', x.toFixed(1), z.toFixed(1), 'şimdi', (k.yuk[o2]-1000).toFixed(1));
  const p = a.oturtmalar.get('14/1/1').p;
  for (let s = 0; s < p.length; s += 7) { const ax=p[s],az=p[s+1],ha=p[s+2],bx=p[s+3],bz=p[s+4],hb=p[s+5]; const dx=bx-ax,dz=bz-az,l2=dx*dx+dz*dz; const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/l2)); const d=Math.hypot(x-ax-dx*t,z-az-dz*t); if (d<60) console.log('seg', ax.toFixed(0), az.toFixed(0), bx.toFixed(0), bz.toFixed(0), (ha-1000).toFixed(1), (hb-1000).toFixed(1), 'd', d.toFixed(1), 't', t.toFixed(2)); }
}
{ const ol = yerel.olcek; for (const [x,z] of [[-899,-124],[-900,-120]]) console.log('u', (((x / ol + yerel.ox) - k.x0) / k.boyut * (N - 1)).toFixed(2), 'v', ((k.yUst - (-z / ol + yerel.oy)) / k.boyut * (N - 1)).toFixed(2)); }
