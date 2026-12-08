#!/usr/bin/env node
// Köprü / üst geçit süreklilik dünya testi (8 Ara 2026, Serkan: "köprü üst geçit kopuk… hatasız olmalı, tüm dünyada").
// Her şehirde 3×3 z14 karo indirilir, katliYollar karo karo çalıştırılır ve ölçülür:
//  ic   : aynı karoda uç uca bağlı iki köprü parçasının tabliye yüksekliği farklı (tabliye havada kesilir)
//  sinir: karo sınırında kesilen köprünün iki karodaki yüksekliği farklı (karo dikişinde basamak)
// Çalıştır: node tools/kopru-test.mjs [ad]
import { mvtCoz } from '../src/mvt.js';
import { karoNo } from '../src/koord.js';
import { katliYollar, zincirle } from '../src/yol.js';
const SEHIR = [
  ['istanbul-zincirlikuyu', 41.0670, 29.0140], ['istanbul-mecidiyekoy', 41.0660, 28.9950], ['ankara-kizilay', 39.9200, 32.8540],
  ['izmir-konak', 38.4190, 27.1290], ['berlin', 52.5200, 13.4050], ['londra', 51.5074, -0.1278], ['paris', 48.8566, 2.3522],
  ['new-york', 40.7580, -73.9855], ['los-angeles', 34.0522, -118.2437], ['tokyo', 35.6812, 139.7671], ['moskova', 55.7558, 37.6173],
  ['dubai', 25.2048, 55.2708], ['sao-paulo', -23.5505, -46.6333], ['sidney', -33.8688, 151.2093],
];
const Z = 14, E = 4096;
const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json(); const sab = tj.tiles[0];
const sec = process.argv[2]; let kotuT = 0;
for (const [ad, la, lo] of SEHIR) {
  if (sec && !ad.includes(sec)) continue;
  const [x0, y0] = karoNo(la, lo, Z);
  const kenar = new Map(); let ic = 0, sinir = 0, kopru = 0, yuksek = 0, rampaSay = 0, rampaYok = 0;
  const ipucu = new Map(), karolar = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const x = x0 + dx, y = y0 + dy;
    const buf = new Uint8Array(await (await fetch(sab.replace('{z}', Z).replace('{x}', x).replace('{y}', y))).arrayBuffer());
    if (buf.length) karolar.push([x, y, buf]);
  }
  // uygulamadaki gibi: karolar sırayla kurulur, yeni ipucu bildiren karonun komşuları yeniden kurulur (burada: tüm karolar ikinci tur)
  for (let tur = 0; tur < 3; tur++) for (const [x, y, buf] of karolar) {
    const son = tur === 2;
    const L = mvtCoz(buf).katmanlar.get('transportation'); if (!L) continue;
    const ext = L.extent || E, o = 1 / ext;
    const donustur = (px, py) => [(x + px * o) * 40000, (y + py * o) * 40000];   // küresel ölçek (karo 40 km birimi; kıyas için yeter)
    const zincir = zincirle(L.ozellikler);
    const { kopruH, kaynak } = katliYollar(zincir, donustur, null, ipucu);
    if (!son) continue;
    // rampa: yükseltilmiş köprüye (ucuna ya da ortasına) değen köprü olmayan yol eğim kaynağı almış mı?
    {
      const P = []; for (const [k, H] of kopruH) if (H > 0) for (const c of k.geometri) for (const q of c) P.push([q, q]);
      for (const o of zincir) {
        if (o.tur !== 2 || o.ozellikler.brunnel || !['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'].includes(o.ozellikler.class)) continue;
        let deger = false;
        for (const c of o.geometri) for (const q of [c[0], c[c.length - 1]]) for (const [p0, p1] of P) {
          const dx = p1[0] - p0[0], dz = p1[1] - p0[1], l2 = dx * dx + dz * dz, t = l2 > 0 ? Math.max(0, Math.min(1, ((q[0] - p0[0]) * dx + (q[1] - p0[1]) * dz) / l2)) : 0;
          if (Math.hypot(p0[0] + dx * t - q[0], p0[1] + dz * t - q[1]) <= 1) deger = true;
        }
        if (deger) { rampaSay++; if (!kaynak.has(o)) rampaYok++; }
      }
    }
    const uclar = [];
    for (const [k, H] of kopruH) { kopru++; if (H > 0) yuksek++; for (const c of k.geometri) for (const q of [c[0], c[c.length - 1]]) uclar.push({ q, H, k }); }
    for (let i = 0; i < uclar.length; i++) for (let j = i + 1; j < uclar.length; j++) {
      const a = uclar[i], b = uclar[j]; if (a.k === b.k) continue;
      if (Math.abs(a.q[0] - b.q[0]) <= 3 && Math.abs(a.q[1] - b.q[1]) <= 3 && Math.abs(a.H - b.H) > 0.5) ic++;
    }
    for (const u of uclar) {
      const kx = u.q[0] <= 1 || u.q[0] >= ext - 1, ky = u.q[1] <= 1 || u.q[1] >= ext - 1; if (!kx && !ky) continue;
      const g = donustur(u.q[0], u.q[1]), key = Math.round(g[0] / 2) + ',' + Math.round(g[1] / 2);
      const l = kenar.get(key) || []; l.push({ H: u.H, t: x + '/' + y }); kenar.set(key, l);
    }
  }
  for (const l of kenar.values()) { const t = new Set(l.map((e) => e.t)); if (t.size < 2) continue; const hs = l.map((e) => e.H); if (Math.max(...hs) - Math.min(...hs) > 0.5) sinir++; }
  const iyi = ic === 0 && sinir === 0 && rampaYok === 0; if (!iyi) kotuT++;
  console.log(ad.padEnd(24), iyi ? 'TAMAM' : 'HATA ', `köprü ${kopru} (yüksek ${yuksek})  iç kopukluk ${ic}  karo dikişi ${sinir}  rampa ${rampaSay - rampaYok}/${rampaSay}`);
}
console.log(kotuT ? `\n${kotuT} şehir HATALI` : '\nTüm şehirler temiz');
process.exit(kotuT ? 1 : 0);
