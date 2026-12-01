# Field App screen mockups

**Visit-flow preview.** These are the current screen designs, not a device test report. Everything shown is synthetic except the Foundation branding. See the [demo phone checks](../demo-sheet-phone-test.md) for the signed Android preview. The older [field and handoff board](../field-ux.svg) remains a reference for later export and review, not for screen order.

| Board | Screens |
| --- | --- |
| [01 · Start a visit](01-start.svg) | Logo splash, Home and lake/station selection |
| [02 · Visit details](02-visit-details.svg) | Compact Conditions, expanded wind directions, water and instrument, optional GPS help |
| [03 · Read and save](03-read-and-save.svg) | One depth at a time, review, local save |
| [04 · Past visits and paper](04-past-and-paper.svg) | History list, depth profile, the shared Visit Details screen in paper mode |
| [05 · Diagnostics](05-diagnostics.svg) | Diagnostics home, foreground GPS test, Google authorization and sandbox file check |
| [06 · Details and exceptions](06-details-and-exceptions.svg) | Secchi and calibration, exact readings table, partial finish |
| [07 · Lake data settings](07-lake-data.svg) | Settings, JSON file or public URL, shared preview and explicit confirmation |
| [08 · Demo Sheet](08-demo-sheet.svg) | Explicit synthetic send and read-only sample history from the demo Sheet |

## Field screen polish

The app no longer repeats a global demo banner. The built-in Demo Lake, simulated station controls and demo Sheet actions still identify test data at the point of use. Home has a single organization header and distinct, labelled action icons. An active draft gets the primary Resume action; new and paper visits stay disabled until it is finished. Conditions keep the units and validation but drop routine explanatory copy. Compass arrows supplement the wind direction labels and point to the direction the wind comes from. Depth entry puts the depth and both inputs first, followed by Save, Pause and optional Reading tools. Saved depths and corrections are inside Reading tools.

## Start here

- **New visit → lake → station (only choose if needed) → details → depth readings → review → save on this phone.** A single station is confirmed inline, without a separate picker. Home shows **Resume visit** above **New visit** and **Past visits** only while a local draft exists. Show lake, sampling date, and where it resumes. Restore the prior step and unfinished text after lock, app restart or airplane mode. No sign-in or network is needed for these actions.
- **Past visits → lake → visit → read-only depth profile.** Sort by original sampling date, newest first. Show station, date, recorded-depth count and **Saved on this phone** or **Partial** in text. Put drafts under Resume, not in history. Each measurement gets its own horizontal scale. Depth in metres increases downward, and the table below the chart is the exact accessible alternative. Repeated depths are separate rows; when equal values overlap on a plot, mark the overlap and show both rows. Do not interpolate, bridge missing measurements or turn blanks into zero. One or no point still gets a readable view.
- **Enter from paper → same lake/station picker → same Visit Details → same readings, review and local save.** The Home shortcut sets **From paper** mode, not an extra step. Date and time start blank on the shared form and the helper asks for the original sampling values. Hide visit GPS controls; never prompt for or attach a device fix. Keep the mode when pausing or resuming and show paper provenance on review and history. Keep who took the readings, who transcribed them (where applicable), and sampling and transcription times distinct. Preserve blanks and flag uncertain text rather than guessing. Flag a possible overlap with a saved visit for review; do not silently merge or submit.
- **Settings & diagnostics → Diagnostics → Test GPS or Test Google connection.** Setup (default initials and station-pack import) lives here too, outside day-to-day recording. The screen label remains visible for users who need help, but no diagnostic is a prerequisite to record or review.

The separate Android **demo Sheet** actions are shown in [board 08](08-demo-sheet.svg). Save never sends. Only a built-in synthetic demo visit can be sent explicitly to the exact privately configured sandbox file. Existing Sheet samples are read-only and never become a local draft. Settings’ **Lake data** import never sets or changes a Sheet destination.

## What the compact controls expand to

| Group | Controls and behaviour |
| --- | --- |
| Visit identity | Lake name and read-only station description come from the cached pack. Default editable sampling date and 24 h time once from the station's local time for field entry; paper starts with blank sampling date and time. Prefill editable recorder initials from setup; preserve the initials on the saved visit. |
| Conditions | Observed cloud cover (0–10), wind direction and speed, water surface, air temperature (°C) and measurement method, plus optional weather/site notes. Use pack-configured choices where appropriate and retain recorded labels. **Not recorded** is blank, not a default observation. |
| Water, instrument and effort | Anchored (yes/no/not recorded; keep tie-off distinct), site depth (m, display to 0.01 m where known), estimated total effort (hours), raw two-way Secchi depths plus calculated average (m), YSI post-calibration percent, barometer value and unit. Do not guess the unit or substitute calibration % for dissolved oxygen. Keep raw precision and instrument method; do not fabricate a second Secchi observation when only a paper average exists. |
| Depth readings | Suggested and actual depth (m), temperature (°C) and dissolved oxygen (mg/L). Optional tools below the main controls allow changing the actual depth, adding a repeat, marking a reading not measured, attaching a note or correcting a saved reading. Save before advancing and never carry values into a new depth. |
| Review and save | Show recorded, repeated and missing readings, GPS status and details with edit links. **Finish partial** saves a separate history record with a reason. **Pause** keeps a resumable draft without pretending it was completed. **Defer** creates no water-quality record. If local save fails, keep the input and show Retry. No automatic submission. |

### Load lake data in Settings

**Settings & diagnostics → Lake data → Choose JSON file → Review lake data → Use this pack.** The settings board shows the import interaction. Version 3 adds confirmation of the lake and its bundled demo Sheet and lists all installed lake setups; each JSON sets up one lake and its stations. Different lakes stay available together. Failed or cancelled imports preserve installed data. The built-in demo remains available.

The prototype requires test files with simulator-only pins. For the current file shape see the [single-lake example](../../fixtures/test-single-lake-setup.json) and [contract](../organization-packs.md). **Past visits → [lake] → Load samples from this lake’s Sheet** is read-only. Google diagnostics can check the same Sheet separately. A test lake file does not change the built-in Demo Lake send destination or permit writes.

### Station guidance is optional

Offer the read-only station card before sampling: last verified pin/buoy status and date, cached dock or launch directions, station-pack revision and (if available) an offline map. Stations are centrally maintained in versioned JSON, not edited in the field. On shore or when safely stopped, **Check my position** can show the straight-line offset from the saved pin, fix age and reported horizontal accuracy as separate facts. Never imply arrival, a safe route, or approval to be on the water. **Record sampling location** is a separate explicit action attaching a fresh fix with full available coordinates, capture time and accuracy to the visit. Retry, continue with a note, or defer if GPS or a buoy is unavailable; a drift fix does not replace the original. Demo station offset uses simulated fixes only.

## Diagnostics states and privacy

| Check | What success means | Recovery |
| --- | --- | --- |
| **Test GPS** | A fresh on-device foreground fix, showing permission precision separately from reported horizontal accuracy, fix age/time, and exact latitude/longitude. No distance to a fake pin, no write into a visit, no upload or export. Clear the transient coordinate display on exit. | Ask for foreground permission only after a tap. For denial, offer device Settings; for approximate/reduced precision, show it without claiming a precise fix; for stale/no fix or timeout, show **Try again outside** and allow backing out. No continuous or background tracking. |
| **Verify Google authorization** | The requested app grant was verified for the selected Google account; no Sheet was opened. Android preview only; iOS should say it is not available and still support offline capture. | For offline, say internet is needed for the test only. Say cancelled only on a known cancellation. For an error provide a short retry/setup hint, not a raw provider response. |
| **Check sandbox Sheet access** | The selected exact native Google Sheet is app-authorized and the account has file-level edit capability. This does not prove protected-range access, a Google Sheets API write, or delivery. No cells read or written. | Keep the optional sandbox link, ID or private test JSON under the sandbox row, with save/forget and no live fallback. Distinguish wrong file/account, view-only, non-native file and inaccessible file. If Google refuses a correctly selected Sheet, point maintainers to [Drive and Picker API setup](../google-cloud-project-setup.md#enable-the-apis-in-the-same-project). Personal Google identities and private sheet links stay out of shared diagnostics. |

A support summary can include build, OS and bounded test status codes, never exact GPS, tokens, account identity, sheet links/IDs, or volunteer/sample data. Tests run only on demand; neither changes a draft. No real coordinates in support screenshots.

## Phone acceptance before a pilot

Use real Android and iPhone devices and synthetic records. Have first-time younger and older volunteers try the main flow without coaching, safely on shore first. Use at least 48 × 48 dp/pt controls, large type, high contrast and visible feedback; do not rely on colour, gestures, audio or precision taps. Check larger system text, TalkBack/VoiceOver, one-handed reach, wet/cold finger simulation, glare, and the numeric keyboard. Keep **Save & next depth** reachable with the keyboard up and **Pause** below primary work but before secondary tools, visible with a short scroll on smaller screens.

Test new → pause mid-value → force-close → resume offline → save → find in history; start a second visit and verify the first stays unchanged. Walk a partial and a paper visit; verify that the shared form starts with blank date and time in paper mode, retains the mode on resume, and does not offer GPS. Test a repeated depth and missing oxygen, precise/approximate/unavailable GPS, Google cancellation, view-only and exact sandbox edit access. No production workbook or live station is needed. See [behaviour spec](../visit-navigation.md) and [agent guidance](../../AGENTS.md).
