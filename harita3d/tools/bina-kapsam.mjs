// Bina kapsamı: z14 karoda kaç bina var, kaçının gerçek yüksekliği (OSM height / building:levels) var
import { mvtCoz } from '../src/mvt.js';
const yerler = [['Dalaman', 36.7708, 28.8010], ['Isparta merkez', 37.7640, 30.5520], ['İzmir Bornova', 38.4620, 27.2160], ['İstanbul Şişli', 41.0600, 28.9870], ['Berlin Mitte', 52.5200, 13.4050]];
const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
for (const [ad, lat, lng] of yerler) {
  const n = 2 ** 14, x = Math.floor((lng + 180) / 360 * n), r = lat * Math.PI / 180, y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
  const ham = new Uint8Array(await (await fetch(tj.tiles[0].replace('{z}', 14).replace('{x}', x).replace('{y}', y))).arrayBuffer());
  const b = mvtCoz(ham).katmanlar.get('building');
  const oz = b ? b.ozellikler : [];
  const sayac = new Map();
  // OpenFreeMap aynı özellikli binaları tek çoklu çokgende birleştirir → bina = dış halka (saat yönü / pozitif alan)
  const alan = (h) => { let a = 0; for (let i = 0, j = h.length - 1; i < h.length; j = i++) a += (h[j][0] - h[i][0]) * (h[j][1] + h[i][1]); return a; };
  let top = 0;
  for (const o of oz) { const dis = o.geometri.filter(h => alan(h) > 0).length; top += dis; const h = o.ozellikler.render_height; sayac.set(h, (sayac.get(h) || 0) + dis); }
  const sirali = [...sayac.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`${ad}: ${top} bina; yükseklik dağılımı (m:adet) ${sirali.slice(0, 6).map(([h, c]) => h + ':' + c).join('  ')}`);
}
