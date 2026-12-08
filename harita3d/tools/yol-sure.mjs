// Yol inşa adım süreleri (hangi adım kareyi donduruyor): node tools/yol-sure.mjs [lat lng zoom seviye]
import { mvtCoz } from '../src/mvt.js';
import { Yerel, karoSinir, karoNo } from '../src/koord.js';
const lat = +(process.argv[2] || 37.8330), lng = +(process.argv[3] || 30.5250), z = +(process.argv[4] || 12), seviye = process.argv[5] || 'orta';
globalThis.document = { createElement: () => ({ getContext: () => null }) };
const { yolInsaAdim } = await import('../src/yol.js');
const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const [x, y] = karoNo(lat, lng, z);
const ham = new Uint8Array(await (await fetch(tj.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y))).arrayBuffer());
const karo = mvtCoz(ham); const yol = karo.katmanlar.get('transportation');
const yerel = new Yerel(lat, lng), sinir = karoSinir(z, x, y), o = sinir.boyut / (yol.extent || 4096);
const don = (px, py) => yerel.mercYerel(sinir.x0 + px * o, sinir.yUst - py * o);
const g = yolInsaAdim(yol.ozellikler, don, yol.extent || 4096, (a, b) => 1000 + Math.sin(a / 300) * 20, false, seviye, [], null);
let t = performance.now(), i = 0, r; const uzun = [];
while (!(r = g.next()).done) { const s = performance.now() - t; if (s > 30) uzun.push([i, Math.round(s)]); i++; t = performance.now(); }
uzun.push(['son', Math.round(performance.now() - t)]);
console.log(z + '/' + x + '/' + y, seviye, 'özellik', yol.ozellikler.length, 'adım', i, '30 ms üstü adımlar [no, ms]:', JSON.stringify(uzun));
