# WLCS agent guidance: prototype UX

Read [the prototype spec](README.md) before changing the UI. This file defines how the pilot should feel and behave on iPhone and Android. These are implementation and review criteria, not a claim that the app already exists.

## Design priorities, in order

1. **Safe to pause, safe to stop.** The app supports the Foundation's field procedure; it does not decide whether a crew should go out, navigate a boat, or handle equipment. There's always a visible way to pause, finish partial, or defer. Don't pressure a crew to complete a profile or fix their location while on the water.
2. **Trust the save.** Core capture must work after initial setup with no internet. Never make a saved reading disappear when the keyboard closes, the user backs out, the phone sleeps, or a request fails. Tell the recorder where the data is and what still needs to happen.
3. **Make the next reading easy.** Optimize for a volunteer hearing numbers read aloud at the dock or in a boat. They should always know the lake, current depth, expected units, and what the next tap will do. Show extra settings and instrument fields only when relevant.
4. **Preserve what happened.** A skipped reading is not zero. An unusual value is not automatically wrong. A partial visit is useful. Keep the raw measurement, actual depth, and actual location distinct from any suggested or corrected value.
5. **Use familiar controls.** Prefer native input, navigation, and permission patterns. Avoid gesture-only actions, dense spreadsheet layouts, and custom controls without accessibility semantics. Keep precise coordinates and volunteer details inside authorized views.

## Screen flow

| Screen | What leads | Interaction and fallback |
| --- | --- | --- |
| Visits | **Resume visit** when a local draft exists; otherwise **Choose station** | Each item shows lake/site, visit date, and a text status. Surface drafts and unsynced visits above history. Resuming opens the last unfinished step with the saved values visible. Don't create a second visit on double tap. |
| Station card | Lake and station name; **Start visit** | Show dock/boat access, cached site description, station pin and when the buoy status was last verified. An unavailable map is not a blocker; don't hide the text directions or the **Defer visit** action. Do not imply that a missing buoy changes the approved station. |
| Sampling location | **Capture location** at the actual sampling point | Trigger the OS permission prompt in context and only in the foreground. Show freshness, distance from the station pin, and the phone's reported horizontal accuracy as separate facts. For example: “18 m from station · phone accuracy ±12 m.” Offer **Retry location** or **Continue with note** if it is weak or unavailable. A new fix after drift does not replace the original. No background permission or continuous tracking. |
| Visit setup | A few short groups: **Conditions**, **Instrument**, **Water clarity** | Present crew-observed weather and water conditions separately. Keep reported units explicit. Record both Secchi readings and show the calculated result without replacing the inputs. Required-for-review fields can be completed later; they must not block draft saving. |
| Depth entry | Current depth prominently, then **Temperature (°C)** and **Dissolved oxygen (mg/L)** | One depth at a time by default. Show whether it is suggested or edited and the previously recorded depth. Use **Save & next depth** as the main action; it advances only after saving locally and never copies the last values into the next slot. Provide labeled alternatives to change depth, add a repeat, skip a measurement, or see saved depths. Pausing keeps unfinished text; advancing does not mark an invalid entry as valid. |
| Finish | A compact list of captured depths and any review flags; **Send for review** | Allow **Finish partial** with a short reason and leave genuinely unmeasured fields blank. Offline submission queues the visit and makes that clear. A deferred visit never becomes a sample. Destructive discard is separate from Back and requires explicit confirmation. |
| Review | What needs attention first: location, missing readings, unusual values, duplicates | Show raw value, any correction, and reason together. Keep **Return for correction** separate from **Approve**; approval is not publication. Preview what will appear in the workbook and chart, including “No approved 1 m temperature” when applicable. |

## Field interaction rules

- **Readable in glare.** Start with a plain, high-contrast light treatment, strong text, and generous spacing. Use at least 48 × 48 logical units for frequent targets (points on iOS, dp on Android), with enough separation to avoid accidental taps. Don't rely on hue alone for GPS, validation, or sync status.
- **Work with the keyboard.** Use numeric input that accepts decimals and negative values where needed, including the device's locale decimal separator. Keep depth and units visible as inputs receive focus. Keep the save/advance action reachable with the keyboard open; never require an unlabeled swipe. Test with larger system text, VoiceOver and TalkBack. Labels must identify the field and unit, and focus must advance predictably.
- **Do not guess.** Leave unknown weather and coordinates blank, not calm, clear, or the planned pin. Never infer 1 m from another depth, round raw coordinates on capture, discard a negative oxygen reading, or convert an ambiguous text value silently. Pair each warning with a clear next action and use inline messages rather than repeated modal alerts.
- **Make recovery visible.** Use distinct states such as **Saving…**, **Saved on this phone**, **Queued · waiting for connection**, **Synced · awaiting review**, and **Could not sync · Retry**. If saving locally fails, don't advance or claim the entry is saved; keep the input available and offer retry. Keep review state separate from sync: a synced visit is not approved. Don't log real observations, identities or coordinates to analytics or screenshots in this public repo.
- **Keep the normal path short.** Don't show a confirmation on every depth. Extra parameters, repeats, notes, and GPS troubleshooting are available on demand, not more steps everyone must complete. Put visible safety, information hierarchy, and stability ahead of visual polish.

## What to build and verify first

Start with the **depth-entry and resume loop** using synthetic data. Build station/map polish, sync and the review screen only once this loop works on both platforms. For UI changes, note what was verified on a real iPhone and Android phone and what was only checked in a simulator. Never mark the real-device checks complete based on screenshots alone.

- [ ] **Typical entry:** a first-time volunteer can identify the current depth and units, enter a ten-depth synthetic profile, correct an earlier value, and find the completed readings without help. Time active entry and record wrong-depth entries or backtracks; compare with paper. Count transcription separately. No missed or duplicated rows.
- [ ] **Interruptions:** in airplane mode, record several depths plus an unfinished entry, background/force-close the app and reopen it. Verify the last saved numbers, unfinished input and resume position. Reconnect after queueing; a retry must leave one visit, not two.
- [ ] **Exceptions:** try no map, denied/approximate GPS, a drift fix, skip, actual depth differing from suggestion, a repeat, and a partial finish. A weak fix doesn't erase measurements; a partial without a 1 m measurement produces no chart point. Try local-save and sync failures, and confirm the UI states aren't interchangeable.
- [ ] **Accessibility and field usability:** check strong light, wet-hand operation when safe, enlarged text, keyboard overlap, and VoiceOver/TalkBack reading order. Verify text labels still communicate every status without colour. Use controlled conditions and the existing paper backup for actual field work.
- [ ] **Review:** reconcile an approved workbook and chart preview against the original record. Test a flawed reading, a correction, and a missing 1 m value. The reviewer must know what changed and which records, if any, are eligible for publication.

Keep the normal field flow simple. Leave cosmetics, advanced mapping, and device integration out of the first usability test.
