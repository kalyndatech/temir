#!/usr/bin/env bash
# Türkiye OSM'den navigasyon noktaları paketi (trafik ışığı, yaya geçidi, durak, dur levhası, hız sınırı) → z12 karo JSON → R2.
# Kotasız: istemci yalnız bizim R2'mizden okur (https://veri.kalyndatech.com/tr/nokta/12/{x}/{y}.json), Overpass kullanılmaz.
# Gerekli: osmium-tool (brew install osmium-tool), node ≥ 18, wrangler (R2 yükleme). Haftalık: cron.txt
set -euo pipefail
cd "$(dirname "$0")"
PBF=turkey-latest.osm.pbf
curl -sSL -z "$PBF" -o "$PBF" https://download.geofabrik.de/europe/turkey-latest.osm.pbf
# 1) düğümler: ışık, yaya geçidi, durak, dur
osmium tags-filter -o noktalar.osm.pbf --overwrite "$PBF" \
  n/highway=traffic_signals n/highway=crossing n/highway=stop n/highway=bus_stop n/public_transport=platform n/railway=level_crossing \
  n/highway=speed_camera n/amenity=school nw/amenity=school
osmium export -o noktalar.geojsonseq -f geojsonseq --overwrite --geometry-types=point,polygon noktalar.osm.pbf
# 2) yollar: maxspeed etiketli (orta nokta + değer)
osmium tags-filter -o hiz.osm.pbf --overwrite "$PBF" w/maxspeed
osmium export -o hiz.geojsonseq -f geojsonseq --overwrite --geometry-types=linestring hiz.osm.pbf
# 3) z12 karolara böl + gzip
node karola.mjs noktalar.geojsonseq hiz.geojsonseq cikti/
# 4) R2'ye yükle (yalnız değişenler): bucket kalynda-drive-veri, önek tr/nokta/
node yukle.mjs cikti/ tr/nokta
echo "bitti: $(find cikti -name '*.json' | wc -l) karo"
