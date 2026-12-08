# 3D harita motoru ↔ Flutter köprü sözleşmesi (KalyndaDrive)

WebView: `assets/harita3d/index.html` yüklenir (three.js `vendor/three.module.min.js` gömülü, site yok).
JS → Flutter: `DriveUyg.postMessage(JSON.stringify({t:'...', ...}))`
Flutter → JS: `window.KD.<fonksiyon>(json)` çağrıları (runJavaScript).

## JS → Flutter iletileri (t alanı)
- `hazir`             motor yüklendi, komut alabilir
- `hata`  {mesaj}      kurtarılamaz hata
- `karo`  {yuklenen, bekleyen}  karo durumu (göstergeye)
- `dokun` {lat,lng}    haritada uzun basma → hedef seçimi
- `isletme` {id, ad, tur, lat, lng}  POI'ye dokunma
- `kamera` {kip}       kullanıcı kamera kipini değiştirdi: 'takip' | 'serbest' | 'kus'
  - 30 Kas: motor kip adları `'arac'|'rota'|'kus'|'kuzey'|'serbest'|'genel'|'2d'` (`'takip'` = `'arac'` eş adı; ileti bu adlarla gelir). Pusula/kip düğmesi/merkeze düğmesi motor içindedir.
- `rotaIstek` {lat,lng}  motor içi "buraya git" düğmesi

## Flutter → JS fonksiyonları (window.KD)
- `ayarla({karoUrl, binalar:true, agaclar:true, dil:'tr', birim:'km', gece:bool, karoSekli:'openfreemap'|'pmtiles'})`
- `tema(gece:bool)`  gece/gündüz anında
- `konum({lat,lng,hiz_kmh,yon_deg,dogruluk_m,zaman_ms})`  GPS, her güncellemede
- `rota({koordinatlar:[[lat,lng],...], manevralar:[{idx, tur, metin, serit:[...]}], varis_ms})`  aktif rota (yeni/değişti)
  - 30 Kas ek alanlar (motor): `genislik` (m, 2,4–3,6; varsayılan 3,0 — şerit kabartma genişliği). Manevra öğesi:
    `{idx, tur, aci, metin, serit:[{yon,aktif}], gidilecek_serit:[i,...]}` — `idx` koordinat dizini; `tur`:
    `'sol'|'sag'|'hafif_sol'|'hafif_sag'|'keskin_sol'|'keskin_sag'|'u'|'duz'|'donel'|'donel_sol'|'donel_sag'`;
    `aci` derece (+ sağ, − sol); `gidilecek_serit` doğru şerit dizinleri (yeşil-mavi parlar, diğerleri soluk; yoksa `serit[].aktif`).
    Motor her manevrada zemine kıvrımlı dönüş oku (rota geometrisini izler, nabız), 150 m kala havada 3D ok, 450 m kala şerit okları,
    40 m kala kavşak kamera görünümü (yükselme + dönüş yönüne pan, sonra 2 sn'de geri), 150 m kala kavşaktaki rota dışı çıkışlar soluk çizer.
    Manevra olmayan >25° yön değişimlerinde de küçük dönüş oku çizilir. Geçilen kısım soluk gri-mavi ve alçalır; önümüzdeki 500 m en parlak.
- `rotaSil()`
- `manevra({idx, kalanM})`  aktif manevra ilerlemesi (şerit okları için)
  - `rota.manevralar[].serit` öğe biçimi (motor): `{yon:'sol'|'hafif_sol'|'duz'|'hafif_sag'|'sag'|'u', aktif:bool}` ya da yalnız yön dizesi (= aktif); oklar soldan sağa dizilir, `kalanM ≤ 450` iken gösterilir. `manevra(null)` okları kaldırır.
- `hava({noktalar:[{lat,lng,kod,yagis,kar,sicaklik,yol}], guncel:{kod,yagis,kar,sicaklik}})`  yağış/kar parçacıkları + rota renk katmanı
  - motor yorumu: `kod` WMO (45/48 sis, 51-67/80-82/95+ yağmur, 71-77/85-86 kar); `yol` verilirse 'kuru'|'islak'|'kar'|'buz' doğrudan kullanılır, yoksa kod+sıcaklıktan türetilir. Rota noktası ≤15 km'deki en yakın hava noktasını alır; rotaya ≤400 m hava noktalarına küçük renkli direk dikilir.
- `menzil({km, lat, lng})`  menzil halkası (yakıta göre; 3D'de zemine, 2D'de daireye)
- `kamera(kip)`  'takip' | 'serbest' | 'kus' | '2d'
  - 30 Kas ek kipler: `'arac'` (= takip: arkadan, yöne kilitli), `'rota'` (bakış rotanın 80–200 m ilerisinde, dönüşten önce dönüş yönüne bakar),
    `'kuzey'` (3D takip, yaw kuzeye sabit), `'genel'` (tüm rotayı çerçeveleyen üstten bakış), `'kus'` (kuzey yukarı / yön yukarı — kameraAyar.kuzeyYukari).
    Hıza göre: 0–30 km/sa 10 m/5 m/22°, 30–80 16 m/8 m/28°, 80+ 24 m/12 m/34°; FOV fovTaban−3 → +7 hızla; kritik sönümlü yay; GPS sıçramasında ≤0,5 sn.
    Serbest kipte 8 sn dokunma yoksa son takip kipine döner. Yakınlaştırma sınırı 6–400 m. Kamera yere/binaya girmez (otoYukselme).
- `kameraAyar({kip, kuzeyYukari:bool, otoYukselme:true, fovTaban:58, pusula:true})`  (30 Kas) kamera ayarları; `pusula:false` motor içi pusula/düğme katmanını gizler.
- `yakinlastir(delta)`
- `hedef({lat,lng,ad})`  hedef bayrağı
- `isletmeler([{id,ad,tur,lat,lng}])`  motora ek POI'ler (Overpass/Kalynda işletmeleri)
- `dur()` / `devam()`  arka plana düşünce çizimi durdur

## Veri kaynakları (kotasız)
- Vektör karo: OpenFreeMap `https://tiles.openfreemap.org/planet` (style.json → tiles şablonu, OpenMapTiles şeması; building render_height, transportation class/oneway, landcover, water, poi).
  - 29 Kas 2026 doğrulama: TileJSON `tiles[0]` = `https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf` (tarih damgalı; tarihsiz `/planet/{z}/{x}/{y}.pbf` boş 200 döner), **maxzoom 14** (15-16 yok; motor z14 kullanır). Yanıt ham protobuf, gzip aktarım, CORS `*`. `ayarla.karoUrl` verilirse TileJSON atlanır.
- Türkiye şerit paketi (sonra): R2 `https://karo.kalyndatech.com/tr/{z}/{x}/{y}.pbf` (planetiler özel profil: lanes, turn:lanes, maxspeed, surface).
- Şerit sayısı yoksa varsayılan: motorway 3 (yön başına), trunk 2, primary 2, secondary 1-2, tertiary 1, residential 1.



## 30 Kas 2026 — MapLibre denemesi İPTAL (Serkan kararı); motor three.js (kendi 3D simülasyon). MapLibre kodu harita3d/src/maplibre-ref/ (referans).
- Paket: `cd harita3d && npm run build` → `app/assets/harita3d/motor.bundle.js` (IIFE, ~740 KB). index.html'e dokunulmadı.
- Görünüm: Google/liberty paleti (gündüz zemin #F2F1EC, konut #EDEBE4, yeşil #C8E6C9, su #A9D3F5; yollar beyaz / primary-trunk açık sarı,
  koyu gri kenar; gece #0B1030/#141B4A, yollar gri-mavi). Arazi: AWS Terrarium z13 (ücretsiz) zemin ağı; yol/bina/su/rota/araç araziye oturur.
- Yollar: gerçek şerit genişliği (OSM `lanes` varsa; yoksa tek yön: trunk/primary 2, secondary 1,5, tertiary 1; çift yön toplam: primary 2×3,2, residential 2×2,8;
  bordür 0,4 m), kenar çizgisi tek alt katman, gönye birleşim, uç kapakları yuvarlak, döner kavşak halkası tek şerit 3,5 m dikişsiz, bölünmüş yol refüjü,
  köprü (yükseltili + ayaklar) / tünel (yarı saydam), karo sınırında kırpma + komşu uç kaydırma (≤1,5 m) → dikişsiz. Yol adları yol boyunca yatık metin (~300 m).
- Binalar 1:1 ayak izi + render_height/min_height (yoksa 8 m); yol yüzeyiyle örtüşen ayak izi yarı düzlem kırpmasıyla yoldan çıkarılır (binakirp.js);
  denetim: `node tools/bina-yol-kontrol.mjs` (kırpma sonrası çakışma 0), `node tools/kavsak-kontrol.mjs` (kavşak boşluğu 0, komşu kenar eşleşmeyen 0).
- Rota: tek şerit genişliği (3,0 m), en yakın yol merkez çizgisine (≤14 m) kilitli, sağ şerit merkezi, yol yüzeyinin 3 cm üstü; chevron akışı dt tabanlı.
  Araç konumu da yola yapışır (≤12 m; `konum.yolaYapis:false` kapatır). `konum.egim` (derece) gelirse araç yatışı ondan, yoksa araziden.
- Yeni/ek çağrılar: `ayarla({ustBosluk, altBosluk, noktaUrl, imlec, saat_ms, temaOto, dil})`; `imlec('arac'|'ok')` (arac.glb varsa GLTF);
  `kamera` kipleri: arac | yakin | uzak | rota | kus | kuzey | sinematik | serbest | genel | 2d (+ 'takip' = arac);
  `hava.guncel` ek alanlar: ruzgar_kmh, ruzgar_yon, gorus_m, bulut, bulut_alcak (gökyüzü/sis/bulut/parçacık); `hava.noktalar` → rota boyunca kademeli (10 sn) geçiş.
  Etiketler ustBosluk/altBosluk dışında ve çakışmasız; atıf sol altta. Çift dokunma yakınlaştırır; uzun basma (pointer + ham touch, 500 ms/10 px) → `dokun`.
- Nokta paketi (R2 z12 JSON, noktaUrl): trafik ışığı 3D direk, yaya geçidi zebra (en yakın yola dik), durak/dur levhası, hız sınırı; 404 sessiz; Overpass yok.
- Halkalar: yakın z14 5×5 tam ayrıntı; orta z12 3×3 (yollar tek yüzey, örtü, su); uzak z11 3×3 (motorway/trunk/primary + su) ≈ 59 km.
- Gökyüzü: three Sky + NOAA güneş (lat/lng/UTC; `saat_ms` ile sabit), yıldız/ay, bulut katmanı, şimşek (kod 95–99), görüşe göre sis; `temaOto:true` → güneş −6° altında gece paleti.

## 1 Ara 2026 — Kalite ön ayarı ve zaman dilimli karo inşası (Horizon Drive örneği)
- `ayarla({kalite:'oto'|'dusuk'|'orta'|'yuksek'})` — tek tablo (harita3d/src/kalite.js): piksel oranı tavanı 1/1,5/2, gölge kapalı/1024/2048,
  gece parlama (bloom) düşükte kapalı, yakın halka 3×3 (düşük) / 5×5, ağaçlar düşükte kapalı, kare başına karo inşa bütçesi 6/8/10 ms.
  `'oto'` (varsayılan): cihaz sezgisi (çekirdek ≤4 ya da bellek ≤3 GB → düşük; ≥8 çekirdek → yüksek; iPhone → orta); ilk yükleme bittikten sonra
  5 sn ortalaması <20 kare/sn VE kare işi >25 ms ise bir kademe iner (15 sn'de en çok bir kez; arka plan kısıtlaması düşürmez).
- JS → Flutter `kalite {ad, neden}` — uygulanan kademe (`neden`: 'cihaz' | 'secim' | 'fps …').
- Karo inşası generator adımlarına bölündü (çözme → zemin → yollar → binalar → ağaçlar → adlar); IsKuyrugu her karede bütçe kadar adım işler,
  yakın halka önce. En uzun tek adım yol inşası (yoğun z14 karoda 100–300 ms) — sonraki adım: yolInsa'yı özellik partilerine bölmek.

## Radar ve pil (6 Ara 2026)
- `KD.ayarla({radar: true|false})`: RainViewer radar verisi (yalnız veri; resim 2D haritada Flutter karo katmanı). Açıkken motor 15 sn'de bir
  `{t:'radar', enYakinKm, yonDeg (0 = kuzey), egilim: 'yaklasiyor'|'uzaklasiyor'|'sabit'|null, siddet, zaman}` gönderir; araca 60 km içindeki
  gerçek yağış hücreleri 3D yağış sütunu olarak çizilir. Kapalıyken istek atılmaz.
- `KD.ayarla({pilTasarruf: true})`: sürüşte kare tavanı 20/sn (dokunurken 30), piksel oranı ≤1,25, parlama/AO kapalı, gölge 6 karede bir. Flutter pil ≤%20 ve şarjda değilken bunu kendiliğinden açar. Tasarruf kapalıyken de sürüşte tavan 30/sn; 60 yalnız dokunurken ve serbest/sinematik kamerada. Ayardan bağımsız: araç dururken, dokunma yokken ve karo kuyruğu boşken 10 kare/sn.
- Harita sekmesi görünmüyorken Flutter `KD.dur()` çağırır (haritaSekmesiAcik).
