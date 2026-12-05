plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.farazhonar.alarm"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.farazhonar.alarm"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
        // آدرس سرور حضور و غیاب (بدون اسلش آخر)
        buildConfigField("String", "BASE_URL", "\"https://attendance.farazhonar.com\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // برای نصب لوکال با کلید debug امضا می‌شود (بدون نیاز به keystore)
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true; buildConfig = true }
    composeOptions { kotlinCompilerExtensionVersion = "1.5.8" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.activity:activity-compose:1.8.2")
    implementation(platform("androidx.compose:compose-bom:2024.02.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")

    testImplementation("junit:junit:4.13.2")
    // android.jar فقط نسخه‌ی خالی org.json دارد؛ برای تست Scheduler.parse نسخه‌ی واقعی لازم است (فقط تست، داخل APK نیست)
    testImplementation("org.json:json:20231013")
}
