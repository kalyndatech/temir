// Paket giriş noktası (esbuild → app/assets/harita3d/motor.bundle.js, IIFE). WKWebView file:// altında ES modülü
// yüklemediği için motor tek klasik betik olarak gömülür. window.KD kurulur, Flutter'a {t:'hazir'} gider.
import { kur, gonder } from './motor.js';

function baslat() {
  try {
    kur(document.getElementById('sahne'));
    gonder({ t: 'hazir' });
  } catch (e) {
    console.error(e);
    gonder({ t: 'hata', mesaj: String(e?.message || e) });
  }
}
window.addEventListener('error', (e) => gonder({ t: 'hata', mesaj: String(e.message) }));
window.addEventListener('unhandledrejection', (e) => gonder({ t: 'hata', mesaj: String(e.reason?.message || e.reason) }));
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', baslat); else baslat();
// Tarayıcı testi (test.html) için
window.KDmotor = { kur, gonder };
