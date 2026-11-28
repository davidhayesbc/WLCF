# WLCS · Whistler Lakes field-app prototype

**Status:** Proposed, 2026-11-28. This document specifies the pilot, not a production deployment.

[View the field and paper-entry UX walkthrough](design/field-ux.svg) · [Agent UX guide](AGENTS.md)

## Problem and goals

Volunteers monitor Alpha, Alta, Green, Lost and Nita lakes. The routine target is roughly one visit every two weeks during the monitoring season, with cadence and site-specific procedures set by the program. Today, readings are recorded in workbooks with one tab per visit. The prototype should let a volunteer capture a visit once on iOS or Android, then let a reviewer use the same record for the current website temperature feed and the season-end workbook.

1. **Find the intended station.** Give crews a usable station reference without relying on a buoy or live internet. Record the actual location when available and support a safe abort or defer.
2. **Make field entry at least as usable as the current workflow.** Save complete or partial visits offline, preserve original measurements, and eliminate retyping for reviewers. Keep an offline transcription path for visits recorded on paper.
3. **Preserve continuity with existing reporting.** Produce a reviewer-approved 1 m temperature feed and a site-season Excel workbook in the current Level 1 + Lake Profiles layout.
4. **Prove it with two different settings.** Pilot Lost Lake's routine dock workflow and Nita Lake's boat workflow first. Keep other lakes configurable but out of the first field trial.

**Out of scope:** automated submissions, production website changes, advanced route or boat navigation, background location tracking, lab/Level 3 workflows, Bluetooth meter integration, historical backfill, a new dashboard, and simultaneous editing by multiple recorders.

## Volunteer and reviewer workflow

| Step | Prototype behaviour |
| --- | --- |
| Prepare onshore | Sign in and preload authorized station cards and protocol revisions. Show the lake, stable station ID, last verified pin, dock/launch and textual site reference, buoy status and when it was checked. Cache a simple map only if the selected map source and client support offline use; a cached pin/site card must work without one. |
| Start or defer | Select station, see a brief locally approved safety checklist, record start time, allow an optional position check, and prompt to record a fresh precise fix at the actual point of sampling before the first measurement. Distinguish intended from actual location and tie-off from anchoring. Record an explanation for deviations; accept manual confirmation when GPS is unavailable. A displaced or missing buoy does not move the station. A crew can defer without entering measurements. The app is not a navigation or safety clearance system. |
| Capture visit | Enter weather, surface conditions, air temperature, site depth and method, instrument/calibration, and the two Secchi observations. Compute the Secchi average; preserve both raw values. Save as fields are entered, including notes and incomplete values. |
| Capture profile | Show one current depth with large, high-contrast controls, numeric keypad, visible units, and an easy next-depth action. Suggest increments from the approved station protocol; allow actual, non-standard depths, repeated readings and optional times. Prior depths must be easy to inspect or correct. Keep blank, not measured, and zero distinct. |
| End visit | Save a complete or partial visit with a reason (e.g. access, weather, instrument). Show locally saved, queued, synced, or retry needed. Never show “synced” without server acknowledgement. A deferred visit must not produce a water-quality record. |
| Review | Review flags, location deviation, completeness and provenance; correct by recording the new value and reason without overwriting the original. Approve or return to recorder. A correction after approval requires renewed approval for affected exports. |
| Export | Generate proposed website and workbook outputs from an approved revision. In the pilot, generate previews/files only; the Foundation controls any real publication or submission. |

## Station finder

1. **Before leaving shore:** open the downloaded, read-only station card. Show the approved sampling pin, dock or launch description, helpful landmarks, and buoy status with observation date. A cached map is optional; the text and pin work without a basemap. No route generation or turn-by-turn directions.
2. **Near the site:** when it is safe to use the phone, tap **Check my position** for a foreground fix. Show straight-line distance from the approved pin and the phone's reported horizontal accuracy separately; neither implies a safe route or confirms arrival. The sampling lead configures acceptable distance, fix age and accuracy for each station. No background tracking or live directions while paddling or steering.
3. **At the actual sampling point:** tap **Record sampling location** to attach a fresh fix to the visit, including full device-reported coordinates, timestamp and accuracy. A position check is a preview, not a saved sample location. If GPS is weak or missing, retry or continue with a site note; if the buoy is missing, consult the approved site description and record the deviation or defer. Never substitute or move the official pin.

Pilot checks: open the Lost dock instructions with no internet or basemap, and rehearse the Nita boat workflow with the offline pin, a simulated missing buoy and unreliable GPS. Confirm no arrival is assumed and that the position preview does not become the sampling record without the recorder's action. If a fresh fix is unavailable, measurements can still be saved for review.

## Central station setup

- **One Foundation-owned station registry.** The registry is the source of truth for station IDs, approved coordinates, access and buoy details, station availability, protocol and depth prompts. Authorized crew devices receive the published station cards from the same registry. Do not circulate editable station files or publish precise pins in this repository.
- **Separate permissions.** Only designated station managers (for example, the sampling lead or their delegate) can create, revise, publish or retire station cards. Enforce this on the server, not just by hiding a button. Record who changed what, when and why. Recorder and reviewer permissions do not confer station editing rights. A crew can report a missing buoy, incorrect pin or access issue, and record where they actually sampled, without changing the station card.
- **Version and preserve.** Give each published card an immutable revision and effective date. Use the same station ID for routine updates; a move that changes the scientific sampling site requires a deliberate station decision by the sampling lead. Keep retired cards for historical and paper visits. Bind new drafts to the card/protocol revision they opened with; never rewrite draft or historical visits when the card changes. Paper entry uses the revision in effect on the original sampling date if known; otherwise flag for review.
- **Read-only offline cache.** Download authorized published cards on initial setup and refresh when connected, preferably before leaving shore. Show when the local copy last refreshed and distinguish stale or unavailable data from confirmed current status. New visits use the latest published card available on the device. If a visit syncs with a superseded or retired card, preserve the readings and flag the revision for review. A cached card is not clearance to sample.

## Offline entry from paper

- **Enter from paper** is a separate entry point on Visits. It uses preloaded station cards and the same local save, resume, repeat, partial, sync and review flow as field capture. It does not request GPS or require network access.
- Record the original sampling date, local time if known, lake/site, and original observer details when available. Keep transcription time and recorder separate. Use only location and accuracy documented on the original form; mark them as transcribed and never use the phone's current location or the planned pin as the actual sample location. Missing or uncertain data is flagged, not invented.
- Copy actual depths, readings and notes as recorded. Don't replace blanks with zeros or silently reinterpret illegible values. Label the visit **Entered from paper** for the reviewer and allow an internal original-sheet reference. A photo is not required in the pilot.
- The reviewer checks for an existing digital visit for that site and sampling time before approval, compares against the original sheet when needed, and resolves any match without silently merging. Approved records use the same export rules, keyed to the original sampling date.

## Visit metadata

- **On-site weather:** record cloud cover (tenths), wind direction and strength, and air temperature (°C). Record water surface conditions separately. Timestamp observations and label them as crew-observed or instrument-measured as appropriate. All work offline; if a field is skipped, leave it unknown rather than assuming calm or clear.
- **Sampling location:** treat the actual position as scientific metadata for comparing repeat visits. At the point of sampling, request a fresh, precise foreground fix. Store the latitude and longitude at the precision reported by the device (WGS84 decimal degrees, with no rounding or snapping at capture), reported horizontal accuracy in metres, fix timestamp, and whether only approximate location was available. Record the observation and the approved station pin revision separately. Display distance from the pin and reported accuracy separately so a small offset is not mistaken for real movement. Allow a crew to log an additional timestamped fix if they move or drift significantly; preserve the initial fix and associate subsequent readings with the applicable fix. No continuous location tracking.
- **Location review:** the sampling lead sets acceptable fix age, accuracy and station deviation for each site. Offer a retry for stale, approximate or low-confidence fixes. If location permission is denied or a usable fix is unavailable, preserve the visit and record the reason and any manual site confirmation without substituting the planned coordinates. Reviewers must see location flags and resolve or document exceptions before approval. Never interpret extra coordinate digits as better accuracy.
- **Sharing:** store these fields with the visit for authorized reviewers. Put applicable weather fields into the BCLSS workbook; do not add precise GPS to the workbook or publish it to the website unless separately approved. Automatic weather enrichment is a later option and must be labeled separately from what the crew observed.

## Data and quality rules

- **Station:** stable ID, lake, access type, approved pin and revision, site reference, buoy status and observation date, protocol ID/revision. Actual location is separate; the app is not a source of official station coordinates. No precise pins belong in this repository unless separately approved for public release.
- **Visit:** stable client-generated UUID, station and protocol revision, recorder ID, sampled-at timestamp with local offset plus UTC, separately stored sync time, condition and depth-method fields, anchoring/tie-off, calibration values with units, raw Secchi readings and calculated average, notes and status. Never substitute sync time for field time.
- **Profile:** visit ID, actual depth (m), parameter, unit, raw reading, validated numeric reading if available, repeat/order, optional timestamp and flag. Temperature is °C and dissolved oxygen is mg/L; keep calibration saturation and barometer readings distinct. Support optional instrument parameters without requiring them for routine entry. Store precision as captured; round only in an export under an agreed rule.
- **Validation:** do not coerce an ambiguous value, synthesize a depth, or clamp a below-zero oxygen instrument reading. Keep the raw reading and flag for review. A valid 0, 0.5 or 1 m reading is distinct from the others. Checklist gaps and unusual values can prompt review without blocking preservation of a partial visit. Pick website-eligibility rules separately from scientific retention rules.
- **Sync:** persist drafts and queued submissions in transactional on-device storage. Key server writes by visit ID and submission revision; retries after a lost acknowledgement must not create another visit. Keep failed writes available for retry. A same-station/same-time overlap from another device is a review flag, not an automatic merge. One recorder per crew in the pilot.
- **Access:** Foundation-owned workspace, named accounts, least-privilege recorder and reviewer roles, server-side access checks, and an auditable review history. A public read model contains only approved chart fields and excludes volunteer identifiers, notes, precise GPS, calibration and attachments. Use synthetic fixtures in this public repo; do not commit raw workbooks, private Drive links, credentials, volunteer data or unpublished coordinates. Define pilot data retention, device loss and backups before collecting real visits.

## Outputs

- **BCLSS Level 1 + Lake Profiles workbook:** one `.xlsx` per site and season, one tab per visit. Use an authorized sanitized copy of the current workbook as a reference; retain its field order, date/time and measurement types, depth rows and notes. Preserve partial profiles and leave unmeasured depths blank. Have the reviewer reconcile it row-for-row with the original field record; confirm handling for repeats, flagged readings and export precision. BCLSS's procedures specify emailing the completed Excel sheet at season end. Its public link labeled Excel points to a PDF URL, so confirm the blank template or an accepted prior submission before using the exporter operationally.
- **Website preview:** approved numeric temperature at exactly **1 m**, keyed by lake, authorized chart station and local sampling date, with units and revision. Don't use 0 m or 0.5 m as a fallback or interpolate. If absent, produce no point. If multiple visits are eligible, flag for review rather than silently choosing. Confirm the exact feed contract and site/date selection rules with the website maintainer.
- **Provincial submissions:** separate from the Level 1 workbook. Confirm each lake's reporting pathway; provincial Level 3 field/lab forms are not in scope for the pilot.

## Build and field-test plan

| Milestone | Work and exit criteria |
| --- | --- |
| 0. Confirm pilot inputs | Foundation nominates a sampling lead, reviewer, website contact and technical owner (roles may overlap). Approve Lost/Nita station cards, the per-site depth prompts and safety workflow. Obtain a sanitized workbook and examples of a complete and partial visit. Name the station manager and agree on who can authorize real-data use and where records are stored. |
| 1. Prove local capture | Time-box a cross-platform spike rather than choosing a stack on paper. Use one iPhone and one Android phone. Demonstrate preloaded site cards and a saved profile that survives airplane mode and app restart. Compare it with paper; if caching, keyboard behaviour or data recovery fails, fix this before building a backend or map integration. |
| 2. Add sync and review | Implement the outbox and retry rules, a small reviewer queue, audit history and export previews. Test failed uploads and lost acknowledgements; verify that retrying produces one visit and that unauthorized accounts cannot view or publish another crew's submissions. |
| 3. Rehearse and pilot | Run the scenarios below with synthetic data first. Then do an authorized supervised Lost dock and Nita boat trial on both platforms, carrying the normal paper backup. At least one recorder should be new to the app. Compare counts, depths and values against the field record; note time, input errors, and volunteer feedback. Use separate fixtures or visits for each device, not two live submissions for the same crew. |
| 4. Go/no-go | Expand only if both platforms pass and the reviewer signs off on workbook and chart output. If the app loses data, forces retyping or distracts from safe work, hold rollout and keep the existing workflow. Only then schedule the other three lakes and arrange deployment/distribution and long-term support. |

### Acceptance checks

1. **Offline:** preload, switch to airplane mode, record half a profile, force-close and reopen, verify every saved field, then finish and reconnect. Simulate a dropped acknowledgement and retry. Exactly one server visit and the expected readings arrive.
2. **Location and partials:** complete a dock visit without GPS and verify that the coordinates and accuracy remain blank; capture a GPS fix with a reported accuracy on another visit and verify the full coordinate precision, timestamp, reported accuracy and station revision survive offline sync. Simulate moving mid-profile and verify the second fix does not overwrite the first; confirm an approximate or stale fix is flagged for review without discarding measurements. Save crew-observed weather offline and confirm it appears in the workbook, not the chart feed. On the boat, record that the buoy is unavailable and save only the readings taken. A separate unsafe/deferred scenario creates no public value and no fabricated sample.
3. **Depth and flags:** use synthetic 0, 0.5 and 1 m readings, a non-standard terminal depth, a repeated reading, a blank, and a below-zero oxygen instrument value. Verify that the reviewer can distinguish them. A partial visit with no reviewed 1 m reading produces no website point.
4. **Review and exports:** correct a reading with a reason, then approve. The original and correction remain visible; output reflects only the approved revision. Open the workbook in Excel and Sheets, verify tab count, units, data types, notes and values against the reviewed record, and make sure the website preview contains no private fields.
5. **Paper transcription:** in airplane mode, transcribe a synthetic prior visit with a blank and an unclear value; close and resume. Confirm no GPS prompt, distinct sampling/transcription timestamps, retained raw data, visible paper provenance, and duplicate review when a digital record already exists. An approved numeric 1 m reading uses the original sampling date in the chart preview.
6. **Station setup:** publish a revised pin or depth protocol from a station-manager account; verify both platforms receive the same revision and can read it offline. Verify recorder and reviewer write attempts are rejected. Resume a pre-existing offline draft and sync it: original station/protocol revision and readings remain intact, with a review flag if superseded.
7. **Usability:** record in bright conditions with the crew's normal equipment, without operating the phone while handling the boat or probe. No missed, lost or duplicated data; no second transcription. Compare active entry and review time with the paper-plus-existing-workbook baseline, and fix any step the trial crew finds slower or harder before expansion.

## References

- [Whistler Lakes Conservation Foundation volunteer monitoring](https://whistlerlakes.ca/vlmp/)
- [Whistler Lakes public temperature charts](https://whistlerlakes.ca/live-lake-temperatures/)
- [BCLSS monitoring programs](https://www.bclss.org/programs)
- [BCLSS Level 1 + Lake Profiles: field procedures and submission](https://www.bclss.org/wp-content/uploads/2024/03/BCLSMP_Level-1enhanced_Field-Procedures_March2024.pdf)
- [BCLSS Level 1 + Lake Profiles: field form](https://www.bclss.org/wp-content/uploads/2024/03/BCLSMP_Level-1enhanced_Field-Form_March2024.pdf)
- [BCLSS LakeKeepers manual](https://www.bclss.org/wp-content/uploads/2022/08/LakeKeepers-Manual-FINAL-July-4-2022-reduced.pdf)
