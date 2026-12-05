# WLCF Android tester onboarding

This pilot uses a signed Android APK, a version-3 lake setup file and a restricted **native Google Sheet** containing test data. There is no app server to set up. Google access is optional for offline capture; this checklist is for testing Sheet history and sync.

## For the pilot admin

1. Get the exact email address of the Google account the tester will select on their phone. In [Google Auth Platform → Audience (wlcf-field-app)](https://console.cloud.google.com/auth/audience?project=wlcf-field-app), confirm **External / Testing**, then choose **Test users → Add users**, enter that address and save. Do not publish the app or change its OAuth scopes just to add a tester. See [Google’s audience guidance](https://support.google.com/cloud/answer/15549945).
2. In the separate **demo workbook**, use **Share** to grant that same account **Editor** for sync testing. For history-only testing, Viewer is enough. Keep **General access: Restricted**. Adding a test user does not grant Sheet access, and sharing the Sheet does not authorize the app. See [Google Sheets sharing help](https://support.google.com/drive/answer/2494822).
3. Send the tester this guide, the [signed Android release page](https://github.com/davidhayesbc/WLCF/releases/tag/v0.4.0-preview.25), and the private **WLCF-Alpha-Lake-setup.json** as an attachment. The admin supplies this file directly; it is not in GitHub. It includes the workbook link, not a password or access token. Do not use the public schema example for this test. Do not use a live monitoring workbook or post the private setup file to a public URL.
4. If this project has not already been configured, follow [Google Cloud project setup](google-cloud-project-setup.md). Adding another tester to the existing project does not require a new project, Android OAuth client or APK build.

## For the Android tester

1. On the [signed preview 25 release page](https://github.com/davidhayesbc/WLCF/releases/tag/v0.4.0-preview.25), open **Assets** and download **WLCF-Field-App-v0.4.0-preview.25.apk** (not the source code archives). For subsequent signed builds, see [WLCF releases](https://github.com/davidhayesbc/WLCF/releases). Install over an earlier WLCF Field App install to keep saved visits. If Android asks to allow installs from this source, allow it only for this trusted download and turn it back off afterward.
2. Download **WLCF-Alpha-Lake-setup.json** to your phone. In WLCF, go to **Settings & diagnostics → Lake data → Add lake → File**. Pick the file, confirm the preview says **Alpha Lake**, then tap **Use this pack**. No Google permission prompt is expected during import.
3. To test reading, go to **Past visits → Alpha Lake → Load visits from this lake’s Sheet**. If Google prompts, select the exact test account and authorize the demo workbook from the import. No need to paste the link separately. If read access is all you’re testing, stop here.
4. For write testing, go to **Settings & diagnostics → Visit sync → Alpha Lake → Enable lake sync**. Stay online and select the same account and workbook if prompted. Start a new Alpha Lake visit, enter made-up readings only and tap **Save visit**. The app saves to the phone first, then sends while open and online; **Sync now** also runs a check.
5. Expect a synced status and a clearing queue. Open the workbook: the next blank `VISIT NN` tab should be filled in the existing BCLSS form and renamed to the sampling date (for example, `December 2`). If no blank form remains, the app appends a formatted tab. Do not change the historical tabs or use the dummy station pin for navigation. For more cases, see the [visit sync phone checklist](visit-sync-phone-test.md).

## If Google access fails

- **Sign-in or account authorization:** verify the tester chose the exact address in [Audience](https://console.cloud.google.com/auth/audience?project=wlcf-field-app). In the app, use **Settings & diagnostics → Test Google connection → Verify Google authorization** to isolate OAuth from workbook permissions. A successful OAuth check does not prove workbook access.
- **Workbook missing, read-only or refused:** open the demo Sheet directly with that same account, verify access and make sure it is a native Sheet, not an Excel file opened in Sheets. The admin can check [Drive](https://console.cloud.google.com/apis/library/drive.googleapis.com?project=wlcf-field-app), [Sheets](https://console.cloud.google.com/apis/library/sheets.googleapis.com?project=wlcf-field-app) and [Picker](https://console.cloud.google.com/apis/library/picker.googleapis.com?project=wlcf-field-app) in the project. See [Google diagnostics](google-sandbox-test.md) for error codes.
- **Testing access expires:** reconnect using the same account if Google prompts again. If it still fails, send the admin the APK version, the step and the exact status or error. Don’t post the workbook URL, private JSON or Google credentials in a public issue.

### Open a lake config directly on Android

Save the private `.json` attachment to the phone. In **Files**, tap the file (or use **Open with**) and choose **WLCF Field Test**. Check the lake and revision, tap **Use this pack**, then **Done**. The lake is available under **New visit** and **Past visits**. Cancel leaves the current setup unchanged. Opening a file while in a visit shows the same review over that screen without discarding your draft.

If the sending app doesn't offer WLCF (some report a generic file type instead of JSON), use **WLCF → Settings → Lake data → Add lake → File**. The URL import is unchanged. Import is local only: no Google authorization or Sheet write happens as part of opening the file, and visit sync is still opt-in per lake.
