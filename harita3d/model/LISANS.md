# arac.glb
- Kaynak: Kenney "Car Kit" — `sedan.glb` (https://kenney.nl/assets/car-kit), 30 Kas 2026'da GitHub'daki bir kopyadan alındı
  (kidscancode/3d_car_sphere, assets/kenney_car_kit/sedan.glb; 148.440 bayt, 1.932 üçgen, dokular gömülü değil, 7 malzeme).
- Lisans: Creative Commons Zero (CC0 1.0) — ticari kullanım serbest, atıf zorunlu değil.
- Motor içinde: `paintRed` gövde malzemesi Kalynda laciverti #19256F'e boyanır; esbuild `--loader:.glb=binary` ile pakete gömülür
  (WKWebView file:// altında ayrı dosya isteği yapılmaz).

# suv.glb, hatchbackSports.glb, sedanSports.glb, van.glb, truck.glb, taxi.glb (2 Ara 2026)
- Kaynak: aynı Kenney "Car Kit" (https://kenney.nl/assets/car-kit), aynı GitHub kopyasından (kidscancode/3d_car_sphere).
- Lisans: Creative Commons Zero (CC0 1.0).
- Motor içinde: KD.imlec('suv' | 'hatchback' | 'spor' | 'van' | 'kamyonet' | 'taksi') ile seçilir; gövde boyası beyaza çevrilir.

# q-sedan.glb, q-spor.glb, q-suv.glb (2 Ara 2026)
- Kaynak: Quaternius araç seti, Poly Pizza üzerinden: "Car" (poly.pizza/m/Cz6yDaUcM9), "Sports Car" (poly.pizza/m/1mkmFkAz5v), "SUV" (poly.pizza/m/xsMtZhBkxL); 2.100–2.450 üçgen, doku yok.
- Lisans: Creative Commons Zero (CC0 1.0) — sayfalarında böyle belirtilmiş.
- Motor içinde: KD.imlec('sedan2' | 'spor2' | 'suv2'); gövde beyaza boyanır, teker eksenleri yükleyicide merkeze alınır.

# app/assets/model/efficientdet_lite0.tflite (2 Ara 2026)
- Kaynak: Google MediaPipe Object Detector, EfficientDet-Lite0 int8 (COCO 80 sınıf, gömülü labels.txt)
  https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/latest/efficientdet_lite0.tflite (4.602.795 bayt)
- Lisans: Apache License 2.0 (MediaPipe model kartı).
- Kullanım: dash cam karelerinde araç/yaya tanıma (lib/algila), tamamen telefonda; görüntü dışarı gönderilmez.
