# Android demo Sheet phone check

Use a signed preview on the Pixel, the privately shared **native** Google Sheets demo workbook, and synthetic readings only. This is a phone acceptance script, not a report that the checks passed. Do not open or select the live collection workbook. Do not publish the demo workbook link, account, or measurements.

## Before starting

- Get the installable [Android preview](https://github.com/davidhayesbc/WLCF/releases), and record the exact version and build number.
- Use the same registered Android package and signer. In the OAuth client's Cloud project, enable Google Drive, Picker and **Sheets** APIs. For separate roles and links see [Cloud setup](google-cloud-project-setup.md#enable-the-apis-in-the-same-project).
- Use an authorized Google test account with editor access to the exact demo workbook. A sign-in success alone does not prove file access or a working Sheets API.

## Check the normal flow

1. **Record offline first.** In airplane mode, go through New visit, select the built-in demo station, enter two synthetic values, then pause midway through the next one. Force-close and open the app. Confirm it resumes at the same depth with the unfinished value still there. Finish and save. Check the past visit on the phone without using Google.
2. **Try the paper shortcut.** Open Enter from paper and confirm it uses the same lake picker and Visit Details screen. The sampling date and time start blank; use the paper values. No GPS prompt or attachment. Save a partial with a reason, and confirm it remains separate from the first saved visit.
3. **Connect on shore.** Use Settings to configure the private demo workbook. Reconnect, choose the authorized Google account and select the exact workbook in the Picker. Verify the app reports access for that workbook, not merely an OAuth grant. Cancel one attempt and confirm cancellation is not shown as success.
4. **Send deliberately.** On the synthetic demo visit, select **Send to demo Sheet**, verify the destination and confirm **Send visit** as a separate action. Confirm precisely one new app-created demo tab appears in the authorized workbook with the expected numeric data; existing tabs must not change. Check repeatedly tapping Send and retrying the same visit do not create another tab. If the network drops and the app cannot confirm the result, the local visit must remain; retry using the same account and exact file.
5. **Read demo samples.** From Past visits tap **Load samples from demo Sheet**. Confirm source is labelled, the profile and exact table match one existing valid workbook visit, blanks aren't shown as zero, and the read-only sample cannot be sent or edited. New demo history must not overwrite local visit history. Try unauthorised account or an incorrect file; the normal local workflow must still work.
6. **Import a station pack.** In Settings, open lake/station JSON, choose the [WLCF-branded synthetic pack](fixtures/test-wlcf-organization-pack.json) downloaded as a JSON file, review the parsed pack, then confirm import. Reopen the app offline and check station names and revision. Try malformed JSON or cancel preview; the active pack should remain unchanged. Confirm that imported stations do not change the demo workbook or redirect sends.
7. **Import by URL.** In Lake data, tap **Import from URL**, paste the public GitHub file link for the [alternative synthetic pack](fixtures/test-branded-organization-pack.json), and tap **Preview lake data**. Cancel the first preview and confirm the active pack is unchanged. Reopen and confirm, then check it works offline. Try an invalid or offline link; no data should be replaced. A previously active identical revision should say it is already loaded.
8. **Diagnostics.** On shore, try Test GPS with actual precise and approximate permissions and with location denied. No diagnostic fix is attached to a visit. Test Google authorization and sandbox access independently; neither diagnostic writes rows. No exact coordinates, workbook details or Google account identity in shared screenshots.

Report failures with the build number, step and visible status. Phone verification covers the tested device, account and workbook only; iOS and live collection are out of this demo.
