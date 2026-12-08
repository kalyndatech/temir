# Contributing to Temir

Thank you for helping! Temir is MIT-licensed; by sending a pull request you agree your contribution is released under the same license.

1. Fork the repository and create a branch.
2. Engine changes live in `harita3d/src`. Rebuild with `cd harita3d && npm run build` and commit the regenerated `app/assets/harita3d/motor.bundle.js`.
3. Run the world tests before opening a PR:
   `node harita3d/tools/eslestir-test.mjs` and `node harita3d/tools/kopru-test.mjs` — both must print a clean result.
4. For visual changes, attach simulator/emulator screenshots (day and night palette).
5. Every user-facing text must exist in all five languages (tr, en, de, ru, nl).

Design rules of the map: nothing is drawn floating in the air (no 3D signs, poles or arrows on roads), roads and route are painted
onto the ground, curves are smooth, and the route line never leaves the asphalt.

Türkçe: Katkı için depoyu çatallayın (fork), dal açın, testleri çalıştırıp çekme isteği (PR) gönderin. Kullanıcıya görünen her metin beş dilde olmalı.
