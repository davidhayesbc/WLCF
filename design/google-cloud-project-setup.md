# Create the Google Cloud project for the WLCF Sheets pilot

This is a one-time setup for the person administering the app, not for each volunteer. The offline app and Milestone 1 preview do not need a Google Cloud project or a Google login. The project will register the mobile app and enable the APIs for the planned direct Sheets connection. It is not a server to deploy, and creating it does not connect the app to a workbook.

## Create a test project

1. Open [New Project in Google Cloud Console](https://console.cloud.google.com/projectcreate). For the Whistler Lakes pilot, sign in with your Foundation-managed Google account, not a personal account.
2. Set **Project name** to `WLCF Field App Test`. Accept the suggested **Project ID** or choose an available ID such as `wlcf-field-test`. The ID is globally unique and cannot be changed after creation.
3. Under **Organization** and **Location**, select the Foundation's organization and the folder its admin recommends, or the organization itself if no folder is needed. If you only see **No organization**, or if creation is denied, ask the Foundation's Google Cloud administrator to create the project in the right place or grant you [Project Creator on that organization or folder](https://docs.cloud.google.com/resource-manager/docs/access-control-proj). Don't create the Foundation pilot under your personal account as a workaround.
4. Click **Create**. Select the new project in the console's project picker. In [Manage Resources](https://console.cloud.google.com/cloud-resource-manager), confirm the project is under the expected organization and copy its **Project ID** (not the display name or numeric project number).
5. Optional now: with that project selected, open the [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) and click **Enable**. If it already shows **Manage**, it is enabled. [The Sheets API has no additional usage charge](https://developers.google.com/workspace/sheets/api/limits#pricing). Leave billing, Firebase, service accounts, API keys and OAuth clients alone at this stage.

**Stop here.** Share the Project ID with the person setting up the integration. Do not send passwords, tokens, client secrets, signing keys, or private workbook links in a public issue or commit.

## When the Sheets integration is ready to test

- Configure the [Google Auth Platform audience](https://support.google.com/cloud/answer/15544987) as **External**, leave it in **Testing**, and add the specific pilot Google accounts as test users. Volunteers can use their existing Google accounts. **Internal** excludes accounts outside the Foundation; **Personal** is a one-way choice and is not appropriate for this pilot. Do not publish the OAuth app for the initial test.
- OAuth client registration and any Drive or Picker API setup are separate steps. Configure them for the actual Android and iOS preview builds, not the earlier identity-only draft. The planned authorization is for the selected file, not the volunteer's entire Drive.
- Use a separate, restricted, native Google Sheet containing only synthetic data. Share it only with named pilot editors. Being an OAuth test user does not grant workbook access, and having workbook edit access does not authorize the app. Keep the existing field workbooks and website unchanged. See the [storage provider contract](storage-providers.md) for routing and safety checks.

Google reference: [Create and manage projects](https://docs.cloud.google.com/resource-manager/docs/creating-managing-projects).
