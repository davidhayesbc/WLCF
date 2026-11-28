# Milestone 1: device test

This is a synthetic, offline preview. No real visits or account sign-in. Do not travel to the fake pin. GPS diagnostics are separate from the demo: real fixes stay temporarily on screen, never in the database or output. Do not share a screenshot with real coordinates.

## Install

- **Pixel:** open the [WLCF releases page](https://github.com/davidhayesbc/WLCF/releases), choose the preview for the build under test, and download `WLCF-Milestone-1.apk` under **Assets**. No GitHub sign-in is needed. The release also includes a checksum and links to the source build. Use the [Actions build ZIP](https://github.com/davidhayesbc/WLCF/actions/workflows/android-preview.yml) only if you need its extra diagnostics. This build targets ARM64 Android phones. It starts without Metro.
- **iPhone:** use Node 24.22.3 and `npm ci`, then generate the iOS project on a Mac with `npx expo prebuild --platform ios`. In Xcode, use an authorized Apple development team and a registered test phone. Test an installable build that bundles JS (Release), not a dev-server build. No TestFlight or iOS signing setup is implied by the Android workflow.

Android signing: WLCF's standalone preview package is separate from any future live app. For repeatable updates, set the repository's preview-only signing secrets `WLCF_PREVIEW_KEYSTORE_B64` (base64 PKCS#12), `WLCF_PREVIEW_STORE_PASSWORD`, `WLCF_PREVIEW_KEY_PASSWORD`, and `WLCF_PREVIEW_KEY_ALIAS` before producing first and second update-test builds. Keep the keystore private, backed up, and dedicated to WLCF preview. With no signing secrets, a one-off key produces a fresh-install APK only. Do not use an uninstall to claim the update-preservation check passed.

## Phone script

1. Install and open **WLCF Field Test**. Check for the **TEST MODE** label and Demo Lake Dock.
2. Turn on airplane mode and confirm Wi-Fi is off. Start a demo visit. Enter 10.4 °C and 8.1 mg/L at 0 m. Tap **Save & next depth**. Enter an unfinished value, wait for **Saved on this phone**, then force-close and reopen. **Resume demo** must return to 1 m with the same input. Finish with 9.9 °C and 7.4 mg/L and check both saved depths. Try lock/unlock and **Pause visit** as separate cases.
3. Under **Simulated GPS**, try a usable, weak, and unavailable fix. Confirm that station offset and simulated accuracy are separate and missing location does not block the draft.
4. From the test home, open **Device GPS check**. Outside on shore with system location on, first try precise/while using the app. If a fix arrives, check that latitude, longitude, timestamp, accuracy and permission precision are present. Try approximate/reduced permission and then denial by changing system settings. Try cancelling or turning off location. You should be able to continue, return to the draft, and retain both readings every time. A slow or unavailable fix is a valid fallback; still verify at least one usable outdoor fix separately.
5. With two APKs signed by the same persistent preview key, save a draft in the earlier build and install the newer build **over** it. Check the draft without clearing storage. Verify the same update behavior on iOS with the same identity. This cannot pass with two separately one-off-signed Android builds.

Report device/OS and build, scenario pass/fail, and the non-sensitive fix status or reported accuracy only. Do not report coordinates. An APK artifact or passing host tests do not satisfy the real-device gate.
