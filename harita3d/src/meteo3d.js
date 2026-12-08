// 3D meteoroloji (Serkan 6 Ara 2026: "gerçek bir 3D simülasyon gibi yağmur, bulut, yağış"):
//  • hacimli kümülüs bulutları: araç çevresinde 24 km'lik alanda, bulut tabanı yüksekliğinde süzülen küme küme bulutlar;
//    kaç kümenin görüneceği gerçek bulut örtüsü yüzdesinden, rengi alçak bulut/yağıştan, kayması rüzgârdan gelir
//  • yağış perdesi: rota üzerindeki hava noktalarında yağış/kar varsa o noktanın üstünde koyu bulut ve yere inen perde
//    (uzaktan "ileride yağmur var" diye görünür; içine girince parçacık yağmuru hava.js'te başlar)
//  • şimşek: fırtınada (WMO 95–99) uzakta kırık çizgili yıldırım
//  • yere düşen damla halkaları: yağmurda araç çevresinde yol/zemin üstünde açılıp sönen halkalar
import * as THREE from 'three';

const ALAN = 24000, KUME = 150;

function pufDoku() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, u = Math.random() * 26, r = 22 + Math.random() * 22;
    const px = 64 + Math.cos(a) * u, py = 64 + Math.sin(a) * u;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.34)'); g.addColorStop(0.6, 'rgba(255,255,255,0.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }
  return new THREE.CanvasTexture(c);
}
function perdeDoku() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  for (let i = 0; i < 520; i++) {
    const px = Math.random() * 256, py = Math.random() * 256, l = 30 + Math.random() * 90;
    x.strokeStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.16})`; x.lineWidth = 1 + Math.random() * 1.5;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px - 6, py + l); x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 1);
  return t;
}

function solDoku() {   // perde saydamlığı: üstte buluta, altta yere doğru yumuşar (kaymaz)
  const c = document.createElement('canvas'); c.width = 4; c.height = 128;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#000'); g.addColorStop(0.22, '#fff'); g.addColorStop(0.8, '#fff'); g.addColorStop(1, '#333');
  x.fillStyle = g; x.fillRect(0, 0, 4, 128);
  return new THREE.CanvasTexture(c);
}

export class Meteo3D {
  constructor(sahne) {
    this.sahne = sahne; this.acik = true; this.yuk = () => 0;
    // ---- kümülüs: küme başına 6–11 puf, tek çizim çağrısı (örnekli dörtgen, gölgelendiricide kameraya döner) ----
    const merkez = [], boy = [], ton = [], esik = [];
    let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < KUME; k++) {
      const cx = (rnd() - 0.5) * ALAN, cz = (rnd() - 0.5) * ALAN, e = rnd(), buyuk = 0.7 + rnd() * 0.9, adet = 6 + Math.floor(rnd() * 6);
      for (let i = 0; i < adet; i++) {
        const a = rnd() * Math.PI * 2, u = rnd() * 520 * buyuk, y = rnd() * rnd() * 330 * buyuk;
        merkez.push(cx + Math.cos(a) * u, y, cz + Math.sin(a) * u * 0.7);
        boy.push((380 + rnd() * 420) * buyuk * (1 - y / 900)); ton.push(0.5 + Math.min(0.5, y / (330 * buyuk))); esik.push(e);
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aMerkez', new THREE.InstancedBufferAttribute(new Float32Array(merkez), 3));
    g.setAttribute('aBoy', new THREE.InstancedBufferAttribute(new Float32Array(boy), 1));
    g.setAttribute('aTon', new THREE.InstancedBufferAttribute(new Float32Array(ton), 1));
    g.setAttribute('aEsik', new THREE.InstancedBufferAttribute(new Float32Array(esik), 1));
    g.instanceCount = boy.length;
    this.bulutU = { uDoku: { value: pufDoku() }, uOrta: { value: new THREE.Vector3() }, uKayma: { value: new THREE.Vector2() }, uTaban: { value: 1100 },
      uOrtu: { value: 0 }, uIsik: { value: new THREE.Color(0xFFFFFF) }, uGolge: { value: new THREE.Color(0xA9B4CC) }, uUfuk: { value: new THREE.Color(0xDCE9F5) }, uAlan: { value: ALAN } };
    this.bulut = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.bulutU, transparent: true, depthWrite: false, fog: false,
      vertexShader: `attribute vec3 aMerkez; attribute float aBoy, aTon, aEsik; uniform vec3 uOrta; uniform vec2 uKayma; uniform float uTaban, uOrtu, uAlan;
        varying vec2 vUv; varying float vTon, vSol;
        void main() {
          vec3 m = aMerkez;
          m.xz = mod(m.xz + uKayma - uOrta.xz + uAlan * 0.5, uAlan) - uAlan * 0.5 + uOrta.xz;   // alan araçla birlikte sarar (sonsuz gökyüzü)
          m.y += uOrta.y + uTaban;
          float uz = length(m.xz - uOrta.xz) / (uAlan * 0.5);
          vSol = smoothstep(0.0, 0.14, uOrtu - aEsik) * (1.0 - smoothstep(0.72, 0.98, uz));
          vec4 mv = viewMatrix * vec4(m, 1.0);
          mv.xy += position.xy * aBoy * (0.55 + 0.45 * smoothstep(0.0, 0.3, uOrtu - aEsik));
          gl_Position = projectionMatrix * mv; vUv = uv; vTon = aTon - (0.5 - uv.y) * 0.5;
        }`,
      fragmentShader: `uniform sampler2D uDoku; uniform vec3 uIsik, uGolge, uUfuk; varying vec2 vUv; varying float vTon, vSol;
        void main() {
          float a = texture2D(uDoku, vUv).a * vSol; if (a < 0.01) discard;
          vec3 r = mix(uGolge, uIsik, clamp(vTon, 0.0, 1.0));
          gl_FragColor = vec4(mix(uUfuk, r, 0.6 + 0.4 * vSol), min(1.0, a * 1.5));
        }`,
    }));
    this.bulut.frustumCulled = false; this.bulut.renderOrder = -1; sahne.add(this.bulut);
    this.kayma = new THREE.Vector2();

    // ---- yağış perdeleri (en çok 6): açık uçlu silindir, yukarıdan aşağı akan çizgi dokusu ----
    this.perdeDoku = perdeDoku();
    this.perdeler = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.85, 1, 28, 1, true), new THREE.MeshBasicMaterial({ map: this.perdeDoku, alphaMap: this._sol || (this._sol = solDoku()), color: 0x8FA2C4, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      const tavan = new THREE.Object3D();
      m.visible = tavan.visible = false; m.frustumCulled = tavan.frustumCulled = false; sahne.add(m, tavan);
      this.perdeler.push({ m, tavan });
    }

    // ---- şimşek ----
    this.simsekGeo = new THREE.BufferGeometry(); this.simsekGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
    this.simsek = new THREE.Line(this.simsekGeo, new THREE.LineBasicMaterial({ color: 0xF4F7FF, transparent: true, opacity: 0, fog: false }));
    this.simsek.frustumCulled = false; this.simsek.visible = false; sahne.add(this.simsek);

    // ---- damla halkaları ----
    this.halkaN = 90;
    this.halka = new THREE.InstancedMesh(new THREE.RingGeometry(0.78, 1, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xE6EEFF, transparent: true, opacity: 0.4, depthWrite: false }), this.halkaN);
    this.halka.frustumCulled = false; this.halka.visible = false; sahne.add(this.halka);
    this.halkaD = Array.from({ length: this.halkaN }, () => ({ x: 0, z: 0, y: 0, t: Math.random() }));
    this._m4 = new THREE.Matrix4();
  }

  // d: { bulut 0–100, alcak 0–100, ruzgarKmh, ruzgarYon, tur, siddet, gun 0–1 (gündüzlük), simsek 0–1, noktalar:[{x,z,yagis,kar,kod}] }
  adim(dt, orta, d) {
    const acik = this.acik;
    const ortu = acik ? Math.max(0, Math.min(1, (d.bulut || 0) / 100)) : 0;
    const U = this.bulutU;
    U.uOrtu.value += (ortu * 1.1 - U.uOrtu.value) * Math.min(1, dt * 0.5);
    this.bulut.visible = U.uOrtu.value > 0.02;
    U.uOrta.value.copy(orta);
    const hiz = Math.max(3, (d.ruzgarKmh || 0) / 3.6) * 1.5, yon = ((d.ruzgarYon || 0) + 180) * Math.PI / 180;
    this.kayma.x += Math.sin(yon) * hiz * dt; this.kayma.y += -Math.cos(yon) * hiz * dt; U.uKayma.value.copy(this.kayma);
    const alcak = Math.max(0, Math.min(1, (d.alcak || 0) / 100)), yagisli = d.tur === 'yagmur' || d.tur === 'dolu' || d.tur === 'kar';
    U.uTaban.value += ((1400 - 700 * alcak) - U.uTaban.value) * Math.min(1, dt * 0.3);
    const gun = d.gun ?? 1, koyu = (yagisli ? 0.62 : 1 - alcak * 0.22) * (0.28 + 0.72 * gun);
    U.uIsik.value.setRGB(koyu, koyu, koyu * 1.02).lerp(_alaca, (d.alaca || 0) * 0.45);
    U.uGolge.value.setRGB(0.60 * koyu, 0.65 * koyu, 0.78 * koyu);
    if (d.ufuk) U.uUfuk.value.copy(d.ufuk);
    if (d.simsek > 0.5) U.uIsik.value.setRGB(1.25, 1.25, 1.35);

    // yağış perdeleri: araca 2,5–40 km uzaklıktaki yağışlı rota noktaları
    let pi = 0;
    if (acik) for (const n of d.noktalar || []) {
      if (pi >= this.perdeler.length) break;
      const siddet = Math.max((n.yagis || 0) / 4, (n.kar || 0) / 2); if (siddet < 0.05) continue;
      const uz = Math.hypot(n.x - orta.x, n.z - orta.z); if (uz < 2500 || uz > 40000) continue;
      const p = this.perdeler[pi++], r = 2200, h = U.uTaban.value, zemin = orta.y - 30;
      p.m.visible = p.tavan.visible = true;
      p.m.scale.set(r, h + 30, r); p.m.position.set(n.x, zemin + (h + 30) / 2, n.z);
      p.tavan.scale.setScalar(r); p.tavan.position.set(n.x, zemin + h + 30, n.z);
      const yakinSol = Math.min(1, (uz - 2500) / 2500), o = Math.min(0.62, 0.22 + siddet * 0.4) * yakinSol * (0.4 + 0.6 * gun);
      p.m.material.opacity = o;
      p.m.material.color.set((n.kar || 0) > 0 ? 0xDDE5F5 : 0x8FA2C4);
    }
    for (; pi < this.perdeler.length; pi++) this.perdeler[pi].m.visible = this.perdeler[pi].tavan.visible = false;
    this.perdeDoku.offset.y += dt * 0.35;

    // şimşek: tetiklenince 3–7 km ötede yeni kırık çizgi, 0,25 sn'de söner
    if (d.simsek > 0.9 && !this._simsekVar && acik) {
      this._simsekVar = true;
      const a = Math.random() * Math.PI * 2, u = 3000 + Math.random() * 4000, p = this.simsekGeo.attributes.position.array;
      let x = orta.x + Math.cos(a) * u, z = orta.z + Math.sin(a) * u, y = orta.y + U.uTaban.value;
      const adimY = (U.uTaban.value + 20) / 15;
      for (let i = 0; i < 16; i++) { p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z; x += (Math.random() - 0.5) * 260; z += (Math.random() - 0.5) * 260; y -= adimY; }
      this.simsekGeo.attributes.position.needsUpdate = true;
    }
    if (d.simsek < 0.2) this._simsekVar = false;
    this.simsek.visible = acik && d.simsek > 0.05 && this._simsekVar; this.simsek.material.opacity = Math.min(1, d.simsek * 1.4);

    // damla halkaları (yalnız yağmurda)
    const yagmur = acik && (d.tur === 'yagmur' || d.tur === 'dolu') && d.siddet > 0;
    this.halka.visible = yagmur;
    if (yagmur) {
      const say = Math.round(this.halkaN * Math.min(1, 0.3 + d.siddet));
      for (let i = 0; i < this.halkaN; i++) {
        const h = this.halkaD[i]; h.t += dt * 2.2;
        if (h.t >= 1) { h.t = 0; const a = Math.random() * Math.PI * 2, u = 3 + Math.random() * 30; h.x = orta.x + Math.cos(a) * u; h.z = orta.z + Math.sin(a) * u; h.y = this.yuk(h.x, h.z) + 0.12; }
        const b = i < say ? 0.08 + h.t * 0.42 : 0;
        this._m4.makeScale(b, 1, b).setPosition(h.x, h.y, h.z); this.halka.setMatrixAt(i, this._m4);
      }
      this.halka.instanceMatrix.needsUpdate = true;
    }
  }
}
const _alaca = new THREE.Color(0xFFB088);
