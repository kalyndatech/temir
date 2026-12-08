import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Play yükleme imzası (7 Ara 2026): yol/parola local.properties'te (git dışı), anahtar kalynda-secrets/temir-upload.jks
val yerelAyar = Properties().apply {
    rootProject.file("local.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}

android {
    namespace = "com.kalynda.kalynda_drive"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.kalynda.kalynda_drive"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        // camera / google_mlkit_text_recognition / google_sign_in 7 için en az 24
        minSdk = maxOf(24, flutter.minSdkVersion)
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        create("release") {
            val yol = yerelAyar.getProperty("keystore.path")
            if (yol != null) {
                storeFile = file(yol)
                storePassword = yerelAyar.getProperty("keystore.password")
                keyAlias = yerelAyar.getProperty("keystore.alias")
                keyPassword = yerelAyar.getProperty("keystore.password")
            }
        }
    }

    buildTypes {
        release {
            // Anahtar yoksa (başka makine) debug imzasıyla derlenir; mağazaya yalnız yükleme anahtarlı AAB gider
            signingConfig = if (yerelAyar.getProperty("keystore.path") != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    // Fiş OCR (paketli Latin model, cihaz üstü)
    implementation("com.google.mlkit:text-recognition:16.0.1")
}
