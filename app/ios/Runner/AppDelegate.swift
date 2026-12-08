import Flutter
import UIKit
import Vision

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    // Fiş OCR köprüsü: Apple Vision, cihaz üstü (kalynda_drive/ocr → tani{yol})
    let kanal = FlutterMethodChannel(name: "kalynda_drive/ocr", binaryMessenger: engineBridge.applicationRegistrar.messenger())
    kanal.setMethodCallHandler { call, result in
      guard call.method == "tani", let args = call.arguments as? [String: Any], let yol = args["yol"] as? String else {
        result(FlutterMethodNotImplemented); return
      }
      OcrVision.tani(yol: yol) { satirlar, hata in
        if let hata = hata { result(FlutterError(code: "ocr", message: hata, details: nil)) } else { result(satirlar) }
      }
    }
  }
}

enum OcrVision {
  /// Görüntüdeki metin satırlarını üstten alta sıralı döndürür.
  static func tani(yol: String, bitti: @escaping ([String], String?) -> Void) {
    guard let img = UIImage(contentsOfFile: yol), let cg = img.cgImage else { bitti([], "goruntu_okunamadi"); return }
    let istek = VNRecognizeTextRequest { req, err in
      if let err = err { DispatchQueue.main.async { bitti([], err.localizedDescription) }; return }
      let gozlemler = (req.results as? [VNRecognizedTextObservation]) ?? []
      // Vision koordinatları sol-alt kökenli, normalize: y büyük = üstte. Önce satır (y), sonra x.
      let sirali = gozlemler.sorted { a, b in
        let ay = a.boundingBox.midY, by = b.boundingBox.midY
        if abs(ay - by) > 0.012 { return ay > by }
        return a.boundingBox.minX < b.boundingBox.minX
      }
      // Aynı satırdaki parçaları birleştir (fişte "TOPLAM" solda, tutar sağda)
      var satirlar: [String] = []
      var sonY: CGFloat = -1
      for g in sirali {
        guard let m = g.topCandidates(1).first?.string else { continue }
        if sonY >= 0 && abs(g.boundingBox.midY - sonY) <= 0.012, let son = satirlar.popLast() {
          satirlar.append(son + "  " + m)
        } else {
          satirlar.append(m)
        }
        sonY = g.boundingBox.midY
      }
      DispatchQueue.main.async { bitti(satirlar, nil) }
    }
    istek.recognitionLevel = .accurate
    istek.usesLanguageCorrection = false   // fişte sayılar ve kısaltmalar; dil düzeltmesi bozar
    istek.recognitionLanguages = ["tr-TR", "en-US", "de-DE"]
    let orient = CGImagePropertyOrientation(img.imageOrientation)
    let handler = VNImageRequestHandler(cgImage: cg, orientation: orient, options: [:])
    DispatchQueue.global(qos: .userInitiated).async {
      do { try handler.perform([istek]) } catch { DispatchQueue.main.async { bitti([], error.localizedDescription) } }
    }
  }
}

extension CGImagePropertyOrientation {
  init(_ o: UIImage.Orientation) {
    switch o {
    case .up: self = .up
    case .down: self = .down
    case .left: self = .left
    case .right: self = .right
    case .upMirrored: self = .upMirrored
    case .downMirrored: self = .downMirrored
    case .leftMirrored: self = .leftMirrored
    case .rightMirrored: self = .rightMirrored
    @unknown default: self = .up
    }
  }
}
