import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:vector_map_tiles/vector_map_tiles.dart';

/// 2D altlık: OpenFreeMap vektör karoları (OSM verisi, anahtarsız, kotasız — Serkan "ücretsiz + sınırsız").
/// Gündüz "liberty", gece "fiord" (koyu lacivert; siyah yok). Esri kaldırıldı (ticari kullanım ArcGIS hesabı ister).
/// Stil bir kez indirilir, uygulama boyunca önbellekte; karolar diskte önbelleklenir.
class VektorAltlik {
  VektorAltlik._();
  static final _stiller = <bool, Future<Style>>{};

  static Future<Style> stil(bool gece) => _stiller.putIfAbsent(
        gece,
        () => StyleReader(uri: gece ? 'https://tiles.openfreemap.org/styles/fiord' : 'https://tiles.openfreemap.org/styles/liberty').read(),
      );

  /// flutter_map katmanı (FlutterMap children içinde). Stil yüklenene dek boş.
  /// Açılışta iki stili de indir (gece/gündüz geçişi anında olsun).
  static void onYukle() { stil(false); stil(true); }

  static Widget katman(bool gece) => FutureBuilder<Style>(
        key: ValueKey('altlik-$gece'),   // tema değişince yeni durum: eski stil verisi taşınmaz
        future: stil(gece),
        builder: (_, s) {
          if (s.hasError && kDebugMode) debugPrint('[altlik] ${gece ? 'fiord' : 'liberty'} stil hatası: ${s.error}');
          final st = s.data;
          if (st == null) return const SizedBox.shrink();
          return VectorTileLayer(
            key: ValueKey(gece),
            theme: st.theme,
            sprites: st.sprites,
            tileProviders: st.providers,
            maximumZoom: 19,
            layerMode: VectorTileLayerMode.vector,
          );
        },
      );

  static const atif = '© OpenStreetMap · OpenFreeMap · GHSL © EU JRC';
}
