# BrathaMatu Android app (TWA)

The Android app is a **Trusted Web Activity (TWA)** built with
[Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap). It wraps the
production BrathaMatu PWA (`https://communitygroup.co.ke`) in a real,
installable `.apk` — no app-store build, no separate codebase.

`twa-manifest.json` in this folder is the source of truth. The generated
Gradle project (`app/`) and build output are git-ignored and recreated by
the commands below.

## Prerequisites

- **JDK 17+** (`java -version` must report 17 or newer — JDK 8 is not enough)
- **Android SDK** with platform-tools and build-tools (via Android Studio or
  `sdkmanager`)
- **Node.js 18+**

```bash
npm install -g @bubblewrap/cli
```

## Build the APK

```bash
cd frontend/android-twa

# First time only — generates the signing key and the Gradle project.
# It prompts for keystore passwords; store them somewhere safe.
bubblewrap init --manifest https://communitygroup.co.ke/manifest.webmanifest

# Sync the project with twa-manifest.json (icons, shortcuts, colours).
bubblewrap update

# Compile the release APK.
bubblewrap build
```

Output: `app-release-signed.apk` inside this folder.

Sideload it on a device with **Install unknown apps** enabled, or publish it
to Google Play / your download centre.

## Digital Asset Links (verified TWA)

For the app to open fullscreen without the browser URL bar, host
`assetlinks.json` at:

```
https://communitygroup.co.ke/.well-known/assetlinks.json
```

Replace `REPLACE_WITH_RELEASE_KEYSTORE_SHA256_FINGERPRINT` with the SHA-256
fingerprint of the release keystore:

```bash
keytool -list -v -keystore android.keystore -alias brathamatu
```

Until assetlinks is live the APK still installs and works — it just shows
the Custom Tab URL bar.

## Keeping the app in sync

The TWA always loads the live site, so web deploys need no app update.
Re-run `bubblewrap update` only when `twa-manifest.json` changes (icons,
shortcuts, colours, start URL).

## Publishing to the download centre

Once a signed APK exists, upload it through the same desktop-release
pipeline (or host it statically) so `/download` can serve it. The download
page currently offers the PWA install for Android until the first signed
APK is published.
