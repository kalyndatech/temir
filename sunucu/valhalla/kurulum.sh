#!/usr/bin/env bash
# Kalynda Drive rota sunucusu kurulumu — Hetzner CX22 (Ubuntu 24.04). Bu betik VPS'te root olarak çalıştırılır.
# BU DEPODAN ÇALIŞTIRILMAZ. Adımlar: Docker → dizinler → Türkiye PBF indirme → Valhalla karo üretimi → Caddy/Tunnel → haftalık cron.
set -euo pipefail

KOK=/opt/kalynda-rota
PBF_URL=https://download.geofabrik.de/europe/turkey-latest.osm.pbf

echo "== 1) Docker"
if ! command -v docker >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi

echo "== 2) Dizinler"
mkdir -p "$KOK/custom_files" "$KOK/yedek"
cd "$KOK"
# Bu dizindeki docker-compose.yml, Caddyfile, guncelle.sh buraya kopyalanmış olmalı (scp ile)
for f in docker-compose.yml Caddyfile guncelle.sh; do
  [ -f "$KOK/$f" ] || { echo "EKSİK: $KOK/$f — depodan kopyala (scp sunucu/valhalla/$f root@VPS:$KOK/)"; exit 1; }
done
chmod +x "$KOK/guncelle.sh"

echo "== 3) .env (Cloudflare Tunnel jetonu)"
if [ ! -f "$KOK/.env" ]; then
  cat > "$KOK/.env" <<'EOF'
# Cloudflare Zero Trust › Networks › Tunnels › Create tunnel "kalynda-drive-rota" → jetonu buraya
TUNNEL_TOKEN=DOLDUR
UYGULAMA_BASLIK=kalynda-drive
EOF
  chmod 600 "$KOK/.env"
  echo "   $KOK/.env oluşturuldu — TUNNEL_TOKEN'ı doldur, sonra betiği yeniden çalıştır."
  exit 0
fi
grep -q "TUNNEL_TOKEN=DOLDUR" "$KOK/.env" && { echo "TUNNEL_TOKEN doldurulmamış: $KOK/.env"; exit 1; }

echo "== 4) Türkiye OSM PBF (~600 MB)"
if [ ! -f "$KOK/custom_files/turkey-latest.osm.pbf" ]; then
  curl -L --retry 5 --retry-delay 10 -o "$KOK/custom_files/turkey-latest.osm.pbf.part" "$PBF_URL"
  mv "$KOK/custom_files/turkey-latest.osm.pbf.part" "$KOK/custom_files/turkey-latest.osm.pbf"
fi

echo "== 5) Swap (CX22 4 GB RAM: karo üretimi + yükseklik verisi için 4 GB swap güvenli)"
if [ ! -f /swapfile ]; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== 6) Valhalla karo üretimi (ilk sefer 40–90 dk; sonra docker compose up anında açılır)"
docker compose pull
docker compose up -d valhalla
echo "   Karo üretimi arka planda: docker logs -f valhalla  —  'Found config file' + 'serving tiles' görünce hazır."
echo "   Bitince: curl -s localhost:8002/status"

echo "== 7) Caddy + Cloudflare Tunnel"
docker compose up -d caddy cloudflared
echo "   Zero Trust › Tunnel › Public hostname: rota.kalyndatech.com → http://caddy:80 (ya da http://localhost:8080)"

echo "== 8) Haftalık güncelleme (Pazar 03:30; Geofabrik günlük yeniler, haftalık yeter)"
( crontab -l 2>/dev/null | grep -v guncelle.sh; echo "30 3 * * 0 $KOK/guncelle.sh >> $KOK/guncelle.log 2>&1" ) | crontab -

echo "== 9) Güvenlik duvarı: yalnız SSH (Tunnel dışa port açmaz)"
if command -v ufw >/dev/null 2>&1; then
  ufw allow OpenSSH >/dev/null; ufw --force enable >/dev/null
fi

echo "Kurulum tamam. Test (başlık zorunlu):"
echo "  curl -s -H 'X-Kalynda-Uygulama: kalynda-drive' 'https://rota.kalyndatech.com/status'"
echo "  curl -s -H 'X-Kalynda-Uygulama: kalynda-drive' 'https://rota.kalyndatech.com/route' --data '{\"locations\":[{\"lat\":36.713,\"lon\":28.792},{\"lat\":36.855,\"lon\":28.270}],\"costing\":\"auto\",\"units\":\"kilometers\",\"language\":\"tr-TR\"}'"
