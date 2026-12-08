# OSM nokta paketi (Türkiye) — trafik ışığı, yaya geçidi, durak, dur, hemzemin geçit, hız sınırı
Kotasız kaynak: istemci yalnız bizim R2'mizden okur (`https://veri.kalyndatech.com/tr/nokta/12/{x}/{y}.json`), Overpass yok.
- `cikar.sh`: Geofabrik turkey-latest.osm.pbf (~500 MB) → osmium süzgeç → `karola.mjs` z12 karo JSON (gzip) → `yukle.mjs` R2.
- R2: bucket `kalynda-drive-veri`, özel alan adı `veri.kalyndatech.com` (Cloudflare panelinden; R2 çıkış ücretsiz). CORS: GET, Origin *.
- Haftalık cron: `cron.txt`. Çalıştırma Serkan'ın onayıyla (osmium + wrangler girişi gerekir).
Karo biçimi: `{"n":[[lat,lng,"isik"|"yaya"|"durak"|"dur"|"tren"|"kamera"|"okul",ek?],…],"y":[[lat,lng,maxspeed],…]}`.
