# Temir — open-source 3D navigation

Temir is a free, open-source 3D turn-by-turn navigation app for iOS and Android, built by **Kalynda Tech**.
Roads, lanes and the route are painted onto the terrain; buildings, trees and bridges are real 3D from OpenStreetMap.

![Temir — Beyoğlu from above / Beyoğlu havadan](docs/ekran/temir-havadan-1-menekse.jpg)

**Türkçe:** Temir, Kalynda Tech'in geliştirdiği ücretsiz ve açık kaynak 3D navigasyon uygulamasıdır (iOS + Android).
Herkes kodu kullanabilir, değiştirebilir ve geliştirebilir (MIT lisansı). Katkılarınızı bekliyoruz.

## Themes / Temalar

Istanbul, Beyoğlu – Taksim from the helicopter and drone cameras. / İstanbul, Beyoğlu – Taksim; helikopter ve drone kamerası.

| Menekşe · helicopter | Menekşe · drone | Menekşe · city |
|---|---|---|
| ![Menekşe helikopter](docs/ekran/temir-havadan-1-menekse.jpg) | ![Menekşe drone](docs/ekran/temir-drone-menekse.jpg) | ![Menekşe şehir](docs/ekran/temir-havadan-2-menekse.jpg) |

| Lacivert · helicopter | Lacivert · drone | Lacivert · city |
|---|---|---|
| ![Lacivert helikopter](docs/ekran/temir-havadan-3-lacivert.jpg) | ![Lacivert drone](docs/ekran/temir-drone-lacivert.jpg) | ![Lacivert şehir](docs/ekran/temir-havadan-4-lacivert.jpg) |

### Menus / Menüler

| Camera modes / Kamera kipleri | Map view, quality, weather / Harita görünümü, kalite, hava |
|---|---|
| ![Kamera kipleri](docs/ekran/temir-menu-kamera.jpg) | ![Ayarlar](docs/ekran/temir-menu-ayarlar.jpg) |

## What is inside

| Folder | What |
|---|---|
| `app/` | Flutter app (iOS + Android): routing UI, voice guidance, settings, 5 languages (tr, en, de, ru, nl) |
| `harita3d/` | three.js map engine, bundled into `app/assets/harita3d/motor.bundle.js` and run in a WebView |
| `harita3d/tools/` | World tests: `eslestir-test.mjs` (route ↔ road matching, 12 cities), `kopru-test.mjs` (bridge continuity, 14 cities) |
| `sunucu/osm-noktalar/` | Scripts that pack OpenStreetMap lane counts (`lanes:forward/backward`) into `harita3d/veri/serit.bin.gz` |
| `sunucu/valhalla/` | Docker setup for a self-hosted Valhalla routing server |

Engine highlights: Viterbi map matching of the route onto the real road graph, per-direction lane model (asymmetric roads,
left-hand traffic), rounded junction corners and curves, bridges/overpasses with continuous deck heights across tiles,
route line that stays on asphalt and the car that follows exactly the painted line.

## Run it

```bash
cd harita3d && npm install && npm run build        # engine → app/assets/harita3d/motor.bundle.js
cd ../app && flutter pub get
flutter run --dart-define=KAPI_ATLA=true           # skips sign-in (no backend needed)
```

Simulated drive for testing (iOS simulator / Android emulator):

```bash
flutter run --dart-define=KAPI_ATLA=true --dart-define=TEST_ROTA=41.0256,28.9741 \
  "--dart-define=TEST_AD=Galata Kulesi" --dart-define=TEST_HIZ=25 --dart-define=TEST_KIP=arac --dart-define=TEST_PALET=menekse
```

Routing uses the public Valhalla server by default; set `--dart-define=ROTA_API=https://your-valhalla` for your own.

Tests: `cd harita3d && node tools/eslestir-test.mjs && node tools/kopru-test.mjs`

## Data and credits

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). `harita3d/veri/serit.bin.gz` is derived from OSM and is under ODbL.
- Vector tiles: [OpenFreeMap](https://openfreemap.org). Routing: [Valhalla](https://github.com/valhalla/valhalla). Weather: [Open-Meteo](https://open-meteo.com).
- 3D: [three.js](https://threejs.org).
- Voice clips are not included; the app falls back to the device's text-to-speech. `app/assets/ses/klip/<lang>/dizin.json` describes the clip format.

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 Kalynda Tech
