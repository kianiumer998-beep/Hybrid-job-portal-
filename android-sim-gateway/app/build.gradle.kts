plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    namespace = "pk.hybridjobs.smsgateway"
    compileSdk = 35
    defaultConfig { applicationId = "pk.hybridjobs.smsgateway"; minSdk = 26; targetSdk = 35; versionCode = 1; versionName = "1.0.0" }
}
