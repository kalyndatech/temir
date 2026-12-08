import * as THREE from 'three';
// Renk paleti — 1 Ara 2026 'Piri Reis' paleti (Serkan: referans şerit düzeyi navigasyon görseli, "daha canlı"): indigo zemin, koyu lacivert asfalt,
// mavi-leylak binalar, camgöbeği-yeşil doğa, parlak camgöbeği rota. Aynı gün 'daha canlı' (Serkan): doygunluk ve kontrast artırıldı. Önceki: ilk motorun lacivert tonlu görünümü (Serkan 30 Kas: "yolları ne güzel yapmıştın, böyle yap"); önceki Google/liberty bej paleti kaldırıldı. Kural: siyah ve kahverengi yok, turuncu yazı yok.
// Her girdi: { gun, gece } onaltılık. 1 Ara 2026: gece paleti aydınlatıldı (referans: Tesla tarzı parlak lacivert gece görünümü) — gökyüzü #0B1030 sabit, bina/yol/zemin bir kademe açık. Gece lacivert tonları (#0B1030 zemin, #141B4A alan, yollar gri-mavi).
export const RENK = {
  gokyuzu:      { gun: 0x78AEFF, gece: 0x18235F },
  ufuk:         { gun: 0xDDEBFF, gece: 0x22328A },
  zemin:        { gun: 0x3E50AE, gece: 0x1A2670 },   // boş arazi tabanı
  // yol dolguları
  otoyol:       { gun: 0x222E7A, gece: 0x1E2A72 },   // asfalt (oyun görünümü, Serkan 30 Kas: "yollar neden sarı")
  anayol:       { gun: 0x263380, gece: 0x212E78 },   // trunk / primary asfalt
  ikincil:      { gun: 0x2B3886, gece: 0x25327E },   // secondary / tertiary
  sokak:        { gun: 0x323F8E, gece: 0x2A3884 },   // minor / residential (biraz açık, eski asfalt)
  servis:       { gun: 0x384594, gece: 0x2E3C8A },
  patika:       { gun: 0x4E5CB0, gece: 0x3A4A9C },   // toprak/beton yaya yolu
  // kaplamasız yollar (Serkan 2 Ara: "toprak yol, stabilize yol ayırt edilsin"): asfalttan açık, taş grisi tonlar (kahverengi yok)
  toprak:       { gun: 0xB9B7AE, gece: 0x6E7088 },   // toprak yol: açık taş rengi
  stabilize:    { gun: 0x8F95AA, gece: 0x565C7C },   // stabilize/çakıl: gri
  otoyolBanket: { gun: 0x3A478F, gece: 0x2C387C },   // otoyol emniyet şeridi (asfalttan bir ton açık)
  rayli:        { gun: 0x1E2766, gece: 0x18205A },
  tunel:        { gun: 0x222E7A, gece: 0x1E2A72 },
  // yol kenarları (casing)
  otoyolKenar:  { gun: 0x92A4F8, gece: 0x5C70D8 },   // beton bordür / banket
  anayolKenar:  { gun: 0x92A4F8, gece: 0x5C70D8 },
  yolKenar:     { gun: 0x92A4F8, gece: 0x5C70D8 },   // bordür
  seritCizgi:   { gun: 0xFFFFFF, gece: 0xEEF2FF },   // beyaz şerit/kenar çizgisi
  ortaCizgi:    { gun: 0xE8C63C, gece: 0xC9AA2E },   // sarı orta çizgi (iki yönlü yol)
  kopruAyak:    { gun: 0x6A7ADC, gece: 0x3C4CA8 },
  refuj:        { gun: 0x10A99C, gece: 0x0C7A72 },   // yeşil orta şerit (bulvar görünümü)
  cali:         { gun: 0x0EA396, gece: 0x0A786E },   // refüj bitkileri
  refujKenar:   { gun: 0xA0B0FF, gece: 0x6276DC },   // beton bordür
  // bina
  cephe:        { gun: 0x7D8EF2, gece: 0x4258CC },
  cepheAlt:     { gun: 0x5466CC, gece: 0x2C3C9C },
  cati:         { gun: 0xA8B6FF, gece: 0x6078E6 },
  pencere:      { gun: 0xFFFFFF, gece: 0xF6E7A8 },
  sera:         { gun: 0xE6EEF6, gece: 0x66769A },   // sera örtüsü (cam/naylon): açık, yarı saydam çizilir
  // doğa / arazi örtüsü
  agacGovde:    { gun: 0x34428E, gece: 0x26337A },
  agacTac:      { gun: 0x10C4B2, gece: 0x0E9A8C },
  su:           { gun: 0x2A86FA, gece: 0x1F5CD0 },
  orman:        { gun: 0x0C948A, gece: 0x086E66 },
  cim:          { gun: 0x16B4A4, gece: 0x0E8478 },
  park:         { gun: 0x12A99C, gece: 0x0C7E74 },
  tarla:        { gun: 0x2EA394, gece: 0x1C7468 },
  kum:          { gun: 0xCBC49C, gece: 0x5A5C88 },
  sulak:        { gun: 0x1AA0A0, gece: 0x107474 },
  kaya:         { gun: 0x7C8CD8, gece: 0x3E4C9A },
  buzul:        { gun: 0xD8E6F5, gece: 0x6B7A98 },
  konut:        { gun: 0x4558B6, gece: 0x22328A },
  ticari:       { gun: 0x4A5EBC, gece: 0x263690 },
  sanayi:       { gun: 0x4052AA, gece: 0x1E2E84 },
  kurum:        { gun: 0x4E62C2, gece: 0x283A96 },
  hastane:      { gun: 0x6A7CD8, gece: 0x2E40A0 },
  mezarlik:     { gun: 0x14907E, gece: 0x0E6458 },
  havaalani:    { gun: 0x4E5CB4, gece: 0x26348A },
  pist:         { gun: 0x8E9EE6, gece: 0x3A4A9C },
  // rota ve hava
  rota:         { gun: 0x22EBFF, gece: 0x2CF0FF },
  rotaGecilen:  { gun: 0x7F9CC9, gece: 0x3A4C78 },   // geçilen: yola yakın soluk
  rotaIslak:    { gun: 0x7FD8FF, gece: 0x7FD8FF },
  rotaKar:      { gun: 0xDDEBFF, gece: 0xDDEBFF },
  rotaBuz:      { gun: 0xE63946, gece: 0xE63946 },
  rotaKenar:    { gun: 0x0A90D8, gece: 0x0878B8 },
  rotaGecilenKenar: { gun: 0x5A6F99, gece: 0x2A375C },
  donusOk:      { gun: 0xDDEBFF, gece: 0xDDEBFF },
  seritDogru:   { gun: 0x2FE0F2, gece: 0x35E6F8 },
  seritYanlis:  { gun: 0x9AA3C2, gece: 0x4A5478 },
  menzil:       { gun: 0x2FE0F2, gece: 0x35E6F8 },
  hedef:        { gun: 0xE63946, gece: 0xE63946 },
  lacivert:     { gun: 0x19256F, gece: 0x19256F },
  // noktalar
  direk:        { gun: 0x6B7390, gece: 0x3C4670 },
  zebra:        { gun: 0xFFFFFF, gece: 0xD6DCF5 },
  // metin (CSS dizesi)
  yazi:         { gun: '#19256F', gece: '#DDE4F5' },
  yaziHale:     { gun: '#FFFFFF', gece: '#0B1030' },
  yolYazi:      { gun: '#3B4468', gece: '#C3CBE8' },
  yerYazi:      { gun: '#2C3350', gece: '#E6EBFA' },
  etiketZemin:  { gun: '#19256F', gece: '#2A3A8F' },
};

// 'Kadife' ayarı (Serkan 2 Ara 2026: "kadifemsi, gözü yormayan renkler"): 1 Ara'nın canlı paleti aynı tonlarda kalır,
// doygunluk düşürülür ve parlak uçlar bir kademe koyulaştırılır → neon camgöbeği/elektrik mavisi yerine mat, derin tonlar.
// Çizgi, pencere, uyarı ve marka renkleri (okunurluk) dokunulmaz. Geri almak için KADIFE = null.
const KADIFE = null;   // 2 Ara akşam: 'Panorama' paleti geldi (aşağıda); kadife kısması kapalı
const SABIT = new Set(['seritCizgi', 'ortaCizgi', 'pencere', 'zebra', 'hedef', 'rotaBuz', 'lacivert', 'donusOk']);
if (KADIFE) {
  const c = new THREE.Color(), h = {};
  for (const [ad, r] of Object.entries(RENK)) {
    if (SABIT.has(ad)) continue;
    for (const k of ['gun', 'gece']) {
      if (typeof r[k] !== 'number') continue;
      c.setHex(r[k]).getHSL(h);
      // çok açık yüzeyler (bordür, çatı, ufuk) hafifçe kısılır; orta/koyu tonlar ışığını korur
      const l = h.l > 0.6 ? h.l * KADIFE[k].isik : h.l * (0.97 + 0.03 * KADIFE[k].isik);
      r[k] = c.setHSL(h.h, h.s * KADIFE[k].doygunluk, l).getHex();
    }
  }
  // rota şeridi: neon yerine mat buz mavisi ama yoldan net ayrışır
  RENK.rota.gun = 0x6FC3D6; RENK.rota.gece = 0x72CADB; RENK.rotaKenar.gun = 0x3F8FAE; RENK.rotaKenar.gece = 0x3A86A4;
  RENK.seritDogru.gun = 0x7CCBDC; RENK.seritDogru.gece = 0x80D0E0; RENK.menzil.gun = 0x7CCBDC; RENK.menzil.gece = 0x80D0E0;
}

// 'Panorama' paleti (Serkan 2 Ara 2026 akşam, referans: sürükleyici 3D navigasyon görseli — "renk paleti böyle, binalar böyle"):
// arduvaz-lacivert zemin ve sade kutu binalar (çatı açık, cephe koyu), açık gri-leylak asfalt + beyaz şerit, derin deniz yeşili
// ağaç/park, parlak camgöbeği rota. Siyah/kahverengi yok. Gece değerleri gündüzden türetilir (koyu, hafif daha mavi) + elle gökyüzü.
const PANORAMA = {
  gokyuzu: 0x9CA6CF, ufuk: 0xC3C9E2, zemin: 0x434B76,
  otoyol: 0x83879C, anayol: 0x7E8298, ikincil: 0x797D93, sokak: 0x73778D, servis: 0x6D7188, patika: 0x676B83,   /* yollar: gri asfalt (çatılardan ayrışsın) */
  otoyolBanket: 0x6E7599, rayli: 0x5A6188, tunel: 0x70779C,
  otoyolKenar: 0xA9AFCC, anayolKenar: 0xA3A9C7, yolKenar: 0x9AA0C0, kopruAyak: 0x666E98, refujKenar: 0xA3A9C7,
  refuj: 0x2E6763, cali: 0x285F5B,
  cephe: 0x4C5690, cepheAlt: 0x363F72, cati: 0x7884C4,   /* çatı mavi-leylak, cephe koyu: kutu hacimli */
  agacGovde: 0x3F4775, agacTac: 0x22665F, orman: 0x285C59, cim: 0x3B5A70, park: 0x31605F, tarla: 0x557A72,   /* tarla: boş araziden ayrışan adaçayı yeşili (Serkan 'tarlalar haritadaki gibi') */ sulak: 0x2F5F6A, mezarlik: 0x305E5A,
  su: 0x34529C, kum: 0x80869F, kaya: 0x5E6790, buzul: 0xB9C0DA,
  konut: 0x464E7A, ticari: 0x48507C, sanayi: 0x434B76, kurum: 0x4A527E, hastane: 0x4D5581, havaalani: 0x464E79, pist: 0x767DA2,
  rota: 0x2CCBF2, rotaKenar: 0x1291C4, rotaGecilen: 0x7B88AE, rotaGecilenKenar: 0x5C6890,
  seritDogru: 0x2CCBF2, menzil: 0x2CCBF2, direk: 0x5A6188,
};
// Lacivert görünümde zemin lekesi (Serkan 6 Ara 2026, Isparta Çünür): arazi örtüsü olan yer yeşil, olmayan yer lacivert kalınca
// yolların çevresi leke gibi duruyordu. Boş zemin hafifçe deniz yeşiline, örtü renkleri zemine doğru çekilir: tek bir yumuşak doku.
// 7 Ara 2026 (Serkan: "gündüz renkleri çok patlak … aynen böyle", 6 Ara 23:39 telefon görüntüleri): zemin/örtü karıştırması KAPALI —
// açık adaçayı tarlalar + lacivert boş zemin + gri-leylak yollar görünümüne dönüldü. Gerekirse LEKE_KARISIM = true.
const LEKE_KARISIM = false;
if (LEKE_KARISIM) {
  const z = new THREE.Color(PANORAMA.zemin = 0x3D5578), c = new THREE.Color();
  for (const ad of ['orman', 'cim', 'park', 'tarla', 'sulak', 'mezarlik', 'refuj', 'cali']) PANORAMA[ad] = c.setHex(PANORAMA[ad]).lerp(z, 0.5).getHex();
  for (const ad of ['konut', 'ticari', 'sanayi', 'kurum', 'hastane', 'havaalani']) PANORAMA[ad] = c.setHex(PANORAMA[ad]).lerp(z, 0.6).getHex();
}
{
  const c = new THREE.Color(), h = {};
  for (const [ad, v] of Object.entries(PANORAMA)) {
    if (!RENK[ad]) continue;
    RENK[ad].gun = v;
    c.setHex(v).getHSL(h);
    const parlak = ad.startsWith('rota') || ad === 'seritDogru' || ad === 'menzil';
    RENK[ad].gece = parlak ? v : c.setHSL((h.h + 0.012) % 1, Math.min(1, h.s * 1.15), h.l * 0.52).getHex();
  }
  RENK.gokyuzu.gece = 0x18204F; RENK.ufuk.gece = 0x2A3570;
}

// 'Gerçekçi' palet (Serkan 6 Ara 2026: Roma görseli gibi kiremit çatı, krem duvar, yeşil ağaç — "renkler yumuşak, kadifemsi",
// MapLibre örneğindeki gibi): doygunluğu düşük, mat doğal tonlar. Yalnız 3B sahne içindir (arayüz renk kuralları değişmez).
RENK.kiremit = { gun: RENK.cati.gun, gece: RENK.cati.gece };   // lacivert palette kiremit = çatı rengi
const GERCEKCI = {
  gokyuzu: 0xA9C4E0, ufuk: 0xDCE3E8, zemin: 0xB4AF98,
  otoyol: 0x5F6368, anayol: 0x666A6F, ikincil: 0x6E7276, sokak: 0x777A7D, servis: 0x818384, patika: 0x9C9786,
  toprak: 0xB0A68C, stabilize: 0x969286, otoyolBanket: 0x7E8082, rayli: 0x5A5D63, tunel: 0x5F6368,
  otoyolKenar: 0xE2E0D8, anayolKenar: 0xDEDCD4, yolKenar: 0xD8D6CD, kopruAyak: 0x8F8E88, refujKenar: 0xDEDCD4,
  seritCizgi: 0xF7F6F0, ortaCizgi: 0xF7F6F0, zebra: 0xF7F6F0,
  refuj: 0x6F9460, cali: 0x628A55,
  cephe: 0xEAE3D3, cepheAlt: 0xC4B99F, cati: 0xE4E0D6, kiremit: 0xC66A44, pencere: 0xFFFFFF, sera: 0xE6EEF0,
  agacGovde: 0x7C7B76, agacTac: 0x4F7F45, orman: 0x5E8752, cim: 0x93B06F, park: 0x84A666, tarla: 0xC2B985, sulak: 0x77A396, mezarlik: 0x86A076,
  su: 0x4F93BC, kum: 0xD9CFA9, kaya: 0x9D998C, buzul: 0xE4EAEE,
  konut: 0xBFB9A3, ticari: 0xBDB8A8, sanayi: 0xB3B0A4, kurum: 0xC3BDA8, hastane: 0xC6BFB0, havaalani: 0xB6B3A6, pist: 0x7C7E80,
  rota: 0x4F9BE0, rotaKenar: 0x2F74B8, rotaGecilen: 0xA9B4C0, rotaGecilenKenar: 0x8C97A4,
  seritDogru: 0x4F9BE0, menzil: 0x4F9BE0, direk: 0x8C8C88,
};
// 'Açık' palet (Serkan 6 Ara 2026 akşam, MapLibre "binaları 3B göster" örneği: "bu fotoya bakınca içimiz açılıyor", "kadifemsi
// renkler"): krem zemin, yumuşak yeşil park/orman, açık mavi su, ana yollar sıcak sarı, sokaklar açık serin gri + beyaz şerit,
// binalar açık gri→mavi (bina.js yükseklik skalası). Mat ve düşük doygunluk; siyah/kahverengi yok. Yalnız 3B sahne içindir.
const ACIK = {
  gokyuzu: 0xAFCDEE, ufuk: 0xE2EBF4, zemin: 0xDDD5C2,
  otoyol: 0xEE8A2A, anayol: 0xF5AC3C, ikincil: 0xF7CC55, sokak: 0xFFFFFF, servis: 0xF6F4EE, patika: 0xCDBB90,
  toprak: 0xD2CAB4, stabilize: 0xC4C1B6, otoyolBanket: 0xE8C27A, rayli: 0x8E93A6, tunel: 0xE2C98E,
  otoyolKenar: 0xB8641A, anayolKenar: 0xC27E24, yolKenar: 0x7A8199, kopruAyak: 0xAEB1BC, refujKenar: 0xB3B6C2,
  seritCizgi: 0x9DA5BC, ortaCizgi: 0x9DA5BC, zebra: 0x9DA5BC,
  refuj: 0x86BD72, cali: 0x7AB268,
  cephe: 0xA3AAC4, cepheAlt: 0x8A92B0, cati: 0xC9CEDF, kiremit: 0xC9CEDF, pencere: 0xFFFFFF, sera: 0xE6EEF0,
  agacGovde: 0x7C8496, agacTac: 0x3E9450, orman: 0x4D9F5B, cim: 0x84C46E, park: 0x68B866, tarla: 0xD8CF85, sulak: 0x80C4B3, mezarlik: 0x98C690,
  su: 0x4E9FE6, kum: 0xEBDDAE, kaya: 0xC4C1B8, buzul: 0xF0F5F8,
  konut: 0xE3D6BC, ticari: 0xF0CBBE, sanayi: 0xD6CBDF, kurum: 0xEDD196, hastane: 0xF0C3CB, havaalani: 0xD6D6DE, pist: 0xB0B4C2,
  rota: 0x1463FF, rotaKenar: 0x0B3FC4, rotaGecilen: 0xA9B4C8, rotaGecilenKenar: 0x8C97AC,
  seritDogru: 0x1463FF, menzil: 0x1463FF, direk: 0x9AA0AE,
};
// 'Klasik' palet (Serkan 7 Ara 2026, eski sürüm ekran görüntüleri: "bu temayı da seçebilelim"): açık taş-gri zemin, beyaz-gri
// duvarlı pencereli binalar, turuncu-kiremit kırma çatılar, orta gri asfalt + beyaz şerit. Gece lacivert paletiyle aynı (pencereli
// lacivert binalar). Bina ayrıntısı (kırma çatı + kat/pencere deseni) bu temada açılır (motor.ayarla → binaAyar.detay).
const KLASIK = {
  gokyuzu: 0xB6C8DF, ufuk: 0xE3E7EC, zemin: 0xC9C5BA,
  otoyol: 0x686C74, anayol: 0x6F737A, ikincil: 0x777B81, sokak: 0x808388, servis: 0x8A8D91, patika: 0xA9A59A,
  toprak: 0xB8B09E, stabilize: 0xA19F97, otoyolBanket: 0x878A8F, rayli: 0x5E6168, tunel: 0x686C74,
  otoyolKenar: 0xEDECE8, anayolKenar: 0xEAE9E5, yolKenar: 0xE2E1DC, kopruAyak: 0x96958F, refujKenar: 0xEAE9E5,
  seritCizgi: 0xFFFFFF, ortaCizgi: 0xFFFFFF, zebra: 0xFFFFFF,
  refuj: 0x7EA56A, cali: 0x70995D,
  cephe: 0xF1EFEA, cepheAlt: 0xCCC8BF, cati: 0xE8E6E0, kiremit: 0xC66A44, pencere: 0xFFFFFF, sera: 0xE6EEF0,
  agacGovde: 0x7A7F8A, agacTac: 0x4E8C4A, orman: 0x649A5B, cim: 0x9DBC80, park: 0x8BB674, tarla: 0xCEC69A, sulak: 0x83B1A6, mezarlik: 0x97B486,
  su: 0x5C9DCB, kum: 0xDDD3B4, kaya: 0xA9A69E, buzul: 0xEEF2F5,
  konut: 0xC9C5BA, ticari: 0xCAC3BE, sanayi: 0xC0BEBC, kurum: 0xCCC7B9, hastane: 0xCFC5C5, havaalani: 0xC3C2BE, pist: 0x808388,
  rota: 0x2F7FE6, rotaKenar: 0x1D5FBA, rotaGecilen: 0xA9B4C0, rotaGecilenKenar: 0x8C97A4,
  seritDogru: 0x2F7FE6, menzil: 0x2F7FE6, direk: 0x8C8E94,
};
// 'Menekşe' palet (Serkan 8 Ara 2026, referans: sürükleyici şerit düzeyi navigasyon görselleri — "aynı renklere yakın bir tema"):
// mavi-leylak asfalt, açık leylak kaldırım/kenar, eflatun-gri binalar, koyu camgöbeği ağaçlar, parlak camgöbeği rota.
// Yalnız gündüz içindir (gece lacivert). Yalnız 3B sahne içindir (arayüz renk kuralları değişmez).
const MENEKSE = {
  gokyuzu: 0x9AA6D2, ufuk: 0xB4BEE0, zemin: 0x567E94,
  otoyol: 0x6875B4, anayol: 0x6C79B8, ikincil: 0x7783BE, sokak: 0x8794C8, servis: 0x8E9ACC, patika: 0x93A6C0,
  toprak: 0x6E90A0, stabilize: 0x7090A2, otoyolBanket: 0x5C68A6, rayli: 0x4A5490, tunel: 0x55619E,
  otoyolKenar: 0xA3AEDC, anayolKenar: 0xA3AEDC, yolKenar: 0xA9B6DE, kopruAyak: 0x565C8C, refujKenar: 0xA3AEDC,
  seritCizgi: 0xC0CAEE, ortaCizgi: 0xC0CAEE, zebra: 0xC0CAEE,
  refuj: 0x2A8A90, cali: 0x26828A,
  cephe: 0x8684AC, cepheAlt: 0x706E98, cati: 0xA09EC4, kiremit: 0xA09EC4, pencere: 0xFFFFFF, sera: 0x9CB4CC,
  agacGovde: 0x4E6A86, agacTac: 0x23808A, orman: 0x26848C, cim: 0x329098, park: 0x2C8A92, tarla: 0x5A929E, sulak: 0x3C96A4, mezarlik: 0x358A92,
  su: 0x3F7FC8, kum: 0x84A0AE, kaya: 0x6C8494, buzul: 0xD0DCEC,
  konut: 0x598296, ticari: 0x5C8298, sanayi: 0x587E92, kurum: 0x5E8498, hastane: 0x628498, havaalani: 0x5C8094, pist: 0x6C79B8,
  rota: 0x12BDEA, rotaKenar: 0x0A86C2, rotaGecilen: 0x8492C0, rotaGecilenKenar: 0x7280B0,
  seritDogru: 0x2ED4F2, menzil: 0x2ED4F2, direk: 0x565C8C,
};
const PALETLER = { gercekci: GERCEKCI, acik: ACIK, klasik: KLASIK, menekse: MENEKSE };
const _lacivert = {}; for (const [ad, r] of Object.entries(RENK)) _lacivert[ad] = { gun: r.gun, gece: r.gece };
export const palet = { ad: 'lacivert' };
/** 'lacivert' (varsayılan) ya da 'gercekci'. Çağıran ardından motor.tema() ile sahneyi yeniden boyar. */
export function paletAyarla(ad) {
  ad = PALETLER[ad] ? ad : 'lacivert';
  if (palet.ad === ad) return false;
  palet.ad = ad;
  for (const [k, r] of Object.entries(_lacivert)) { RENK[k].gun = r.gun; RENK[k].gece = r.gece; }
  if (PALETLER[ad]) {
    const c = new THREE.Color(), h = {};
    for (const [k, v] of Object.entries(PALETLER[ad])) {
      if (!RENK[k]) continue;
      RENK[k].gun = v;
      if (ad === 'acik' || ad === 'klasik' || ad === 'menekse') continue;   // açık palet yalnız gündüz içindir: gece her zaman lacivert (türetilen gece zemini yeşile kayıyordu)
      // gece: aynı ton, koyu ve hafif maviye kaymış (siyaha kaçmaz); çizgi ve rota parlak kalır
      const parlak = k.startsWith('rota') || k === 'seritDogru' || k === 'menzil' || k === 'seritCizgi' || k === 'ortaCizgi' || k === 'zebra' || k === 'pencere';
      c.setHex(v).getHSL(h);
      RENK[k].gece = parlak ? v : c.setHSL(h.h + (0.62 - h.h) * 0.35, Math.min(1, h.s * 0.9 + 0.08), h.l * 0.36).getHex();
    }
    if (ad === 'gercekci') RENK.gokyuzu.gece = 0x18204F; if (ad === 'gercekci') { RENK.ufuk.gece = 0x2A3570; RENK.pencere.gece = 0xF6E7A8; }
  }
  return true;
}

export function renk(ad, gece) {
  const r = RENK[ad];
  return gece ? r.gece : r.gun;
}

// Onaltılık → [r,g,b] 0..1 (tepe renkleri doğrusal uzayda; sRGB → doğrusal dönüşümü THREE.Color yapar)
const _c = new THREE.Color();
export function rgb(hex) {
  _c.set(hex);
  return [_c.r, _c.g, _c.b];
}
