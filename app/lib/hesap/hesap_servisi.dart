import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sign_in_with_apple/sign_in_with_apple.dart';

/// Kalynda Drive hesap sunucusu (worker/, Cloudflare). Uygulama YALNIZ /api/* uçlarını kullanır;
/// /yonetim/* Kalynda Yönetim'den açılır, kullanıcı görmez.
/// Derlemede: --dart-define=HESAP_API=https://... (varsayılan canlı sunucu).
const kHesapApi = String.fromEnvironment('HESAP_API', defaultValue: 'https://drive-api.kalyndatech.com');

/// Google ile giriş istemci kimlikleri (gizli değil, yalnız kimlik). Boş ise Google düğmesi görünmez.
/// --dart-define=GOOGLE_WEB_CLIENT_ID=... --dart-define=GOOGLE_IOS_CLIENT_ID=...
const kGoogleWebClientId = String.fromEnvironment('GOOGLE_WEB_CLIENT_ID');
const kGoogleIosClientId = String.fromEnvironment('GOOGLE_IOS_CLIENT_ID');
/// YALNIZ debug derlemede (`--dart-define=KAPI_ATLA=true`): sunucu olmadan ekranları denemek için yerel sahte hesap.
/// Sürüm derlemesinde kDebugMode false olduğundan etkisizdir; yenile()/eşitleme sunucuya gitmez.
const bool kKapiAtla = !kReleaseMode && bool.fromEnvironment('KAPI_ATLA');   // debug + profile (hız ölçümü); yayında asla

const kGizlilikUrl = 'https://www.kalyndatech.com/privacy/temir';
const kKosullarUrl = 'https://www.kalyndatech.com/terms';

class Hesap {
  final Map<String, dynamic> v;
  Hesap(this.v);
  String get hesapUuid => (v['hesap_uuid'] as String?) ?? '';
  String? get id => v['id'] == null ? null : '${v['id']}';
  String? get ad => v['ad'] as String?;
  String? get eposta => v['eposta'] as String?;
  bool get epostaGizli => v['eposta_gizli'] == true;
  bool get apple => v['apple'] == true;
  bool get google => v['google'] == true;
  String get plan => (v['plan'] as String?) ?? 'ucretsiz';
  int? get planBitis => (v['plan_bitis'] as num?)?.toInt();
  bool get bulutYedek => v['bulut_yedek'] != false;
}

class HesapHatasi implements Exception {
  final String kod;
  final int durum;
  HesapHatasi(this.kod, [this.durum = 0]);
  @override
  String toString() => 'HesapHatasi($kod, $durum)';
}

/// Uygulamaya giden yönetim ayarları (GET /api/ayar).
class UygulamaAyari {
  final String asgariSurum, duyuru;
  final bool bakim, apple, google;
  const UygulamaAyari({this.asgariSurum = '0', this.duyuru = '', this.bakim = false, this.apple = true, this.google = true});
  factory UygulamaAyari.json(Map<String, dynamic> j) => UygulamaAyari(
        asgariSurum: (j['asgari_surum'] as String?) ?? '0',
        duyuru: (j['duyuru'] as String?) ?? '',
        bakim: j['bakim'] == true,
        apple: (j['giris'] as Map?)?['apple'] != false,
        google: (j['giris'] as Map?)?['google'] != false,
      );
}

String yeniUuid() {
  final r = math.Random.secure();
  final b = List<int>.generate(16, (_) => r.nextInt(256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  final h = b.map((x) => x.toRadixString(16).padLeft(2, '0')).join();
  return '${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}';
}

class HesapServisi {
  HesapServisi._();
  static final instance = HesapServisi._();

  static const _depo = FlutterSecureStorage(iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock));
  static const _jetonAnahtar = 'drive_hesap_jeton';
  static const _profilAnahtar = 'hesap_profil';

  /// Oturum açık ise hesap; değilse null. Ekranlar dinler.
  final hesap = ValueNotifier<Hesap?>(null);
  /// baslat() bitti mi (kapı bunu bekler; kayıtlı oturum varsa kapı hiç görünmez).
  final hazir = ValueNotifier<bool>(false);
  UygulamaAyari ayar = const UygulamaAyari();
  /// Hesap sunucusu yanıt verdi mi (/api/ayar 200). Vermediyse Hesabım'da giriş düğmesi gösterilmez: giriş isteğe bağlı,
  /// sunucusuz giriş denemesi yalnız hata gösterirdi (mağaza incelemesi 2.1).
  bool sunucuVar = false;

  String? _jeton;
  String _surum = '';
  String? _cihazId;
  bool _basladi = false;

  bool get girisli => _jeton != null && hesap.value != null;
  String? get cihazId => _cihazId;
  String get uygulamaSurumu => _surum;
  Map<String, String> get yetkiBasligi => {if (_jeton != null) 'Authorization': 'Bearer $_jeton', 'X-Uygulama-Surum': _surum};

  /// Google: derlemede kimlik var + sunucuda açık. iOS'ta iOS kimliği de gerekir.
  bool get googleAcik => kGoogleWebClientId.isNotEmpty && ayar.google && (Platform.isAndroid || kGoogleIosClientId.isNotEmpty);
  /// Apple yalnız iOS (Apple 4.8: başka sosyal giriş varsa Apple da şart).
  bool get appleAcik => Platform.isIOS && ayar.apple;

  Future<void> baslat() async {
    if (_basladi) return;
    _basladi = true;
    final p = await SharedPreferences.getInstance();
    _cihazId = p.getString('cihaz_id');
    if (_cihazId == null) {
      _cihazId = yeniUuid();
      await p.setString('cihaz_id', _cihazId!);
    }
    try { _surum = (await PackageInfo.fromPlatform()).version; } catch (_) {}
    try { _jeton = await _depo.read(key: _jetonAnahtar); } catch (_) { _jeton = null; }
    if (kKapiAtla) {
      _jeton = 'yerel-test';
      hesap.value = Hesap({'hesap_uuid': 'yerel-test', 'ad': 'Test Sürücü', 'eposta': 'test@yerel', 'plan': 'ucretsiz'});
      hazir.value = true;
      return;
    }
    final kayitli = p.getString(_profilAnahtar);
    if (_jeton != null && kayitli != null) {
      try { hesap.value = Hesap(jsonDecode(kayitli) as Map<String, dynamic>); } catch (_) {}
    }
    await ayarYukle().timeout(const Duration(seconds: 4), onTimeout: () {});
    hazir.value = true;
    if (_jeton != null) unawaited(yenile());
  }

  Future<void> ayarYukle() async {
    try {
      final r = await http.get(Uri.parse('$kHesapApi/api/ayar')).timeout(const Duration(seconds: 10));
      if (r.statusCode == 200) {
        ayar = UygulamaAyari.json(jsonDecode(r.body) as Map<String, dynamic>);
        sunucuVar = true;
      }
    } catch (_) {}
  }

  Map<String, String> get _baslik => {
        'Content-Type': 'application/json',
        'X-Uygulama-Surum': _surum,
        'X-Uygulama': 'kalynda-drive',
        if (_jeton != null) 'Authorization': 'Bearer $_jeton',
      };

  /// Oturumlu istek. 401 → yerel oturum kapanır (sunucu askıya aldı / silindi / süresi doldu).
  Future<dynamic> istek(String yontem, String yol, {Object? govde, Duration zaman = const Duration(seconds: 30)}) async {
    final u = Uri.parse('$kHesapApi$yol');
    final b = govde == null ? null : jsonEncode(govde);
    late http.Response r;
    try {
      r = await switch (yontem) {
        'GET' => http.get(u, headers: _baslik),
        'DELETE' => http.delete(u, headers: _baslik, body: b),
        _ => http.post(u, headers: _baslik, body: b),
      }.timeout(zaman);
    } on TimeoutException {
      throw HesapHatasi('zaman_asimi');
    } on SocketException {
      throw HesapHatasi('baglanti_yok');
    } on http.ClientException {
      throw HesapHatasi('baglanti_yok');
    }
    if (r.statusCode == 401 && _jeton != null) {
      await _yerelCikis();
      throw HesapHatasi('oturum_yok', 401);
    }
    final ct = r.headers['content-type'] ?? '';
    final j = ct.contains('json') ? jsonDecode(utf8.decode(r.bodyBytes)) : utf8.decode(r.bodyBytes);
    if (r.statusCode >= 400) throw HesapHatasi(j is Map ? (j['hata'] as String? ?? 'hata') : 'hata', r.statusCode);
    return j;
  }

  Future<void> _profilYaz(Map<String, dynamic> h) async {
    hesap.value = Hesap(h);
    (await SharedPreferences.getInstance()).setString(_profilAnahtar, jsonEncode(h));
  }

  Future<void> yenile() async {
    if (_jeton == null) return;
    try {
      final j = await istek('GET', '/api/hesap/ben') as Map<String, dynamic>;
      await _profilYaz(j['hesap'] as Map<String, dynamic>);
      if (j['ayar'] is Map) ayar = UygulamaAyari.json((j['ayar'] as Map).cast<String, dynamic>());
    } on HesapHatasi catch (_) {
      // Ağ yoksa kayıtlı profille devam
    }
  }

  Map<String, Object?> get cihazBilgisi => {
        'cihaz_id': _cihazId,
        'platform': Platform.isIOS ? 'ios' : 'android',
        'os_surum': Platform.operatingSystemVersion,
        'surum': _surum,
        'dil': Platform.localeName.split('_').first,
      };

  Future<void> _girisBitir(String yol, Map<String, Object?> govde) async {
    final j = await istek('POST', yol, govde: {...govde, ...cihazBilgisi}) as Map<String, dynamic>;
    _jeton = j['jeton'] as String;
    await _depo.write(key: _jetonAnahtar, value: _jeton);
    await _profilYaz(j['hesap'] as Map<String, dynamic>);
  }

  /// E-posta ile giriş: 1) kod iste 2) kodla gir. Hata: HesapHatasi('gecersiz_eposta' | 'cok_fazla_deneme' | 'gecersiz_kod').
  Future<void> epostaKodIste(String eposta, String dil) async {
    await istek('POST', '/api/hesap/eposta/kod', govde: {'eposta': eposta.trim(), 'dil': dil});
  }

  Future<void> epostaIleGir(String eposta, String kod) async {
    await _girisBitir('/api/hesap/eposta/dogrula', {'eposta': eposta.trim(), 'kod': kod.trim()});
  }

  /// Apple ile giriş. İptal edilirse false (hata değil).
  Future<bool> appleIleGir() async {
    try {
      final k = await SignInWithApple.getAppleIDCredential(scopes: [AppleIDAuthorizationScopes.email, AppleIDAuthorizationScopes.fullName]);
      if (k.identityToken == null) throw HesapHatasi('kimlik_alinamadi');
      final ad = [k.givenName, k.familyName].whereType<String>().where((s) => s.isNotEmpty).join(' ');
      await _girisBitir('/api/hesap/apple', {'jeton': k.identityToken, if (ad.isNotEmpty) 'ad': ad});
      return true;
    } on SignInWithAppleAuthorizationException catch (e) {
      if (e.code == AuthorizationErrorCode.canceled) return false;
      throw HesapHatasi('apple_${e.code.name}');
    }
  }

  bool _googleHazir = false;
  Future<bool> googleIleGir() async {
    final g = GoogleSignIn.instance;
    if (!_googleHazir) {
      await g.initialize(clientId: Platform.isIOS ? kGoogleIosClientId : null, serverClientId: kGoogleWebClientId);
      _googleHazir = true;
    }
    try {
      final h = await g.authenticate(scopeHint: const ['email']);
      final idToken = h.authentication.idToken;
      if (idToken == null) throw HesapHatasi('kimlik_alinamadi');
      await _girisBitir('/api/hesap/google', {'jeton': idToken, 'ad': h.displayName});
      return true;
    } on GoogleSignInException catch (e) {
      if (e.code == GoogleSignInExceptionCode.canceled) return false;
      throw HesapHatasi('google_${e.code.name}');
    }
  }

  Future<void> profilKaydet(Map<String, Object?> alanlar) async {
    final j = await istek('POST', '/api/hesap/profil', govde: alanlar) as Map<String, dynamic>;
    await _profilYaz(j['hesap'] as Map<String, dynamic>);
  }

  Future<void> _yerelCikis() async {
    _jeton = null;
    hesap.value = null;
    try { await _depo.delete(key: _jetonAnahtar); } catch (_) {}
    final p = await SharedPreferences.getInstance();
    await p.remove(_profilAnahtar);
    if (_googleHazir) {
      try { await GoogleSignIn.instance.signOut(); } catch (_) {}
    }
  }

  /// Cihazdaki yolculuk/fiş/dashcam kayıtları SİLİNMEZ; yalnız bulut bağlantısı kapanır.
  Future<void> cikis() async {
    try { await istek('POST', '/api/hesap/cikis', govde: const {}); } catch (_) {}
    await _yerelCikis();
  }

  /// Hesap ve buluttaki tüm veri silinir (Apple 5.1.1(v)). Cihazdaki kayıtlar kalır.
  Future<void> hesabiSil() async {
    await istek('DELETE', '/api/hesap', govde: const {'onay': true});
    await _yerelCikis();
  }

  /// Uygulama sürümü yönetimde girilen asgari sürümün altında mı?
  bool get guncellemeGerekli {
    List<int> par(String s) => s.split('.').map((x) => int.tryParse(x) ?? 0).toList();
    final a = par(_surum.isEmpty ? '0' : _surum), b = par(ayar.asgariSurum);
    for (var i = 0; i < 3; i++) {
      final x = i < a.length ? a[i] : 0, y = i < b.length ? b[i] : 0;
      if (x != y) return x < y;
    }
    return false;
  }
}
