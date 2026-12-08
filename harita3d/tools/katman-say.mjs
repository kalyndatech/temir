// Bir karodaki MVT katmanları ve sınıf dağılımı: node tools/katman-say.mjs lat lng [z]
import { mvtCoz } from '../src/mvt.js';
import { karoNo } from '../src/koord.js';
const lat = +process.argv[2], lng = +process.argv[3], z = +(process.argv[4] || 14);
const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const [x, y] = karoNo(lat, lng, z);
const karo = mvtCoz(new Uint8Array(await (await fetch(tj.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y))).arrayBuffer()));
for (const [ad, k] of karo.katmanlar) {
  const s = {}; for (const o of k.ozellikler) { const a = (o.ozellikler.class || '-') + (o.ozellikler.subclass ? '/' + o.ozellikler.subclass : ''); s[a] = (s[a] || 0) + 1; }
  console.log(ad, k.ozellikler.length, JSON.stringify(Object.entries(s).sort((a, b) => b[1] - a[1]).slice(0, 14)));
}
