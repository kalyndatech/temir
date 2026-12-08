# Kalynda Drive rota sunucusu — Valhalla (kotasız, kendi sunucumuz)

Uygulama rotayı `https://rota.kalyndatech.com/route` üzerinden alır (Valhalla JSON API, costing `auto`).
Ücretsiz/kotasız: OSM Türkiye verisi, Hetzner VPS, Cloudflare Tunnel (port açılmaz, TLS Cloudflare'de).

## Dosyalar
| Dosya | Görev |
|---|---|
| `docker-compose.yml` | valhalla (gis-ops imajı, karo üretimi dâhil) + caddy (vekil, başlık denetimi) + cloudflared (Tunnel) |
| `kurulum.sh` | Docker, swap, PBF indirme, ilk karo üretimi, Tunnel, cron, ufw |
| `guncelle.sh` | Haftalık OSM güncellemesi (ETag değişmemişse atlar; başarısızsa eski karolara döner) |
| `Caddyfile` | `X-Kalynda-Uygulama: kalynda-drive` başlığı yoksa 403; yalnız /route, /trace_route, /locate, /height, /status… |

## Kurulum (Serkan — VPS'te)
1. Hetzner Cloud → **CX22** (2 vCPU, 4 GB RAM, 40 GB NVMe, Nürnberg/Helsinki), Ubuntu 24.04. Yalnız SSH anahtarı.
2. `scp sunucu/valhalla/{docker-compose.yml,Caddyfile,kurulum.sh,guncelle.sh} root@VPS:/opt/kalynda-rota/`
3. Cloudflare Zero Trust › Networks › Tunnels › **Create tunnel** `kalynda-drive-rota` → jetonu kopyala.
   Public hostname: `rota.kalyndatech.com` → Service `http://caddy:80`.
4. `ssh root@VPS 'bash /opt/kalynda-rota/kurulum.sh'` → `.env` oluşur; `TUNNEL_TOKEN`'ı yaz; betiği yeniden çalıştır.
5. Karo üretimi (Türkiye PBF ~600 MB → ~2,5 GB karo) ilk sefer **40–90 dk**. `docker logs -f valhalla`.
6. Test: `curl -s -H 'X-Kalynda-Uygulama: kalynda-drive' https://rota.kalyndatech.com/status`

## Kapasite ve maliyet
- **CX22 yeterli**: Türkiye karoları ~2,5 GB disk, çalışırken ~1,2 GB RAM; karo üretiminde 3–3,5 GB (4 GB swap ile güvenli).
  2 vCPU'da `auto` rota isteği 300 km için ~80–200 ms; saniyede ~15–25 rota. 10 bin aktif kullanıcıya rahat yeter.
- **Maliyet**: CX22 ≈ **4,35 €/ay** (+%19 KDV yoksa Hetzner'e fatura bilgisi girilir), trafik 20 TB dâhil. Cloudflare Tunnel ücretsiz.
  Toplam ≈ 4–5 €/ay. Karşılaştırma: Mapbox/Google Directions 1 milyon istek ≈ 5 $/1000 → aylık yüzlerce dolar.
- Büyürse: CX32 (8 GB, 8,5 €/ay) ya da iki VPS + Cloudflare Load Balancer. Avrupa/komşu ülkeler için PBF'yi `europe/turkey` yerine
  bölge listesine çevir (RAM ihtiyacı artar: Avrupa tamamı ≥ 32 GB; şimdilik yalnız Türkiye — yurt dışı kapalı).

## Güvenlik / istek sınırı
- Dışarıya açık port yok (Tunnel). Caddy yalnız uygulama başlığıyla gelen istekleri geçirir; diğerleri 403.
  Başlık gizli değildir (APK'dan okunabilir); amaç bot/tarayıcı gürültüsünü kesmek.
- Gerçek hız sınırı **Cloudflare WAF › Rate limiting**: `rota.kalyndatech.com` için IP başına 120 istek/dk, aşımda 429 (ücretsiz planda 1 kural).
  İstenirse ek: WAF kuralı `not http.request.headers["x-kalynda-uygulama"][0] eq "kalynda-drive"` → Block (Caddy'ye hiç gelmez).
- Valhalla `service_limits` varsayılanları (auto: 50 konum, 5 000 km) yeterli; Caddy gövdeyi 256 KB ile sınırlar.

## Alternatif imaj
`ghcr.io/valhalla/valhalla:latest` yalnız motor içerir; karo üretimi elle:
```
docker run --rm -v $PWD/custom_files:/data ghcr.io/valhalla/valhalla:latest \
  bash -c "valhalla_build_config --mjolnir-tile-dir /data/valhalla_tiles --mjolnir-tile-extract /data/valhalla_tiles.tar > /data/valhalla.json && \
           valhalla_build_tiles -c /data/valhalla.json /data/turkey-latest.osm.pbf && valhalla_build_extract -c /data/valhalla.json -v"
```

## Uygulama tarafı (lib/rota — diğer ajan)
- `POST https://rota.kalyndatech.com/route` gövde: `{"locations":[{"lat","lon"}…],"costing":"auto","costing_options":{"auto":{"use_tolls":0.5}},"units":"kilometers","language":"tr-TR","directions_options":{"units":"kilometers"}}`
- Başlık: `X-Kalynda-Uygulama: kalynda-drive`. Yanıt: `trip.legs[].shape` (polyline6), `maneuvers[]` (sesli yönlendirme metni Valhalla'nın tr-TR sözlüğünden).
- Çevrimdışı/yedek: sunucu yanıt vermezse uygulama OSRM demo'ya değil, önbelleğe düşer (kota kuralı: üçüncü taraf API yok).
