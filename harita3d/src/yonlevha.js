// Yol ayrımı yön levhaları (Serkan 2 Ara 2026: "yol ayrımları nereye gidiyor, hangi köye, hangi yerleşime — levhası yok").
// OSM'de `destination` etiketi çoğu kavşakta yok; burada levha HARİTADAN TÜRETİLİR: kavşaktan çıkan her kol, yol ağı üzerinde
// (en düz devam izlenerek, en çok 10 km) takip edilir ve yol üzerindeki ilk yerleşimin (şehir/ilçe/köy/mezra; ana kollarda
// mahalle) adı o kolun girişine levha olarak konur. Bu gerçek levhanın yeri/metni değildir; yolun gerçekten gittiği yerdir.
// Yalnız araca ≤ 1,6 km kavşaklar; en çok 36 levha. Çizim nesne.js yonTabelasi (ok yukarı = "bu yoldan").
import * as THREE from 'three';
import { Toplayici, renkYaz } from './geom.js';
import * as NS from './nesne.js';

const SINIF_OK = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'track']);
const ANA = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);   // bu kollarda mahalle adı da hedef olur
const YER_HER = new Set(['city', 'town', 'village', 'hamlet']);

export class YonLevhalari {
  constructor(sahne, gece) {
    this.grup = new THREE.Group(); sahne.add(this.grup);
    this.gece = !!gece; this.meshler = [];
    this.malzeme = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.sonX = null; this.sonZ = null; this.sonT = 0; this.kirli = true;
  }
  tema(gece) { this.gece = !!gece; for (const m of this.meshler) if (m.userData.rolRenk) renkYaz(m.geometry, NS.N_RENK, this.gece); }
  kirlet() { this.kirli = true; }
  _sil() { for (const m of this.meshler) { this.grup.remove(m); if (m.geometry && !m.isSprite) m.geometry.dispose(); if (m.userData.levha) m.material.dispose(); } this.meshler = []; }

  // Her GPS güncellemesinde çağrılır; gerektiğinde (yol karoları değişti ya da araç 400 m ilerledi, en sık 3 sn'de bir) yeniden kurar
  guncelle(x, z, dizinAl, yerler, yuk) {
    const t = performance.now();
    const gitti = this.sonX == null || Math.hypot(x - this.sonX, z - this.sonZ) > 400;
    if ((!this.kirli && !gitti) || t - this.sonT < 3000) return;
    this.sonT = t; this.sonX = x; this.sonZ = z; this.kirli = false;
    try { this._kur(x, z, dizinAl(), yerler, yuk); } catch (e) { console.warn('yön levhası', e); }
  }

  _kur(ax, az, tum, yerler, yuk) {
    this._sil();
    const yollar = tum.filter(d => SINIF_OK.has(d.sinif) && !d.hayalet && !d.tunel && d.pts.length >= 2);
    if (!yollar.length || !yerler.length) return;
    // uç düğümleri (2,5 m ızgara) ve yol parçası ızgarası (60 m) — kavşak ve devam araması
    const dk = (p) => Math.round(p[0] / 2.5) + ',' + Math.round(p[1] / 2.5);
    const uclar = new Map();
    const ucEkle = (d, bas) => { const p = bas ? d.pts[0] : d.pts[d.pts.length - 1]; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = (Math.round(p[0] / 2.5) + i) + ',' + (Math.round(p[1] / 2.5) + j); let l = uclar.get(a); if (!l) uclar.set(a, l = []); l.push({ d, bas }); } };
    for (const d of yollar) { ucEkle(d, true); ucEkle(d, false); }
    const H = 60, hucre = new Map();
    for (const d of yollar) for (let i = 1; i < d.pts.length; i++) { const a = d.pts[i - 1], b = d.pts[i]; const k = Math.floor((a[0] + b[0]) / 2 / H) * 100003 + Math.floor((a[1] + b[1]) / 2 / H); let l = hucre.get(k); if (!l) hucre.set(k, l = []); l.push([d, a, b]); }
    // nokta bir yolun yüzeyinde mi (kenar + 1,2 m) ya da döner kavşak halkasının içinde mi
    const halkalar = tum.filter((y) => y.doner && y.pts?.length > 3);
    const yolUstunde = (x, z) => {
      const cx = Math.floor(x / H), cz = Math.floor(z / H);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [d, a, b] of hucre.get((cx + i) * 100003 + (cz + j)) || []) {
        const vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / l2));
        if (Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t) < (d.yariGen || 3) + 1.2) return true;
      }
      for (const h of halkalar) {
        let ic = false; const q = h.pts;
        for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > z) !== (q[j][1] > z) && x < (q[j][0] - q[i][0]) * (z - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) ic = !ic;
        if (ic) return true;
      }
      return false;
    };
    const degen = (p, haric) => {   // p noktasına (≤ 3 m) değen başka yollar
      const out = new Set(), cx = Math.floor(p[0] / H), cz = Math.floor(p[1] / H);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [d, a, b] of hucre.get((cx + i) * 100003 + (cz + j)) || []) {
        if (d === haric || out.has(d)) continue;
        const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
        if (Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]) < 3) out.add(d);
      }
      return out;
    };
    const yon = (d, bas) => { const n = d.pts.length, a = bas ? d.pts[0] : d.pts[n - 1], b = bas ? d.pts[Math.min(n - 1, 2)] : d.pts[Math.max(0, n - 3)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };   // uçtan içeri doğru
    // yerleşim ızgarası (400 m)
    const Y = 600, yerH = new Map();
    for (const e of yerler) { const k = Math.floor(e.x / Y) * 100003 + Math.floor(e.z / Y); let l = yerH.get(k); if (!l) yerH.set(k, l = []); l.push(e); }
    const yerBul = (p, ana, kacin) => {
      let en = null, ed = 600;
      const cx = Math.floor(p[0] / Y), cz = Math.floor(p[1] / Y);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of yerH.get((cx + i) * 100003 + (cz + j)) || []) {
        const tur = e.veri?.tur; if (!(YER_HER.has(tur) || (ana && (tur === 'suburb' || tur === 'quarter')))) continue;
        if (kacin && kacin.has(e.veri.ad)) continue;
        const d = Math.hypot(e.x - p[0], e.z - p[1]); if (d < ed) { ed = d; en = e; }
      }
      return en;
    };
    // kolu izle: d yolunun `bas` ucundan içeri; yol sonunda en düz devam (≤ 45°); ilk yerleşim
    const izle = (d0, bas0, kacin) => {
      let d = d0, bas = bas0, toplam = 0; const gorulen = new Set([d0]); const ana = ANA.has(d0.sinif);
      for (let adim = 0; adim < 90 && toplam < 10000; adim++) {
        const n = d.pts.length; let birikim = 0;
        for (let k = 1; k < n; k++) {
          const a = bas ? d.pts[k - 1] : d.pts[n - k], b = bas ? d.pts[k] : d.pts[n - 1 - k];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]); toplam += l; birikim += l;
          if (birikim >= 90 && toplam > 350) { birikim = 0; const y = yerBul(b, ana, kacin); if (y) return { yer: y, uzak: toplam }; }
        }
        const son = bas ? d.pts[n - 1] : d.pts[0], [ix, iz] = yon(d, !bas);   // sondan içeri → dışarı yön = −
        let enD = null, enBas = false, enCos = Math.cos(45 * Math.PI / 180);
        for (const u of uclar.get(dk(son)) || []) {
          if (gorulen.has(u.d)) continue;
          const [ux, uz] = yon(u.d, u.bas), c = (-ix) * ux + (-iz) * uz;
          if (c > enCos) { enCos = c; enD = u.d; enBas = u.bas; }
        }
        if (!enD) { const y = yerBul(son, ana, kacin); return y && toplam > 350 ? { yer: y, uzak: toplam } : { son, toplam }; }
        d = enD; bas = enBas; gorulen.add(d);
      }
      return null;
    };
    // yol ağı izinde yerleşim çıkmadıysa: kolun gittiği yönde (±28°) 0,4–12 km içindeki en yakın yerleşim
    const yondeBul = (p, vx, vz, ana, kacin) => {
      let en = null, ed = Infinity; const cosS = Math.cos(28 * Math.PI / 180);
      for (const e of yerler) {
        const tur = e.veri?.tur; if (!(YER_HER.has(tur) || (ana && (tur === 'suburb' || tur === 'quarter')))) continue;
        if (kacin.has(e.veri.ad)) continue;
        const dx = e.x - p[0], dz = e.z - p[1], d = Math.hypot(dx, dz); if (d < 400 || d > 12000) continue;
        if ((dx * vx + dz * vz) / d < cosS) continue;
        // köy/kasaba/şehir mahalleden önce gelir (mahalle 1,6 kat uzak sayılır)
        const agirlik = d * (YER_HER.has(tur) ? 1 : 1.6);
        if (agirlik < ed) { ed = agirlik; en = { yer: e, uzak: d }; }
      }
      return en;
    };
    const top = new Toplayici(), levhalar = [], konulan = [], say = { uc: 0, komsuYok: 0, devam: 0, izYok: 0, ayni: 0 };
    // adaylar araca yakınlığa göre (ana yol kolları 500 m önde sayılır): levha sınırı en yakın kavşaklara harcanır
    const adaylar = [];
    for (const d of yollar) for (const bas of [true, false]) {
      const p = bas ? d.pts[0] : d.pts[d.pts.length - 1], u = Math.hypot(p[0] - ax, p[1] - az);
      if (u <= 1600) adaylar.push({ d, bas, p, sira: u + (ANA.has(d.sinif) ? 0 : 500) });
    }
    adaylar.sort((a, b) => a.sira - b.sira);
    for (const { d, bas, p } of adaylar) {
      if (levhalar.length >= 36) break;
      {
        say.uc++;
        const komsu = degen(p, d); if (!komsu.size) { say.komsuYok++; continue; }
        // yalnız aynı doğrultuda tek devam varsa (yol parçası bölünmesi / karo sınırı) kavşak değil
        if (komsu.size === 1) {
          const q = [...komsu][0]; let devam = false;
          for (const qb of [true, false]) { const qp = qb ? q.pts[0] : q.pts[q.pts.length - 1]; if (Math.hypot(qp[0] - p[0], qp[1] - p[1]) < 3) { const [ux, uz] = yon(q, qb), [vx, vz] = yon(d, bas); if (-(ux * vx + uz * vz) > Math.cos(35 * Math.PI / 180)) devam = true; } }
          if (devam) { say.devam++; continue; }
        }
        // bulunulan yerleşimin adı levhaya yazılmaz
        const burasi = yerBul(p, true, null), kacin = new Set(burasi ? [burasi.veri.ad] : []);
        let r = izle(d, bas, kacin);
        if (!r || !r.yer) {
          const [kx, kz] = yon(d, bas); let vx = kx, vz = kz;
          if (r && r.toplam > 150) { const l = Math.hypot(r.son[0] - p[0], r.son[1] - p[1]) || 1; vx = (r.son[0] - p[0]) / l; vz = (r.son[1] - p[1]) / l; }
          // ara sokak/toprak yol kolunda yalnız köy-kasaba hedefi (mahalle adıyla her sokağa levha konmaz)
          r = (r ? r.toplam : 0) > 120 || ANA.has(d.sinif) ? yondeBul(p, vx, vz, ANA.has(d.sinif), kacin) : null;
        }
        if (!r) { say.izYok++; continue; }
        const ad = r.yer.veri.ad;
        if (konulan.some(k => k.ad === ad && Math.hypot(k.x - p[0], k.z - p[1]) < 60)) { say.ayni++; continue; }
        const [ux, uz] = yon(d, bas), ileri = Math.min(16, Math.hypot(d.pts[d.pts.length - 1][0] - d.pts[0][0], d.pts[d.pts.length - 1][1] - d.pts[0][1]) * 0.5);
        const yonR = Math.atan2(ux, -uz);
        // levha hiçbir yolun asfaltına ve döner kavşak göbeğine dikilmez (Serkan 2 Ara: Beyağaç kavşağında yolun ortasında
        // ve göbekte levha vardı): yol kenarı + 1,2 m dışında yer aranır; önce daha yana, sonra daha ileri; bulunmazsa konmaz
        let x = NaN, z = NaN;
        ara: for (const il of [ileri, ileri + 10, ileri + 22]) for (const yan of [3.0, 5.5, 8.5]) {
          const tx = p[0] + ux * il + Math.cos(yonR) * (d.yariGen + yan), tz = p[1] + uz * il + Math.sin(yonR) * (d.yariGen + yan);
          if (!yolUstunde(tx, tz)) { x = tx; z = tz; break ara; }
        }
        if (!Number.isFinite(x)) { say.yerYok = (say.yerYok || 0) + 1; continue; }
        const km = r.uzak >= 950 ? (r.uzak / 1000).toFixed(r.uzak < 9500 ? 1 : 0).replace('.', ',') + ' km' : Math.round(r.uzak / 50) * 50 + ' m';
        const kod = d.ad && /^[A-Z]{1,2}[- ]?\d{2,4}/.test(d.ad) ? d.ad.split(';')[0] : '';
        levhalar.push(NS.yonTabelasi(top, [ad, km], kod, x, yuk(x, z), z, yonR, false, d.sinif === 'motorway'));
        konulan.push({ ad, x: p[0], z: p[1] });
        if (levhalar.length >= 36) break;
      }
    }
    if (!top.bosMu()) { const g = top.geometri(NS.N_RENK, this.gece); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.malzeme); m.castShadow = true; m.userData.rolRenk = true; this.meshler.push(m); this.grup.add(m); }
    for (const l of levhalar) { l.userData.levha = true; this.meshler.push(l); this.grup.add(l); }
    this.sonSay = { levha: levhalar.length, yol: yollar.length, yer: yerler.length, ...say };
    console.log('[perf] ' + JSON.stringify({ yonLevha: this.sonSay }));
  }
}
