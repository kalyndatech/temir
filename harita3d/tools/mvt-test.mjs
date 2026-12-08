#!/usr/bin/env node
// MVT kodlayıcı birim testi: gerçek bir OpenFreeMap karosunu indirir, katman/özellik sayılarını yazar.
// Çalıştır: node tools/mvt-test.mjs [lat] [lng] [z]
import { mvtCoz, halkaKutupla } from '../src/mvt.js';

const lat = parseFloat(process.argv[2] ?? '36.7131');
const lng = parseFloat(process.argv[3] ?? '28.7925');
const zIstek = parseInt(process.argv[4] ?? '14', 10);

function karoXY(lat, lng, z) {
  const n = 2 ** z;
  const x = Math.floor((lng + 180) / 360 * n);
  const r = lat * Math.PI / 180;
  const y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
  return [x, y];
}

async function ana() {
  // 1) TileJSON → gerçek şablon
  const tj = await (await fetch('https://tiles.openfreemap.org/planet')).json();
  const sablon = tj.tiles[0];
  const z = Math.min(zIstek, tj.maxzoom ?? 14);
  console.log('TileJSON şablon :', sablon, ' maxzoom:', tj.maxzoom);
  const [x, y] = karoXY(lat, lng, z);
  const url = sablon.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  console.log('Karo URL        :', url);

  const t0 = Date.now();
  const yanit = await fetch(url);
  if (!yanit.ok) throw new Error('HTTP ' + yanit.status);
  const buf = new Uint8Array(await yanit.arrayBuffer());
  console.log('İndirilen bayt  :', buf.length, ' süre:', Date.now() - t0, 'ms');

  // 2) Çöz
  const t1 = performance.now();
  const karo = mvtCoz(buf);
  const sure = (performance.now() - t1).toFixed(1);
  console.log('Çözme süresi    :', sure, 'ms');
  console.log('Katman sayısı   :', karo.katmanlar.size);

  let toplam = 0, basari = true;
  for (const [ad, k] of karo.katmanlar) {
    const turler = { 1: 0, 2: 0, 3: 0 };
    let halka = 0, nokta = 0;
    for (const oz of k.ozellikler) {
      turler[oz.tur] = (turler[oz.tur] || 0) + 1;
      if (oz.tur === 3) {
        const c = halkaKutupla(oz.geometri);
        halka += c.length;
        for (const p of c) for (const n of p.dis) {
          if (!Number.isFinite(n[0]) || !Number.isFinite(n[1])) basari = false;
          nokta++;
        }
      } else if (oz.tur === 2) {
        for (const l of oz.geometri) nokta += l.length;
      } else nokta += oz.geometri.length;
    }
    toplam += k.ozellikler.length;
    console.log(`  ${ad.padEnd(20)} özellik=${String(k.ozellikler.length).padStart(5)}  nokta=${turler[1]} çizgi=${turler[2]} çokgen=${turler[3]} (${halka} dış halka)  tepe=${nokta}  extent=${k.extent}`);
  }
  console.log('Toplam özellik  :', toplam);

  // 3) Örnek özellikler
  const yol = karo.katmanlar.get('transportation');
  if (yol) {
    const ornek = yol.ozellikler.find(o => o.ozellikler.class === 'primary' || o.ozellikler.class === 'trunk') ?? yol.ozellikler[0];
    console.log('Örnek yol       :', JSON.stringify(ornek.ozellikler), 'tepe:', ornek.geometri[0]?.length);
  }
  const bina = karo.katmanlar.get('building');
  if (bina) {
    const yuksekli = bina.ozellikler.filter(o => o.ozellikler.render_height != null).length;
    console.log('Bina            :', bina.ozellikler.length, 'adet;', yuksekli, 'tanesinde render_height var');
  }
  const poi = karo.katmanlar.get('poi');
  if (poi) {
    const adli = poi.ozellikler.filter(o => o.ozellikler.name).slice(0, 3).map(o => o.ozellikler.name);
    console.log('POI örnek       :', adli.join(' | '));
  }

  // 4) Tutarlılık denetimleri
  for (const [ad, k] of karo.katmanlar) {
    for (const oz of k.ozellikler) {
      for (const parca of (oz.tur === 1 ? [oz.geometri] : oz.geometri)) {
        for (const p of parca) {
          // karo tamponu: -extent/8 .. extent*9/8 makul
          if (p[0] < -k.extent || p[0] > 2 * k.extent || p[1] < -k.extent || p[1] > 2 * k.extent) {
            basari = false; console.error('Aralık dışı koordinat', ad, p);
          }
        }
      }
    }
  }
  console.log(basari && toplam > 0 ? 'SONUÇ: BAŞARILI' : 'SONUÇ: BAŞARISIZ');
  process.exit(basari && toplam > 0 ? 0 : 1);
}

ana().catch(e => { console.error('HATA:', e.message); process.exit(1); });
