import java.net.URI

plugins {
    id("com.android.application")
}

val staffAppId = (project.findProperty("staffAppId") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "com.aistudio.arslandojo.coach"

val staffAppName = (project.findProperty("staffAppName") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "مربی ارسلان دوجو"

val staffStartUrl = (project.findProperty("staffStartUrl") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "https://arsalandojo.onrender.com/coach/"

val staffAllowedHost = (project.findProperty("staffAllowedHost") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: runCatching { URI(staffStartUrl).host }.getOrNull()
    ?: "arsalandojo.onrender.com"

val staffAccentHex = (project.findProperty("staffAccentHex") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "#6D28D9"

val staffVersionCode = (project.findProperty("staffVersionCode") as String?)
    ?.toIntOrNull()
    ?: 1

val staffVersionName = (project.findProperty("staffVersionName") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "1.0.0"

val staffKeystorePath = (project.findProperty("staffKeystorePath") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "${rootDir}/../debug.keystore"

val staffKeystorePassword = (project.findProperty("staffKeystorePassword") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "android"

val staffKeyAlias = (project.findProperty("staffKeyAlias") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "androiddebugkey"

val staffKeyPassword = (project.findProperty("staffKeyPassword") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: "android"

fun escapeJavaString(raw: String): String =
    raw.replace("\\", "\\\\").replace("\"", "\\\"")

android {
    namespace = "com.arsalandojo.staff"
    compileSdk = 36

    defaultConfig {
        applicationId = staffAppId
        minSdk = 24
        targetSdk = 36
        versionCode = staffVersionCode
        versionName = staffVersionName

        resValue("string", "app_name", staffAppName)
        buildConfigField("String", "START_URL", "\"${escapeJavaString(staffStartUrl)}\"")
        buildConfigField("String", "ALLOWED_HOST", "\"${escapeJavaString(staffAllowedHost.lowercase())}\"")
        buildConfigField("String", "ACCENT_HEX", "\"${escapeJavaString(staffAccentHex)}\"")
    }

    signingConfigs {
        create("staffConfig") {
            storeFile = file(staffKeystorePath)
            storePassword = staffKeystorePassword
            keyAlias = staffKeyAlias
            keyPassword = staffKeyPassword
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("staffConfig")
        }
        debug {
            signingConfig = signingConfigs.getByName("staffConfig")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    buildFeatures {
        buildConfig = true
        resValues = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity-ktx:1.10.1")
}
