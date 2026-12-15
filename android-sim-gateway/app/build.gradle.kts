plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    namespace = "pk.hybridjobs.smsgateway"
    compileSdk = 35
    // Use a separate package so a newly generated debug key cannot overwrite or break
    // the user's already-working APK. The new build can be tested side-by-side.
    defaultConfig { applicationId = "pk.hybridjobs.smsgateway.update"; minSdk = 26; targetSdk = 35; versionCode = 3; versionName = "1.1.1" }
}
