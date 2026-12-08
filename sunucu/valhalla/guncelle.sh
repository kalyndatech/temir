#!/usr/bin/env bash
# Haftalık OSM güncellemesi: yeni Türkiye PBF indir → karoları yeniden üret → Valhalla'yı yeniden başlat.
# Cron: 30 3 * * 0 (kurulum.sh ekler). Yeni PBF değişmemişse (ETag aynı) hiçbir şey yapmaz.
set -euo pipefail
KOK=/opt/kalynda-rota
PBF_URL=https://download.geofabrik.de/europe/turkey-latest.osm.pbf
cd "$KOK"

echo "[$(date -Is)] güncelleme başlıyor"
# Değişiklik denetimi: uzak ETag/boyut
yeni=$(curl -sI "$PBF_URL" | awk 'tolower($1)=="etag:"{print $2}' | tr -d '\r"')
eski=$(cat "$KOK/.pbf_etag" 2>/dev/null || true)
if [ -n "$yeni" ] && [ "$yeni" = "$eski" ]; then
  echo "PBF değişmemiş ($yeni); çıkılıyor."; exit 0
fi

curl -L --retry 5 --retry-delay 30 -o custom_files/turkey-latest.osm.pbf.part "$PBF_URL"
# Eski karoları yedekle (başarısız üretimde geri dönüş)
if [ -d custom_files/valhalla_tiles ]; then
  rm -rf yedek/valhalla_tiles.onceki
  cp -a custom_files/valhalla_tiles yedek/valhalla_tiles.onceki
  cp -a custom_files/valhalla_tiles.tar yedek/ 2>/dev/null || true
fi
mv custom_files/turkey-latest.osm.pbf.part custom_files/turkey-latest.osm.pbf
echo "$yeni" > "$KOK/.pbf_etag"

# gis-ops imajı: force_rebuild=True ile PBF yeniden işlenir
docker compose stop valhalla
docker compose run --rm -e force_rebuild=True -e use_tiles_ignore_pbf=False valhalla || {
  echo "Karo üretimi BAŞARISIZ; eski karolar geri alınıyor"
  rm -rf custom_files/valhalla_tiles && cp -a yedek/valhalla_tiles.onceki custom_files/valhalla_tiles
  cp -a yedek/valhalla_tiles.tar custom_files/ 2>/dev/null || true
}
docker compose up -d valhalla
sleep 20
curl -fs http://localhost:8080/status -H "X-Kalynda-Uygulama: ${UYGULAMA_BASLIK:-kalynda-drive}" >/dev/null && echo "sağlık OK" || echo "UYARI: sağlık denetimi başarısız"
docker image prune -f >/dev/null
echo "[$(date -Is)] güncelleme bitti"
