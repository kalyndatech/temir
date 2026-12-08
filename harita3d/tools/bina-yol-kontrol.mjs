#!/usr/bin/env node
// Teslim ölçütü denetimi: karoyu indir → yol yüzeyleri (şerit genişliği + bordür) ∩ bina ayak izi sayısı.
// Kaynakta örtüşen binalar motorla aynı binakirp.js ile kırpılır; kırpma SONRASI çakışma 0 olmalı.
// Çalıştır: node tools/bina-yol-kontrol.mjs [lat lng ...]  (varsayılan: Dalaman merkez, D555, döner kavşak + 3 rastgele)
import { mvtCoz, halkaKutupla } from '../src/mvt.js';
import { Yerel, karoSinir, karoNo } from '../src/koord.js';
import { temizle, halkaKirp, cizgiKirp, kenarBol } from '../src/geom2d.js';
import { yolGenisligi, yolSinifi } from '../src/yolsinif.js';
import { yolCakismasi, yollaKirp } from '../src/binakirp.js';

const Z = 14;
const varsayilan = [[36.7708, 28.8010, 'Dalaman merkez'], [36.7690, 28.8060, 'D555 bölünmüş yol'], [36.7668, 28.7997, 'döner kavşak']];
for (let i = 0; i < 3; i++) varsayilan.push([36.70 + Math.random() * 0.12, 28.75 + Math.random() * 0.12, 'rastgele ' + (i + 1)]);
const arg = process.argv.slice(2).map(Number);
const noktalar = arg.length >= 2 ? [[arg[0], arg[1], 'verilen']] : varsayilan;

const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const sablon = tj.tiles[0];
let toplamOnce = 0, toplamSonra = 0, toplamBina = 0;
for (const [lat, lng, ad] of noktalar) {
  const [x, y] = karoNo(lat, lng, Z);
  const url = sablon.replace('{z}', Z).replace('{x}', x).replace('{y}', y);
  const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
  if (!buf.length) { console.log(`${ad}: boş karo`); continue; }
  const karo = mvtCoz(buf);
  const yerel = new Yerel(lat, lng);
  const sinir = karoSinir(Z, x, y);
  const don = (k) => { const o = sinir.boyut / (k?.extent || 4096); return (px, py) => yerel.mercYerel(sinir.x0 + px * o, sinir.yUst - py * o); };
  const yol = karo.katmanlar.get('transportation'), bina = karo.katmanlar.get('building');
  const dizin = [];
  if (yol) {
    const d = don(yol);
    for (const oz of yol.ozellikler) {
      if (oz.tur !== 2) continue;
      const sinif = yolSinifi(oz.ozellikler); if (!sinif) continue;
      const yariGen = yolGenisligi(sinif, oz.ozellikler) / 2;
      for (const c of oz.geometri) for (const parca of cizgiKirp(c, yol.extent)) {
        const ham = temizle(parca.pts.map(q => d(q[0], q[1])));
        if (ham.length >= 2) dizin.push({ pts: ham, ham, yariGen, tunel: oz.ozellikler.brunnel === 'tunnel' });
      }
    }
  }
  let once = 0, sonra = 0, adet = 0, atlanan = 0;
  if (bina) {
    const d = don(bina);
    for (const oz of bina.ozellikler) {
      if (oz.tur !== 3) continue;
      for (const c of halkaKutupla(oz.geometri)) {
        const disK = halkaKirp(c.dis, bina.extent); if (disK.length < 4) continue;
        const dis = temizle(disK.map(q => d(q[0], q[1]))); if (dis.length < 4) continue;
        adet++;
        if (yolCakismasi(dis, dizin)) once++;
        const k = yollaKirp(dis, dizin);
        if (!k.length) { atlanan++; continue; }
        if (yolCakismasi(k, dizin)) sonra++;
      }
    }
  }
  toplamOnce += once; toplamSonra += sonra; toplamBina += adet;
  console.log(`${ad.padEnd(20)} karo ${Z}/${x}/${y}: bina=${adet} yol parçası=${dizin.length}  kaynakta çakışan=${once}  kırpma sonrası çakışan=${sonra}  (tamamı yol üstünde, atlanan=${atlanan})`);
}
console.log(`TOPLAM: bina=${toplamBina} kaynakta çakışan=${toplamOnce} kırpma sonrası çakışan=${toplamSonra} → ${toplamSonra === 0 ? 'ÖLÇÜT SAĞLANDI (0)' : 'ÖLÇÜT SAĞLANMADI'}`);
process.exit(toplamSonra === 0 ? 0 : 1);
