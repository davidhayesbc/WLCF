# Organization packs

One installable app can look familiar to different lake groups without a WLCF server or different APKs. The sampling lead owns and distributes one versioned JSON pack per organization. Volunteers import a locally downloaded pack from Files/Drive on shore; after import it works in airplane mode. The app has no pack editor. The shared folder's own access controls determine who can update the canonical file.

## JSON import in the demo preview

See the [fictional Alpine Lakes Network pack](fixtures/test-branded-organization-pack.json). In the visit-flow preview, **Settings & diagnostics → Lake data → Choose JSON file** opens the device file chooser. Review the matching organization, revision and stations, then tap **Use this pack**. Cancel or invalid input leaves the current pack in place. The app stores the validated pack locally, accepts only synthetic test packs, and keeps the built-in demo available separately. [Lake data screen mockup](mockups/07-lake-data.svg).

- `organization.id`: stable lowercase identifier chosen by the pack owner. `organization.displayName`: short text label; never interpreted as markup. Group station IDs and revisions by organization so two organizations can reuse a station ID.
- `branding`: optional in-app header logo and small organization icon, each an inline Base64 PNG with optional alternative text, plus one optional hex accent. No remote image URL, SVG, scripts, web views, fonts or stylesheets. Cap each decoded image at 32 KiB and 256 × 256 px, and reject invalid image data safely. Enforce a whole-pack size cap before parsing. For a bad or unreadable visual, show the text name and high-contrast defaults; a branding problem never blocks capture. Use the accent only as decoration where it passes contrast checks. Keep safety, warnings, tap targets and depth/units unchanged.
- These fields change in-app identity only: they do not change the launcher icon, installed app name, Google consent branding, or export permissions.
- Version 1 remains a supported unbranded import with a stable assigned organization namespace, never inferred from the display name; the built-in Demo Lake fixture stays separate and unmodified. Version 2 uses explicit organization identity. Confirm the organization and revision on import, don't silently replace one group's pack with another, and preserve the original organization, station and protocol revisions on saved visits. A newer logo can update presentation without migrating records.
- Packs are data, not authority. No signed-in account, destination grant, workbook location, secret, or executable can be supplied through a pack. In-app grouping is not an authentication boundary. If using a shared phone, plan device access and draft privacy before allowing real data. Keep any test pack visibly marked with no route to live outputs.

## Storage stays separate

The [storage-provider contract](storage-providers.md) describes direct Google Sheets delivery, the offline file fallback, and reviewer approval without a custom server. Brand and station packs remain unchanged when a group switches storage provider. Packs cannot nominate a workbook, grant access, change a queue route or trigger a transfer.

The [WLCF-branded test pack](fixtures/test-wlcf-organization-pack.json) embeds a resized PNG of the [Foundation logo](https://whistlerlakes.ca/wp-content/uploads/2024/07/screen-shot-2024-09-02-at-11.02.36-am.png?w=1018). The logo is real; all station data in this fixture is fictional. Keep the separate [fictional Alpine fixture](fixtures/test-branded-organization-pack.json) for testing alternative branding. Supported test packs supply the organization's in-app logo and optional `fieldOptions` used by the visit dropdowns. A bad logo falls back to the organization name without changing capture or storage routing.

### Organization-specific field choices

The optional `fieldOptions` object supplies arrays of short, distinct labels for `windDirection`, `windSpeed`, `surface`, `airInstrument`, `anchored`, and `ysiBarometerUnit`. Missing or invalid lists fall back to defaults. Use no more than 16 choices of 40 characters each per field. “Not recorded” stays available and means blank. Direction, surface, instrument, and barometer unit allow a free-text observation as well. A saved observation keeps its original label even if a later option list changes. Before organization pack imports or reporting are enabled, define and verify an explicit mapping from any customized label to the BCLSS export vocabulary; do not silently translate a historical observation.
