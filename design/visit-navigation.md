# Visit navigation and depth profiles

Design for offline visit capture and history. Production stations and delivery are out of scope. The Android preview separately supports [synthetic demo Sheet send and read-only samples](demo-exchange-contract.md), independent of local save and of the Google diagnostics.

See the [current mockups and walkthrough](mockups/README.md) for illustrated screens and diagnostic states.

## Launch and home

Show the organization's local logo and name during startup, then go straight to Home as soon as the app is ready. No timed splash, animation requirement, internet fetch or sign-in. If the OS splash cannot change after installing a different organization's pack, use a neutral first frame and render the imported logo on the first app frame. Show the organization name in text even if the logo is missing.

Home has two large actions: **New visit** and **Past visits**. If there is unfinished work, put a **Resume visit** card first with lake, sampling date and the next step or depth. Keep application setup out of that main path. Test builds always identify themselves clearly.

## New visit: collect readings

**Home → Choose lake → Visit details → Depth readings → Review and save**

1. Choose a lake from the cached organization pack, with text labels and no dependency on a map. If the lake has one station, confirm it inline; if there are several, explicitly choose the station. Expose station directions and foreground GPS as optional actions from the visit, not a separate compulsory screen.
2. Open **Visit details** with lake and station visible. Default the editable sampling date/time from the station's local clock for an on-site visit, and default recorder initials from setup without silently replacing the actual crew. Put observed air temperature, cloud cover, wind and water surface first. Keep Secchi and calibration in collapsible sections. Unknown observations stay blank; details can be filled in later. The **Enter from paper** Home shortcut opens the same lake/station picker and the same **Visit details** form in **From paper** mode, with no extra screen. Sampling date and time start blank and editable; the helper asks for the original values from the paper form. Hide visit GPS actions and never request or attach the device location in this mode. Reuse the same depth readings, review, save and resume screens; keep the mode on the draft and show the paper source on review and history.
3. **Start depth readings** leads to one depth per screen, with depth and units prominent, large numeric controls and **Save & next depth** first. Show progress, with **Pause visit** just below the primary controls. Keep saving reachable when the keyboard is open. Resume offline at the saved step with unfinished text intact.
4. Present a review of recorded and missing depths, with visible correction actions. **Save visit** stores the record locally, including a partial and its reason. An explicit demo Sheet send, when available, remains separate from save. A saved visit in the list does not mean it reached a Sheet.

## Past visits: find and read a profile

**Home → Choose lake → Choose visit → Profile**

- List visits newest first by **sampling** date, not entry or upload date. Show date, station, number of recorded depths, and plain-language status such as **Saved on this phone** or **Partial**. Keep drafts under Resume; do not mislabel unfinished records as completed. Local history works without network. Android can separately load read-only samples from the configured demo Sheet. It does not read live monitoring workbooks.
- Open a read-only **Profile**. Lead with lake, station, sampling date/time and status. Show an optional one-line conditions summary. Put original visit details below the readings. Corrections, when supported, are a separate deliberate action.
- Put **depth (m)** on a shared visual convention, with the surface at the top and deeper values down the screen. Show one horizontal measurement scale at a time with large **Temperature (°C)** and **Dissolved oxygen (mg/L)** choices. Label both axes with units and show numeric ticks aligned to the plotted scale. Use whole-metre depth ticks on both charts: every 1 m through a plotted range of up to 5 m, then wider whole-metre intervals for deeper profiles. Keep depth ticks unchanged when switching measurements within a visit. Plot fractional measurements at their actual depth, between the grid lines. Use discrete markers for the samples. Clear points and grid lines should work without colour; do not use a dual-axis chart or require touch precision. If segments are drawn, do not bridge recorded missing samples or extrapolate; repeated depths remain distinct observations and must never be automatically averaged.
- Put a clearly labelled **Readings table** under the chart with actual depth, exact temperature and exact dissolved oxygen values, units, and missing/repeated flags. No 1 m value is inferred from another depth. A no-data or one-point profile is still readable. Chart labels, status and table must work with large text and VoiceOver/TalkBack. Configurable additional measurements can wait for confirmed schema and units.

## Diagnostics

Open **Settings & diagnostics → Diagnostics** from Home. Offer separate foreground GPS and Google connection checks, with no dependency for either New visit or Past visits. Real GPS test fixes are transient, never compared with the demo pin or attached to a draft. The Android Google check distinguishes app authorization from native sandbox Sheet file-level edit access; neither reads or writes cells. See the [diagnostics board](mockups/05-diagnostics.svg) and [test states](mockups/README.md#diagnostics-states-and-privacy).

## Test the first offline handoff

Use fake lakes and depth data. Confirm a new visit reaches depth entry without network or login; force-close mid-read and resume without losing edits. Find a finished visit and a partial in History without accidentally editing either. Verify an irregular depth, a repeated depth and a missing reading are portrayed correctly; compare chart markers and rows with the fixture. On a phone, try the flow one-handed and with large system text before approving it for a field pilot.

## Field-flow polish and variable lake depth

- A lake with one station opens Visit Details directly; a lake with multiple stations shows the station choices. Demo location tools stay tucked under Station & GPS, separate from the real foreground GPS diagnostic. Importing a single-lake setup does not replace the app’s organization branding.
- Conditions, Water & instrument, Depth readings, and Review share progress. Continue and Pause stay reachable while completing the forms. The compass picker keeps arrows beside the direction labels and does not expand the main form. Secchi pair and reported-average entry preserve each other’s raw values.
- Choosing **Not reached** or **Not measured** records a skipped depth, not a number. If today's lake depth was entered, the app can explicitly skip the remaining suggested depths below that bottom, but cannot replace an existing reading or an unfinished numeric entry. A visit can be completed with skipped depths if at least one depth was measured and no steps remain unfinished. **Finish partial** handles ending early without resolving the remaining steps.
- Review counts measured, skipped and unfinished separately. Correcting a reading returns to the original screen and depth. Paper entries do not default to today; if original date or time is unknown, confirm local-only saving without fabricating a value. Invalid entered dates/times need correction or explicit removal.
- **Discard unfinished visit** is a separate two-step action, not Pause or Back. It only deletes the current local draft, with no changes to previously saved visits. If deletion fails, the draft remains available.
- History distinguishes local visits from read-only Sheet samples. Profiles use one switched measurement axis and an exact readings table; skipped values stay out of the plot. Google sign-in, lake Sheet access and demo Sheet setup are distinct checks; none of these screens send observations.
