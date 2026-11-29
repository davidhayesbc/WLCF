# Android Google sandbox authorization check

This checkpoint tests Android Google OAuth and per-file consent in the offline preview. The app does not verify or store the account’s identity. It is not an app login requirement or a Sheets writer. No visits, cell contents, or GPS coordinates are sent. The private Sheet link is entered by the tester, never built into the APK.

## Configure Google Cloud

- In the test Cloud project, enable the [Google Picker API](https://console.cloud.google.com/apis/library/picker.googleapis.com) and [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com). Keep the Sheets API enabled for the later write milestone.
- Use the installed APK's Android OAuth registration (application ID and signing certificate SHA-1). Under **Audience**, keep **External / Testing**, list the Pixel's exact test Google account, and register only `drive.file` for this check. A web client, server-side code exchange, API key and service account are not used.
- Keep the synthetic native demo workbook restricted; the test account must be an editor. Do not test with a live workbook.

## Pixel acceptance

1. Upgrade from the prior signed `fieldapp` APK. In airplane mode, start or resume a demo visit and confirm it can be edited without signing in.
2. Reconnect to the internet. From home, tap **Test Google connection**, then **Verify Google authorization**. Choose the test account in Google’s UI. Expect **Google authorization verified** without a Sheet link or Picker. Cancel and check that it does not report success. This checks the Android OAuth registration and exact scope grant, not a Sheet’s permissions.
3. Optionally paste the sandbox Sheet link and tap **Check sandbox Sheet access**. In Google's UI, choose the test account and select the exact Sheet. Expect confirmation that the account can edit the selected native Sheet and that no data was written. Independently check that the workbook is unchanged.
4. Repeat and cancel; verify the app reports cancellation rather than success. Try a viewer or an account without access, an invalid link, a non-native file and a different target. None should be confirmed. Switch back to the correct account and retry.
5. Exit and reopen the app; no Sheet link or auth state should be retained in app storage. Local drafts should still be present. The Google account can remove its app grant at [Google Account connections](https://myaccount.google.com/connections).

Android uses Google's [native Picker authorization](https://developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker#use_the_google_picker_with_android_apps). The authorization-only check discards the token without making a Drive request. The Sheet access check holds it only in native memory for one Drive metadata GET. No refresh token, logging, redirect, cell read or write. The app checks the selected ID, MIME type and file-level edit capability. File-level edit capability does not guarantee permission to write protected tabs or ranges. iOS stays offline; its OAuth flow and the actual delivery provider are separate work. Local checks do not prove Google's OAuth consent succeeds on the Pixel.
