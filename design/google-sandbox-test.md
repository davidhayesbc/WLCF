# Android Google sandbox authorization check

This checkpoint tests Android Google OAuth and per-file consent in the offline preview. The app does not verify or store the account’s identity. It is not an app login requirement or a Sheets writer. No visits, cell contents, or GPS coordinates are sent. The private Sheet link can be pasted for a one-time check or saved on the test device via JSON. No real Sheet link is built into the APK or stored in the public repo.

For a new Android tester, start with [Android tester onboarding](android-tester-onboarding.md). The sandbox below is a diagnostic, not the normal lake-workbook workflow.

## Configure Google Cloud

- In the same Cloud project as the Android OAuth client, enable both the **Google Drive API** and **Google Picker API**. The Sheets API does not replace Drive for this check. See [Enable the APIs in the same project](google-cloud-project-setup.md#enable-the-apis-in-the-same-project) for the links and what each API does.
- Use the installed APK's Android OAuth registration (application ID and signing certificate SHA-1). Under **Audience**, keep **External / Testing**, list the Pixel's exact test Google account, and register only `drive.file` for this check. A web client, server-side code exchange, API key and service account are not used.
- Keep the synthetic native demo workbook restricted; the test account must be an editor. Do not test with a live workbook.

## Pixel acceptance

1. Upgrade from the prior signed `fieldapp` APK. In airplane mode, start or resume a demo visit and confirm it can be edited without signing in.
2. Reconnect to the internet. From home, go to **Settings & diagnostics → Test Google connection**, then **Verify Google authorization**. Choose the test account in Google’s UI. Expect **Google authorization verified** without a Sheet link or Picker. Cancel and check that it does not report success. This checks the Android OAuth registration and exact scope grant, not a Sheet’s permissions.
3. Optionally paste the sandbox Sheet link and tap **Check sandbox Sheet access**. In Google's UI, choose the test account and select the exact Sheet. Expect confirmation that the account can edit the selected native Sheet and that no data was written. Independently check that the workbook is unchanged.
4. Repeat and cancel; verify the app reports cancellation rather than success. Try a viewer or an account without access, an invalid link, a non-native file and a different target. None should be confirmed. Switch back to the correct account and retry.
5. Exit and reopen the app. A manually pasted link is not retained, unless you explicitly saved a demo config. No OAuth credentials are stored by the app. Local drafts should still be present. The Google account can remove its app grant at [Google Account connections](https://myaccount.google.com/connections).

Android uses Google's [native Picker authorization](https://developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker#use_the_google_picker_with_android_apps). The authorization-only check discards the token without making a Drive request. The Sheet access check holds it only in native memory for one Drive metadata GET. No refresh token, logging, redirect, cell read or write. The app checks the selected ID, MIME type and file-level edit capability. File-level edit capability does not guarantee permission to write protected tabs or ranges. iOS stays offline; its OAuth flow and the actual delivery provider are separate work. Local checks do not prove Google's OAuth consent succeeds on the Pixel.


## Save a private demo Sheet configuration

1. Copy the [test JSON example](../fixtures/demo-sheet-config.example.json) and replace the placeholder with the link or ID for the authorized **native** demo Sheet. Share a filled copy only with approved testers; never commit it.
2. Under **Test Google connection**, paste the JSON into **Sandbox Sheet link, ID, or test JSON**. Tap **Save demo Sheet from JSON**. Only the file ID is kept on this phone, not the pasted JSON or OAuth credentials.
3. Tap **Check sandbox Sheet access**, choose the test account and the exact Sheet, and look for the edit-access result. The saved config does not change sharing, grant permissions, or write data.
4. Reopen the screen and check again without repasting. **Forget saved demo Sheet** removes the ID from this phone without deleting data or revoking Google consent.

## If the account chooser opens but the check fails

First confirm the exact selected account is an authorized test user in Google Auth Platform → Audience (if the app is External/Testing). A Workspace account can also be subject to the organization's Google app access policy. The app cannot infer that policy from the chooser. Use the same configured Android OAuth package/certificate; do not change scopes or sharing to mask a test failure.

Report the text or numeric status on the Google connection screen, and whether any Google consent screen or error was shown. P0 means the prompt did not return a grant or diagnostic payload, not proof the tester cancelled. P1 means there was an OK activity result but no payload. A Google Play services status code can distinguish errors such as developer configuration (10) or connectivity (7). No account details, tokens, or raw provider errors are shown.

## If Google refuses the Sheet access check

If you selected the exact native Sheet but see **Google refused the access check**, the Drive metadata request returned 403. First check that the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) shows **Manage** in the same project as your OAuth client. If it shows **Enable**, enable it and retry the same in-app check without rebuilding. If Drive is already enabled, verify the selected Google account can edit the sandbox workbook. Do not widen scopes or sharing to work around an unexplained 403.
