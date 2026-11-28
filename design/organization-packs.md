# Organization packs

One installable app can look familiar to different lake groups without a WLCF server or different APKs. The sampling lead owns and distributes one versioned JSON pack per organization. Volunteers import a locally downloaded pack from Files/Drive on shore; after import it works in airplane mode. The app has no pack editor. The shared folder's own access controls determine who can update the canonical file.

## Draft JSON extension

See the [fictional Alpine Lakes Network pack](fixtures/test-branded-organization-pack.json). These are proposed version 2 fields, not an import feature in the existing APK.

- `organization.id`: stable lowercase identifier chosen by the pack owner. `organization.displayName`: short text label; never interpreted as markup. Group station IDs and revisions by organization so two organizations can reuse a station ID.
- `branding`: optional in-app header logo and small organization icon, each an inline Base64 PNG with optional alternative text, plus one optional hex accent. No remote image URL, SVG, scripts, web views, fonts or stylesheets. Cap each decoded image at 32 KiB and 256 × 256 px, and reject invalid image data safely. Enforce a whole-pack size cap before parsing. For a bad or unreadable visual, show the text name and high-contrast defaults; a branding problem never blocks capture. Use the accent only as decoration where it passes contrast checks. Keep safety, warnings, tap targets and depth/units unchanged.
- These fields change in-app identity only: they do not change the launcher icon, installed app name, Google consent branding, or export permissions.
- Version 1 remains a supported unbranded import with a stable assigned organization namespace, never inferred from the display name; the built-in Demo Lake fixture stays separate and unmodified. Version 2 uses explicit organization identity. Confirm the organization and revision on import, don't silently replace one group's pack with another, and preserve the original organization, station and protocol revisions on saved visits. A newer logo can update presentation without migrating records.
- Packs are data, not authority. No signed-in account, destination grant, workbook location, secret, or executable can be supplied through a pack. In-app grouping is not an authentication boundary. If using a shared phone, plan device access and draft privacy before allowing real data. Keep any test pack visibly marked with no route to live outputs.

## No-server data flow

1. Capture and resume offline in SQLite. Select **Export visit for review** on shore to create a versioned visit file and intentionally pass it to the coordinator through the organization's existing restricted Drive folder or other approved channel. Saving locally, creating a file, and the reviewer receiving it are distinct; no background upload or inferred delivery. Keep a recoverable local copy.
2. The reviewer explicitly imports the file, validates organization/station/schema and handles repeats by organization ID + visit ID + revision. Identical reimports do nothing; same revision with different content needs review; a correction preserves earlier values. Use one designated reviewer per collection for the pilot; no live shared queue. Don't route a prior-season paper record by when it was transcribed.
3. The reviewer generates approved Excel and 1 m chart previews and places them in existing reporting tools manually. A future reviewer-only direct Google Sheets write can be tested separately against a sandbox workbook, with the reviewer granting specific file access and existing Google permissions. No app-owned service account or custom backend. Public charts and previews still exclude precise sample positions and volunteer details.
4. Agree on an access-controlled destination and backup, handoff ownership, and retention before real sampling. Test two fictional packs with the same station ID, no signal, missing/invalid logos, repeated transfer, and a deliberate wrong-organization import. Verify no file silently reaches a different group.

Google sign-in is not needed for any of these first steps. The existing optional account-chooser draft is separate and does not grant access to a folder, membership or role.
