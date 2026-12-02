# Google Cloud setup for the WLCF Sheets pilot

This is a one-time setup for the person administering the app, not for each volunteer. The offline app and Milestone 1 preview do not need a Google Cloud project or a Google login. The project will register the mobile app and enable the APIs for the optional Android demo Sheets connection. It is not a server to deploy, and creating it does not connect the app to a workbook.

**Adding another Android tester?** Use the [tester onboarding checklist](android-tester-onboarding.md). It links directly to the existing project’s [Audience page](https://console.cloud.google.com/auth/audience?project=wlcf-field-app) and explains the separate workbook permission.

## Create a test project

1. Open [New Project in Google Cloud Console](https://console.cloud.google.com/projectcreate). For the Whistler Lakes pilot, sign in with your Foundation-managed Google account, not a personal account.
2. Set **Project name** to `WLCF Field App Test`. Accept the suggested **Project ID** or choose an available ID such as `wlcf-field-test`. The ID is globally unique and cannot be changed after creation.
3. Under **Organization** and **Location**, select the Foundation's organization and the folder its admin recommends, or the organization itself if no folder is needed. If you only see **No organization**, or if creation is denied, ask the Foundation's Google Cloud administrator to create the project in the right place or grant you [Project Creator on that organization or folder](https://docs.cloud.google.com/resource-manager/docs/access-control-proj). Don't create the Foundation pilot under your personal account as a workaround.
4. Click **Create**. Select the new project in the console's project picker. In [Manage Resources](https://console.cloud.google.com/cloud-resource-manager), confirm the project is under the expected organization and copy its **Project ID** (not the display name or numeric project number).

## Enable the APIs in the same project

Confirm the project picker shows the project that owns the app's Android OAuth client. Each API is enabled separately. On its library page, click **Enable**; **Manage** means it is already enabled. No APIs are needed for offline-only testing.

| API | When it is needed |
| --- | --- |
| [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) | **Required before running Check sandbox Sheet access.** The app calls Drive to verify the selected workbook is a native Sheet and the selected account can edit it. |
| [Google Picker API](https://console.cloud.google.com/apis/library/picker.googleapis.com) | Required for the sandbox workbook selection prompt. |
| [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) | Required for the optional Android demo Sheet send and sample history. Enabling it does **not** enable the Drive API or replace it in the sandbox check. [Sheets API usage pricing](https://developers.google.com/workspace/sheets/api/limits#pricing). |

If the app says **Google refused the access check** after you select the native sandbox Sheet, confirm the **Drive API** shows **Manage**, then retry **Check sandbox Sheet access**. On the Build 14 phone test, enabling Drive resolved this exact 403. A 403 can have other causes; if Drive is already enabled, verify the account used in Picker can edit that workbook without changing its sharing. A successful check confirms file-level edit capability only; no cells are read or written.

## Configure consent for the pilot

1. With the test project selected, open [Google Auth Platform → Branding](https://console.cloud.google.com/auth/branding). Click **Get started** if it hasn't been configured. Use **WLCF Field App Test** for the app name and a Foundation-monitored email for support and developer contact. Follow the prompts to create the consent configuration. See [Google's consent setup guide](https://developers.google.com/workspace/guides/configure-oauth-consent).
2. In **Audience**, select **External** and keep the publishing status at **Testing**. Under **Test users → Add users**, add the exact Google account you'll use on the test phone. Add other pilot accounts only as needed. This allows existing personal Google accounts. **Internal** excludes users outside the organization. **Personal** is a one-way choice for a single user, so don't use it for the pilot. Do not publish the app. [Google's Testing rules](https://support.google.com/cloud/answer/15549945) also mean testers can expect to reconnect after seven days when authorizing file access.
3. In **Data Access → Add or Remove Scopes**, add `https://www.googleapis.com/auth/drive.file` and save. This is [per-file authorization](https://developers.google.com/workspace/sheets/api/scopes), not permission to read or write the entire Drive. Listing the scope doesn't itself grant access to any workbook.

## Prepare a sandbox workbook

1. Use a dedicated, native **demo workbook**, separate from the live monitoring workbooks. Keep general access **Restricted**. For the lake write test, use a copy of the BCLSS Level 1+ form with blank numbered visit tabs and synthetic test readings. A blank **WLCF Sandbox** Sheet is enough for authorization diagnostics, but not for testing formatted lake uploads.
2. Give the exact test Google account **Editor** access if it does not already own the Sheet. Being an OAuth test user does not grant workbook access, and being a workbook editor does not authorize the app. When supported by a test build, the user must still select and authorize that specific file.
3. Keep the workbook link private. Do not touch live monitoring workbooks, the public temperature feed or the BCLSS submission path. See the [storage provider contract](storage-providers.md) for routing and delivery checks.

## Configure Android Field App signing in GitHub

Use the existing permanent PKCS#12 key. In [WLCF Actions secrets](https://github.com/davidhayesbc/WLCF/settings/secrets/actions), add these repository secrets:

| Secret | Value |
| --- | --- |
| `WLCF_FIELD_APP_KEYSTORE_B64` | Base64 encoding of the existing `.p12` file. Base64 is not encryption. |
| `WLCF_FIELD_APP_KEY_ALIAS` | Optional if the key uses `wlcf-preview`; set this to the actual alias if you chose a custom one. |
| `WLCF_FIELD_APP_STORE_PASSWORD` | The keystore password. |
| `WLCF_FIELD_APP_KEY_PASSWORD` | The key password (same as the store password for the recommended PKCS#12 setup). |

Only the secret names change. Do not regenerate the signing key or change its alias just to match the names. The build requires the keystore and both passwords. It defaults to the documented alias and does not generate a replacement key. Verify the signed APK's certificate against the OAuth registration before testing sign-in.

## Register OAuth clients for the actual test builds

Share the **Project ID** and whether the permanent Android preview signing key is set up with the person building the integration. Do not send the key, passwords, OAuth secrets or tokens. The Android client must match the **package name and signing certificate SHA-1 of the APK actually being tested**. The Android application ID is `ca.whistlerlakes.wlcf.fieldapp`; this is the intended production ID even during sandbox testing. The old `ca.whistlerlakes.wlcf.fieldtest` APK installs separately and its local drafts do not transfer. The package ID does not change OAuth Testing status or authorize a production workbook. Register clients for the actual Android and iOS builds, not the older identity-only draft. For the optional Android read-only checkpoint, enable Drive and Picker and follow the [Google sandbox phone test](google-sandbox-test.md). Those diagnostics do not write to Sheets. A separate, explicit demo visit send is covered by the [demo Sheet phone test](demo-sheet-phone-test.md).

Google reference: [Create and manage projects](https://docs.cloud.google.com/resource-manager/docs/creating-managing-projects).
