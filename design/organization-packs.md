# Lake setup files

One installable app can look familiar to different lake groups without a WLCF server or different APKs. The sampling lead owns and distributes one versioned JSON file per lake. Volunteers import a locally downloaded pack from Files/Drive on shore; after import it works in airplane mode. The app has no pack editor. The shared folder's own access controls determine who can update the canonical file.

## JSON import in the demo preview

**Settings & diagnostics → Lake data → Choose JSON file → Review lake data → Use this pack.** Download the file to Files first, or use **Import from URL** for a public direct HTTPS link (a public GitHub file page also works). URL import downloads once without signing in, following redirects, or retaining the URL. For a private workbook, keep its setup file private and import it from Files. Preview shows lake, organization, revision, stations, and whether a demo Sheet is included. Import saves locally only; it does not sign in, open Google, check access, or send data.

## Schema version 3: one file per lake

Use the [fictional JSON example](../fixtures/test-single-lake-setup.json). Its workbook ID is a placeholder and cannot open a sheet.

| Field | Meaning |
| --- | --- |
| `schemaVersion: 3`, `environment: "test"`, `synthetic: true` | Required preview markers. Production setup and real-station navigation are not supported. |
| `packId`, `revision`, `publishedAt` | Stable lowercase pack ID, positive integer revision, and UTC timestamp. Bump the revision for a change, including a different workbook. |
| `organization` | Stable lowercase `id` and text `displayName`. Use the same ID across that organization's lake files. |
| `lake` | Stable lowercase `id` and display `name`. The pair `organization.id` and `lake.id` identifies a lake on this phone. Use the name recorded in the workbook’s sample visits. |
| `stations` | One or more stations for this lake. The station objects use the [previous station fields](fixtures/test-wlcf-organization-pack.json) **without** their own `lake` field. Test-only IDs and simulator-only pins are still required. Station and protocol revisions must be bumped when their respective definitions change. |
| `demoSheet` | A native Google Sheet's spreadsheet ID or standard `https://docs.google.com/spreadsheets/d/{id}/edit` link. Not a Drive folder, CSV URL, credential or authorization grant. URL tab/query fragments are discarded. Verify the file type and access in Google. |
| `branding`, `fieldOptions` | Optional organization branding and dropdown labels. Branding is a hex accent and/or inline PNG logo/icon; no URLs or executable content. Maximum image size: 32 KiB, 256 × 256 px. Invalid optional image data uses a text/default fallback. |

The app keeps each confirmed version-3 lake available offline. Importing another lake adds it; updating one does not replace the others. Reusing a revision with different content, or trying an older revision, is rejected. Drafts and saved visits retain the station and protocol they used. Version 1 and 2 files remain importable via the legacy path; they do not specify a workbook and existing visits are not automatically reclassified. The built-in Demo Lake remains available.

The [WLCF-branded v2 example](fixtures/test-wlcf-organization-pack.json) embeds a resized PNG of the [Foundation logo](https://whistlerlakes.ca/wp-content/uploads/2024/07/screen-shot-2024-09-02-at-11.02.36-am.png?w=1018). The logo is real; the places and protocols in public fixtures are for testing. Never put the private demo workbook link, real pins, tokens, or visit records into public fixtures.

## What the workbook reference can do

On Android, open **Past visits → [lake] → Load samples from this lake’s Sheet**, then select the exact configured workbook in Google's picker. Only matching lake samples are shown; nothing is written. **Settings & diagnostics → Diagnostics → Test Google connection** can check each installed lake's workbook separately. Neither action uses another lake's workbook or falls back to the standalone demo setting.

New visits at imported stations still save locally. Explicit synthetic sends from the built-in Demo Lake use its separate standalone demo setting. Lake JSON cannot change that setting, grant Google permissions, queue a send, or reroute any saved delivery. See the [storage-provider contract](storage-providers.md) for future production routing.

### Organization-specific field choices

The optional `fieldOptions` object supplies arrays of short, distinct labels for `windDirection`, `windSpeed`, `surface`, `airInstrument`, `anchored`, and `ysiBarometerUnit`. Missing or invalid lists fall back to defaults. Use no more than 16 choices of 40 characters each per field. “Not recorded” stays available and means blank. Direction, surface, instrument, and barometer unit allow a free-text observation as well. A saved observation keeps its original label even if a later option list changes. Before organization pack imports or reporting are enabled, define and verify an explicit mapping from any customized label to the BCLSS export vocabulary; do not silently translate a historical observation.
