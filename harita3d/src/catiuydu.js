// Çatı tipi uydu fotoğrafından (Serkan 6 Ara 2026: "binanın çatı olduğunu nereden biliyorsun" → tahmin yerine gerçek görüntü).
// Karo verisinde çatı tipi yok. Her z14 yakın karo kurulmadan önce aynı alanın uydu görüntüsü (z16, 4×4 karo → 1024² tuval,
// ≈ 2,4 m/piksel) indirilir; bina kurulurken çatısının ortasından ve çevresinden pikseller örneklenir:
// kırmızı-turuncu baskınsa kiremit (eğimli) çatı, değilse düz çatı. Görüntü gelmezse çatı kararı verilmez (null) →
// bina.js yalnız 1–2 katlı evlere eğimli çatı koyar. Sunucu gerekmez; görüntü kaynağı arazi.uyduUrl ile aynıdır.
export const catiUydu = { acik: true, url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}' };
const onbellek = new Map();   // "z/x/y" → { veri: Uint8ClampedArray, boy } | Promise | null
const BOY = 1024, ALT = 2;    // z+2: 4×4 karo

function resim(url) {
  return new Promise((coz) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => coz(im); im.onerror = () => coz(null); im.src = url; });
}

/** z14 karo için uydu tuvalini hazırla (en çok 3,5 sn beklenir; gelmezse o karoda çatı kararı verilmez). */
export async function catiUyduHazirla(z, x, y) {
  if (!catiUydu.acik || typeof document === 'undefined') return;
  const a = z + '/' + x + '/' + y;
  let e = onbellek.get(a);
  if (e === undefined) {
    const p = (async () => {
      try {
        const n = 2 ** ALT, pk = BOY / n;
        const tuval = document.createElement('canvas'); tuval.width = tuval.height = BOY;
        const ctx = tuval.getContext('2d', { willReadFrequently: true });
        const isler = [];
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
          isler.push(resim(catiUydu.url.replace('{z}', z + ALT).replace('{x}', x * n + i).replace('{y}', y * n + j)).then((im) => { if (im) ctx.drawImage(im, i * pk, j * pk, pk, pk); return !!im; }));
        const s = await Promise.all(isler);
        if (s.filter(Boolean).length < n * n * 0.75) return null;
        return { veri: ctx.getImageData(0, 0, BOY, BOY).data, boy: BOY };
      } catch { return null; }
    })();
    onbellek.set(a, p);
    p.then((v) => { onbellek.set(a, v); if (onbellek.size > 40) onbellek.delete(onbellek.keys().next().value); });
    e = p;
  }
  if (e instanceof Promise) await Promise.race([e, new Promise((r) => setTimeout(r, 3500))]);
}

/**
 * Binanın çatı rengi: halka karo pikselinde (0…extent). Dönüş { kiremit: boolean, r, g, b } ya da null (görüntü yok).
 * Örnekler: ağırlık merkezi + merkez ile her köşenin ortası (çatının iç kısmı; kenar pikselleri yola/gölgeye karışmasın).
 */
export function catiRengi(z, x, y, halka, extent = 4096) {
  const e = onbellek.get(z + '/' + x + '/' + y);
  if (!e || e instanceof Promise) return null;
  const n = halka.length - 1; if (n < 3) return null;
  let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += halka[i][0]; cy += halka[i][1]; } cx /= n; cy /= n;
  const o = e.boy / extent;
  let r = 0, g = 0, b = 0, adet = 0, kirmizi = 0;
  const ornek = (px, py) => {
    const ix = Math.round(px * o), iy = Math.round(py * o);
    if (ix < 0 || iy < 0 || ix >= e.boy || iy >= e.boy) return;
    const k = (iy * e.boy + ix) * 4, R = e.veri[k], G = e.veri[k + 1], B = e.veri[k + 2];
    r += R; g += G; b += B; adet++;
    // kiremit pikseli: kırmızı belirgin baskın, yeterince doygun, çok koyu (gölge) ya da çok açık (beton) değil
    if (R > 60 && R < 250 && R > G * 1.08 && R > B * 1.18 && R - B > 16) kirmizi++;
  };
  ornek(cx, cy);
  for (let i = 0; i < n; i++) { ornek(cx + (halka[i][0] - cx) * 0.5, cy + (halka[i][1] - cy) * 0.5); ornek(cx + (halka[i][0] - cx) * 0.25, cy + (halka[i][1] - cy) * 0.25); }
  if (adet < 3) return null;
  return { kiremit: kirmizi / adet >= 0.30, oran: kirmizi / adet, r: r / adet, g: g / adet, b: b / adet };
}
