// Ek binalar (Serkan 2 Ara 2026: "haritada ne varsa binalar o şekilde, hepsi"): OSM'de girilmemiş binalar (Isparta Pirimehmet
// vb.) Overture Maps'in OSM dışı ayak izleriyle (Microsoft ML Buildings, uydu görüntüsünden; ODbL) tamamlanır.
// Sunucu: bina.kalyndatech.com/v1/12/{x}/{y} → deflate-raw "BEK1" karo yükü:
//   u32 adet | her bina: u8 yükseklik×2 (0 = bilinmiyor → GHSL), u8 köşe, u16 u0, u16 v0, (köşe−1) × (i16 du, i16 dv)
//   u,v: z12 karo içinde 0..65535 (x sağa, y aşağı); halka kapalı değil.
// Motor, z14 yakın karoyu inşa ederken üst z12 karonun binalarını alır; merkezi bu z14 karoda olan ve OSM binasıyla
// çakışmayanları OSM binası gibi (aynı bina.js yolundan) çizer.
import { halkaAlan } from './mvt.js';

// 6 Ara 2026: Cloudflare R2 kapalı (ödeme bekliyor) → istek atılmasın; R2 açılıp yükleme bitince true yapılacak
export const ekBina = { acik: false, url: 'https://bina.kalyndatech.com/v1/12/' };
const onbellek = new Map();   // "x/y" → { binalar } | Promise
const SINIR = 48;

async function coz(buf) {
  if (!buf.byteLength) return [];
  const akis = new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const d = new DataView(await new Response(akis).arrayBuffer());
  const n = d.getUint32(0, true), binalar = new Array(n);
  let o = 4;
  for (let i = 0; i < n; i++) {
    const h = d.getUint8(o) / 2, k = d.getUint8(o + 1); o += 2;
    const pts = new Float32Array(k * 2);
    let u = d.getUint16(o, true), v = d.getUint16(o + 2, true); o += 4;
    pts[0] = u / 65535; pts[1] = v / 65535;
    for (let j = 1; j < k; j++) { u += d.getInt16(o, true); v += d.getInt16(o + 2, true); o += 4; pts[j * 2] = u / 65535; pts[j * 2 + 1] = v / 65535; }
    binalar[i] = { h, pts };
  }
  return binalar;
}

/// z14 karo inşasından önce çağrılır: üst z12 karonun ek binaları indirilir (en çok 4 sn beklenir; gelmezse karo onlarsız kurulur).
export async function ekBinaHazirla(z, x, y) {
  if (!ekBina.acik || z < 13) return;
  const s = z - 12, x12 = x >> s, y12 = y >> s, a = x12 + '/' + y12;
  let e = onbellek.get(a);
  if (!e) {
    const p = (async () => {
      try {
        const r = await fetch(ekBina.url + a);
        if (r.status === 204 || r.status === 404) return { binalar: [] };
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return { binalar: await coz(await r.arrayBuffer()) };
      } catch (err) { onbellek.delete(a); console.warn('ek bina', a, err.message); return null; }
    })();
    onbellek.set(a, p);
    p.then((v) => { if (v) { onbellek.set(a, v); if (onbellek.size > SINIR) onbellek.delete(onbellek.keys().next().value); } });
    e = p;
  }
  if (e instanceof Promise) await Promise.race([e, new Promise((r) => setTimeout(r, 4000))]);
}

/// z14 karo için OSM binası gibi özellik listesi (karo piksel koordinatı, extent 4096). osm: aynı karonun OSM bina özellikleri.
export function ekBinaOzellikleri(z, x, y, osm, extent = 4096) {
  if (!ekBina.acik || z < 13) return [];
  const s = z - 12, x12 = x >> s, y12 = y >> s;
  const e = onbellek.get(x12 + '/' + y12);
  if (!e || e instanceof Promise || !e.binalar.length) return [];
  const olcek = 2 ** s, ox = x - x12 * olcek, oy = y - y12 * olcek;
  // OSM bina halkaları için kaba ızgara (64 px hücre): çakışma denetimi (halka + sınır kutusu)
  const HU = 64, izgara = new Map();
  for (const oz of osm || []) {
    if (oz.tur !== 3) continue;
    for (const h of oz.geometri) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const q of h) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
      const g = { h, x0, y0, x1, y1 };
      for (let gx = Math.floor(x0 / HU); gx <= Math.floor(x1 / HU); gx++) for (let gy = Math.floor(y0 / HU); gy <= Math.floor(y1 / HU); gy++) {
        const k = gx * 1000 + gy; let l = izgara.get(k); if (!l) izgara.set(k, l = []); l.push(g);
      }
    }
  }
  const icinde = (px, py, h) => { let ic = false; for (let i = 0, j = h.length - 1; i < h.length; j = i++) { const a = h[i], b = h[j]; if ((a[1] > py) !== (b[1] > py) && px < (b[0] - a[0]) * (py - a[1]) / (b[1] - a[1]) + a[0]) ic = !ic; } return ic; };
  const sonuc = [];
  for (const b of e.binalar) {
    const k = b.pts.length / 2;
    if (k < 3) continue;
    const halka = new Array(k + 1);
    let cx = 0, cy = 0;
    for (let i = 0; i < k; i++) {
      const px = (b.pts[i * 2] * olcek - ox) * extent, py = (b.pts[i * 2 + 1] * olcek - oy) * extent;
      halka[i] = [px, py]; cx += px; cy += py;
    }
    cx /= k; cy /= k;
    if (cx < 0 || cy < 0 || cx >= extent || cy >= extent) continue;   // merkezi bu karoda olan (komşu karo çizer)
    // OSM binasıyla çakışıyorsa çizilmez (OSM önceliklidir; Microsoft verisi OSM'deki binaları da içerir):
    // merkez/köşe bir OSM halkasının içinde ya da sınır kutuları küçüğünün %30'undan fazla örtüşüyor
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (let i = 0; i < k; i++) { const q = halka[i]; if (q[0] < bx0) bx0 = q[0]; if (q[0] > bx1) bx1 = q[0]; if (q[1] < by0) by0 = q[1]; if (q[1] > by1) by1 = q[1]; }
    const bA = Math.max(1e-6, (bx1 - bx0) * (by1 - by0));
    let cakisma = false;
    const gorulen = new Set();
    for (let gx = Math.floor(bx0 / HU); gx <= Math.floor(bx1 / HU) && !cakisma; gx++) for (let gy = Math.floor(by0 / HU); gy <= Math.floor(by1 / HU) && !cakisma; gy++) {
      for (const g of izgara.get(gx * 1000 + gy) || []) {
        if (gorulen.has(g)) continue; gorulen.add(g);
        const ox0 = Math.max(bx0, g.x0), oy0 = Math.max(by0, g.y0), ox1 = Math.min(bx1, g.x1), oy1 = Math.min(by1, g.y1);
        if (ox1 <= ox0 || oy1 <= oy0) continue;
        const ort = (ox1 - ox0) * (oy1 - oy0), gA = Math.max(1e-6, (g.x1 - g.x0) * (g.y1 - g.y0));
        if (ort > 0.3 * Math.min(bA, gA) || icinde(cx, cy, g.h) || icinde(halka[0][0], halka[0][1], g.h)) { cakisma = true; break; }
      }
    }
    if (cakisma) continue;
    halka[k] = halka[0];
    if (halkaAlan(halka) < 0) halka.reverse();   // dış halka yönü MVT ile aynı
    sonuc.push({ tur: 3, ozellikler: b.h > 0 ? { render_height: b.h } : {}, geometri: [halka], ek: true });
  }
  return sonuc;
}
