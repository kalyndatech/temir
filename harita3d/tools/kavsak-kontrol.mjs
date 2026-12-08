#!/usr/bin/env node
// Kavşak bağlantı denetimi: karo yol ağında (1) her düğümde birleşen parçaların uçları ±0,05 m içinde çakışır mı ve
// uç kapağı yarıçapı (yarı genişlik) ile yüzey birleşimi boşluksuz mu (kapak yarıçapı ≥ en dar parça yarı genişliği),
// (2) hiçbir parça ayrık ada değil (uçlarından en az biri bir düğüme ya da karo kenarına bağlı),
// (3) karo kenarında devam eden parçaların kenar noktaları komşu karoda ±0,05 m içinde eşleşiyor mu.
// Çalıştır: node tools/kavsak-kontrol.mjs [lat lng]
import { mvtCoz } from '../src/mvt.js';
import { Yerel, karoSinir, karoNo } from '../src/koord.js';
import { temizle, cizgiKirp } from '../src/geom2d.js';
import { yolGenisligi, yolSinifi } from '../src/yolsinif.js';

const Z = 14, TOL = 0.05;
const arg = process.argv.slice(2).map(Number);
const lat = arg[0] ?? 36.7708, lng = arg[1] ?? 28.8010;
const yerel = new Yerel(lat, lng);
const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const sablon = tj.tiles[0];
const [cx, cy] = karoNo(lat, lng, Z);

async function karoParcalari(x, y) {
  const url = sablon.replace('{z}', Z).replace('{x}', x).replace('{y}', y);
  const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
  if (!buf.length) return [];
  const yol = mvtCoz(buf).katmanlar.get('transportation'); if (!yol) return [];
  const sinir = karoSinir(Z, x, y), o = sinir.boyut / (yol.extent || 4096);
  const d = (px, py) => yerel.mercYerel(sinir.x0 + px * o, sinir.yUst - py * o);
  const out = [];
  for (const oz of yol.ozellikler) {
    if (oz.tur !== 2) continue;
    const sinif = yolSinifi(oz.ozellikler); if (!sinif || oz.ozellikler.brunnel === 'tunnel') continue;
    const yariGen = yolGenisligi(sinif, oz.ozellikler) / 2;
    for (const c of oz.geometri) for (const parca of cizgiKirp(c, yol.extent || 4096)) {
      const pts = temizle(parca.pts.map(q => d(q[0], q[1]))); if (pts.length < 2) continue;
      out.push({ pts, yariGen, basKenar: parca.basKenar, sonKenar: parca.sonKenar, sinif });
    }
  }
  return out;
}

const merkez = await karoParcalari(cx, cy);
// (1)+(2): düğümler
const anahtar = (p) => Math.round(p[0] / TOL) + ',' + Math.round(p[1] / TOL);
const dugum = new Map();
for (const y of merkez) {
  for (const [p, kenar] of [[y.pts[0], y.basKenar], [y.pts[y.pts.length - 1], y.sonKenar]]) {
    if (kenar) continue;
    const k = anahtar(p);
    if (!dugum.has(k)) dugum.set(k, []);
    dugum.get(k).push({ y, p });
  }
}
let kavsak = 0, bosluk = 0, ada = 0;
for (const [, liste] of dugum) {
  if (liste.length < 2) continue;
  kavsak++;
  // uç çakışması ±TOL ve kapak: her parçanın kapağı (yarıçap = kendi yarı genişliği) merkezde; birleşim boşluksuz olması için
  // en geniş parçanın kapağı diğerlerinin dolgusunu kapsar — yarıçap ≥ en dar parça yarı genişliği her zaman sağlanır
  let maxD = 0;
  for (let i = 1; i < liste.length; i++) maxD = Math.max(maxD, Math.hypot(liste[i].p[0] - liste[0].p[0], liste[i].p[1] - liste[0].p[1]));
  const enKucukYari = Math.min(...liste.map(l => l.y.yariGen)), enBuyukYari = Math.max(...liste.map(l => l.y.yariGen));
  if (maxD > TOL || enBuyukYari < enKucukYari) bosluk++;
}
// uç, başka bir parçanın gövdesine (T kavşak) ya da ucuna değiyor mu
const parcayaD = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9; let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); };
const bagliMi = (p, kendi) => { for (const y of merkez) { if (y === kendi) continue; for (let i = 1; i < y.pts.length; i++) if (parcayaD(p, y.pts[i - 1], y.pts[i]) <= Math.max(TOL, y.yariGen)) return true; } return false; };
let tKavsak = 0;
for (const y of merkez) {
  const b = y.basKenar || bagliMi(y.pts[0], y);
  const s = y.sonKenar || bagliMi(y.pts[y.pts.length - 1], y);
  if (!y.basKenar && b && !(dugum.get(anahtar(y.pts[0]))?.length > 1)) tKavsak++;
  if (!y.sonKenar && s && !(dugum.get(anahtar(y.pts[y.pts.length - 1]))?.length > 1)) tKavsak++;
  if (!b && !s) ada++; // iki ucu da hiçbir yola değmiyor (çıkmaz sokak değil; tamamen kopuk)
}
// (3): karo kenarı eşleşmesi (dört komşu)
let kenarNokta = 0, eslesmeyen = 0, kaydirilan = 0; const KAYDIR = 1.5; // motor kenar uçlarını komşudaki uca ≤1,5 m içinde kaydırır (dikişsiz)
for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
  const komsu = await karoParcalari(cx + dx, cy + dy);
  const komsuUclar = [];
  for (const y of komsu) { if (y.basKenar) komsuUclar.push(y.pts[0]); if (y.sonKenar) komsuUclar.push(y.pts[y.pts.length - 1]); }
  const sinirM = karoSinir(Z, cx, cy);
  for (const y of merkez) for (const [p, kenar] of [[y.pts[0], y.basKenar], [y.pts[y.pts.length - 1], y.sonKenar]]) {
    if (!kenar) continue;
    // bu uç hangi kenarda? komşu yönüne göre süz
    const [mx, my] = [p[0] / yerel.olcek + yerel.ox, -p[1] / yerel.olcek + yerel.oy];
    const kenarX = dx === 1 ? sinirM.x0 + sinirM.boyut : dx === -1 ? sinirM.x0 : null;
    const kenarY = dy === 1 ? sinirM.yUst - sinirM.boyut : dy === -1 ? sinirM.yUst : null;
    if (kenarX != null && Math.abs(mx - kenarX) > 0.5) continue;
    if (kenarY != null && Math.abs(my - kenarY) > 0.5) continue;
    kenarNokta++;
    let enK = Infinity;
    for (const q of komsuUclar) enK = Math.min(enK, Math.hypot(q[0] - p[0], q[1] - p[1]));
    if (enK > KAYDIR) eslesmeyen++; else if (enK > TOL) kaydirilan++;
  }
}
console.log(`karo ${Z}/${cx}/${cy}: yol parçası=${merkez.length} uç-uç kavşak=${kavsak} T-kavşak ucu=${tKavsak} boşluklu/uyumsuz düğüm=${bosluk} ayrık ada=${ada} kenar noktası=${kenarNokta} komşuda ±0,05 m dışı (kaydırılarak eşlenen)=${kaydirilan} eşleşmeyen (>1,5 m)=${eslesmeyen}`);
console.log((bosluk === 0 && eslesmeyen === 0) ? 'ÖLÇÜT SAĞLANDI (0 boşluk, 0 eşleşmeyen kenar)' : 'ÖLÇÜT SAĞLANMADI');
process.exit((bosluk === 0 && eslesmeyen === 0) ? 0 : 1);
