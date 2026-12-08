// Bir z14 karodaki kapalı küçük yol halkaları (döner kavşak adayı): merkez lat/lng, çap, nokta sayısı, daireden sapma
import { mvtCoz } from '../src/mvt.js';
import { karoNo, karoSinir } from '../src/koord.js';
const lat = +process.argv[2], lng = +process.argv[3], z = 14;
const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const [x0, y0] = karoNo(lat, lng, z);
for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
  const x = x0 + dx, y = y0 + dy;
  const karo = mvtCoz(new Uint8Array(await (await fetch(tj.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y))).arrayBuffer()));
  const yol = karo.katmanlar.get('transportation'); if (!yol) continue;
  const n = 2 ** z, E = yol.extent || 4096;
  const ll = (px, py) => { const X = (x + px / E) / n, Y = (y + py / E) / n; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) * 180 / Math.PI, X * 360 - 180]; };
  for (const o of yol.ozellikler) for (const c of o.geometri || []) {
    if (o.tur !== 2 || c.length < 5) continue;
    if (c[0][0] !== c[c.length - 1][0] || c[0][1] !== c[c.length - 1][1]) continue;
    let cx = 0, cy = 0; for (const q of c.slice(0, -1)) { cx += q[0]; cy += q[1]; } cx /= c.length - 1; cy /= c.length - 1;
    const m = 40075016 * Math.cos(lat * Math.PI / 180) / n / E;
    const rs = c.slice(0, -1).map(q => Math.hypot(q[0] - cx, q[1] - cy) * m), r = rs.reduce((a, b) => a + b, 0) / rs.length;
    const sap = Math.sqrt(rs.reduce((a, b) => a + (b - r) ** 2, 0) / rs.length) / r;
    if (r > 60) continue;
    const [la, lo] = ll(cx, cy);
    console.log(la.toFixed(5) + ',' + lo.toFixed(5), o.ozellikler.class, 'r=' + r.toFixed(1), 'nokta=' + (c.length - 1), 'sapma=' + sap.toFixed(2));
  }
}
