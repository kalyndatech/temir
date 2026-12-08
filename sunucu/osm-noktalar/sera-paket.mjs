// ham/nesne-sera.json (OSM building=greenhouse merkezleri, Türkiye) → harita3d/veri/sera.bin.gz
// 'SER1', karo sayısı u32; z13 karo: tx u16, ty u16, adet u32; kayıt: px u16, py u16 (karo içi)
import { readFileSync, writeFileSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
const el = JSON.parse(readFileSync('ham/nesne-sera.json', 'utf8')).elements;
const Z = 13, N = 1 << Z, grup = new Map(); let say = 0;
for (const e of el) {
  const lat = e.center?.lat ?? e.lat, lon = e.center?.lon ?? e.lon; if (!Number.isFinite(lat)) continue; say++;
  const r = lat * Math.PI / 180, fx = (lon + 180) / 360 * N, fy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * N;
  const tx = Math.floor(fx), ty = Math.floor(fy), a = tx * 65536 + ty;
  let l = grup.get(a); if (!l) grup.set(a, l = []);
  l.push([Math.min(65535, Math.round((fx - tx) * 65536)), Math.min(65535, Math.round((fy - ty) * 65536))]);
}
let boyut = 8; for (const l of grup.values()) boyut += 8 + l.length * 4;
const buf = Buffer.alloc(boyut); buf.write('SER1', 0, 'latin1'); buf.writeUInt32LE(grup.size, 4);
let o = 8;
for (const [a, l] of [...grup.entries()].sort((p, q) => p[0] - q[0])) {
  l.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  buf.writeUInt16LE(Math.floor(a / 65536), o); buf.writeUInt16LE(a % 65536, o + 2); buf.writeUInt32LE(l.length, o + 4); o += 8;
  for (const k of l) { buf.writeUInt16LE(k[0], o); buf.writeUInt16LE(k[1], o + 2); o += 4; }
}
const gz = gzipSync(buf, { level: 9 });
writeFileSync('../../harita3d/veri/sera.bin.gz', gz);
console.log('sera', say, 'karo', grup.size, 'gz KB', Math.round(gz.length / 1024));
