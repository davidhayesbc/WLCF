package ca.whistlerlakes.wlcf.sandbox

import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject

/** Narrow sandbox transport. Tokens, account details and arbitrary provider messages stay native. */
internal class DemoSheetApi(
  private val file: String,
  private val token: String,
  private val fakeTransport: ((String, JSONObject?) -> Response)? = null,
) {
  companion object {
    private const val MIME = "application/vnd.google-apps.spreadsheet"
    private const val PREFIX = "WLCF Demo v1 "
    private const val INTAKE = "WLCF Intake v1 "
    private const val MAX = 1048576
    private val validId = Regex("[a-z0-9-]{8,80}")
    private val number = Regex("[+-]?(?:[0-9]+(?:[.,][0-9]*)?|[.,][0-9]+)")
    private val date = Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")
    private val time = Regex("[0-2][0-9]:[0-5][0-9](?::[0-5][0-9])?")
    private val profileToken = Regex("[0-9a-f]{64}")
    private fun digest(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8))
    private fun hash(s: String) = digest(s).joinToString("") { "%02x".format(it.toInt() and 255) }
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")
    fun validActor(value: String) = profileToken.matches(value)
  }

  private val sheets = "https://sheets.googleapis.com/v4/spreadsheets/$file"
  internal data class Response(val code: Int, val json: JSONObject?)
  private data class Sheet(val id: Int, val title: String, val hidden: Boolean, val rows: Int, val columns: Int)

  private fun request(url: String, data: JSONObject? = null): Response {
    fakeTransport?.let { return it(url, data) }
    val http = URL(url).openConnection() as HttpURLConnection
    try {
      http.connectTimeout = 10000
      http.readTimeout = 10000
      http.instanceFollowRedirects = false
      http.setRequestProperty("Authorization", "Bearer $token")
      if (data != null) {
        http.requestMethod = "POST"
        http.doOutput = true
        http.setRequestProperty("Content-Type", "application/json; charset=UTF-8")
        val body = data.toString().toByteArray(Charsets.UTF_8)
        http.setFixedLengthStreamingMode(body.size)
        http.outputStream.use { it.write(body) }
      }
      val code = http.responseCode
      if (code != 200) return Response(code, null)
      val bytes = ByteArrayOutputStream()
      http.inputStream.use { input ->
        val chunk = ByteArray(4096)
        while (true) {
          val read = input.read(chunk)
          if (read < 0) break
          if (bytes.size() + read > MAX) throw ApiError("sheet_size")
          bytes.write(chunk, 0, read)
        }
      }
      return Response(code, JSONObject(bytes.toString("UTF-8")))
    } finally { http.disconnect() }
  }

  private class ApiError(val status: String) : Exception()
  private fun responseData(response: Response): JSONObject = response.json ?: throw ApiError(when(response.code) {
    401 -> "authorization"
    403 -> "sheet_access"
    404 -> "not_found"
    429 -> "sheet_busy"
    else -> "sheet_unavailable"
  })

  private fun verifyFile(editor: Boolean) {
    val metadata = responseData(request("https://www.googleapis.com/drive/v3/files/$file" +
      "?fields=id,mimeType,capabilities(canModifyContent)&supportsAllDrives=true"))
    if (metadata.optString("id") != file) throw ApiError("wrong_file")
    if (metadata.optString("mimeType") != MIME) throw ApiError("not_native")
    if (editor && metadata.optJSONObject("capabilities")?.optBoolean("canModifyContent") != true) throw ApiError("not_editor")
  }

  private fun actor(): String {
    val about = responseData(request("https://www.googleapis.com/drive/v3/about?fields=user(permissionId)"))
    val permission = about.optJSONObject("user")?.optString("permissionId")
    if (permission.isNullOrBlank()) throw ApiError("account_unavailable")
    // Salt the account fingerprint with the selected file; never return Google's raw identifier.
    return hash("WLCF demo v1:$file:$permission")
  }
  private fun metadata(): List<Sheet> {
    val obj = responseData(request("$sheets?fields=spreadsheetId,sheets(properties(sheetId,title,sheetType,hidden,gridProperties(rowCount,columnCount)))"))
    if (obj.optString("spreadsheetId") != file) throw ApiError("wrong_file")
    val rows = obj.optJSONArray("sheets") ?: JSONArray()
    if (rows.length() > 500) throw ApiError("sheet_size")
    return (0 until rows.length()).mapNotNull { i ->
      val p = rows.optJSONObject(i)?.optJSONObject("properties") ?: return@mapNotNull null
      if (p.optString("sheetType", "GRID") != "GRID") null else {
        val grid = p.optJSONObject("gridProperties")
        Sheet(p.getInt("sheetId"), p.getString("title"), p.optBoolean("hidden"),
          grid?.optInt("rowCount") ?: 0, grid?.optInt("columnCount") ?: 0)
      }
    }
  }
  private fun values(ranges: List<Pair<String, String>>): List<JSONArray> {
    if (ranges.isEmpty()) return emptyList()
    val q = ranges.joinToString("&") { (title, range) ->
      "ranges=" + enc("'" + title.replace("'", "''") + "'!" + range)
    }
    val obj = responseData(request("$sheets/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&$q"))
    if (obj.optString("spreadsheetId") != file) throw ApiError("wrong_file")
    val results = obj.optJSONArray("valueRanges") ?: throw ApiError("sheet_unavailable")
    if (results.length() != ranges.size) throw ApiError("sheet_unavailable")
    return ranges.indices.map { results.optJSONObject(it)?.optJSONArray("values") ?: JSONArray() }
  }

  private fun validPayload(input: String, id: String): Boolean {
    if (input.length > 24000 || !validId.matches(id)) return false
    val o = JSONObject(input)
    val fields = setOf("schema", "id", "date", "time", "source", "status", "readings")
    if (o.keys().asSequence().toSet() != fields || o.optInt("schema") != 1 || o.optString("id") != id
      || o.optString("source") !in setOf("field", "paper") || o.optString("status") !in setOf("complete", "partial")
      || !(o.optString("date").isEmpty() || date.matches(o.optString("date")))
      || !(o.optString("time").isEmpty() || time.matches(o.optString("time")))) return false
    val readings = o.optJSONArray("readings") ?: return false
    if (readings.length() !in 1..300) return false
    return (0 until readings.length()).all row@ { i ->
      val r = readings.optJSONArray(i) ?: return@row false
      r.length() == 3 && (0..2).all cell@ { j ->
        val x = r.opt(j) as? String ?: return@cell false
        x.length <= 32 && ((j > 0 && x.isEmpty()) || number.matches(x))
      }
    }
  }

  fun connect(expectedActor: String = ""): String = protect {
    verifyFile(true)
    val current = actor()
    if (expectedActor.isNotEmpty() && current != expectedActor) return@protect "account_changed"
    JSONObject().put("status", "connected").put("actor", current).toString()
  }

  fun submit(expectedActor: String, id: String, payload: String): String =
    send(expectedActor, id, payload, false)

  fun submitVisit(expectedActor: String, id: String, payload: String): String =
    send(expectedActor, id, payload, true)

  private fun send(expectedActor: String, id: String, payload: String, field: Boolean): String = protect {
    if (!validActor(expectedActor) || !validId.matches(id)) return@protect "invalid"
    val expected = if (field) runCatching { fieldRows(payload, id) }.getOrNull() ?: return@protect "invalid"
      else if (validPayload(payload, id)) outputRows(payload) else return@protect "invalid"
    val columns = if (field) 4 else 3
    val firstReading = if (field) expected.indexOfFirst { it.size == 4 && it[0] == "Depth (m)" } + 1 else Int.MAX_VALUE
    verifyFile(true)
    if (actor() != expectedActor) return@protect "account_changed"
    val title = if (field) INTAKE + id else PREFIX + id
    val current = metadata().find { it.title == title }
    if (current != null) return@protect verifyExisting(current, expected, columns, firstReading)

    val hashBytes = digest(title)
    val tabId = ((hashBytes[0].toInt() and 127) shl 24) or ((hashBytes[1].toInt() and 255) shl 16) or
      ((hashBytes[2].toInt() and 255) shl 8) or (hashBytes[3].toInt() and 255)
    val add = JSONObject().put("addSheet", JSONObject().put("properties",
      JSONObject().put("sheetId", tabId).put("title", title).put("gridProperties",
        JSONObject().put("rowCount", expected.size).put("columnCount", columns))))
    val entries = JSONArray()
    for ((i, row) in expected.withIndex()) {
      val cells = JSONArray()
      for ((j, cell) in row.withIndex()) {
        val value = when {
          cell.isEmpty() -> null
          i >= firstReading && j < 3 -> JSONObject().put("numberValue", cell.replace(',', '.').toDouble())
          else -> JSONObject().put("stringValue", cell)
        }
        cells.put(if (value == null) JSONObject() else JSONObject().put("userEnteredValue", value))
      }
      entries.put(JSONObject().put("values", cells))
    }
    val write = JSONObject().put("updateCells", JSONObject()
      .put("start", JSONObject().put("sheetId", tabId).put("rowIndex", 0).put("columnIndex", 0))
      .put("fields", "userEnteredValue").put("rows", entries))
    val body = JSONObject().put("requests", JSONArray().put(add).put(write))
    // Add and fill are atomic. If a competing retry won or Google's response was lost, only
    // exact content in the existing named tab counts; never modify a tab that already exists.
    val response = request("$sheets:batchUpdate", body)
    if (response.code == 200 || response.code == 400 || response.code == 409) {
      val found = metadata().find { it.title == title }
      if (found != null) return@protect verifyExisting(found, expected, columns, firstReading)
      return@protect "sheet_conflict"
    }
    responseData(response)
    "sheet_unavailable"
  }

  private fun outputRows(payload: String): List<List<String>> {
    val data = JSONObject(payload)
    val readings = data.getJSONArray("readings")
    return listOf(listOf(payload), listOf("WLCF · synthetic demo visit"),
      listOf("Sample date", data.getString("date"), data.getString("time")),
      listOf("Capture", data.getString("source"), data.getString("status")),
      listOf("Depth (m)", "Temperature (°C)", "Dissolved oxygen (mg/L)")) +
      (0 until readings.length()).map { i -> (0..2).map { j -> readings.getJSONArray(i).getString(j) } }
  }


  /** One private intake tab per immutable visit. Existing tabs are never edited. */
  private fun fieldRows(payload: String, id: String): List<List<String>> {
    require(payload.length <= 40000)
    val data = JSONObject(payload)
    require(data.getInt("schema") == 1 && data.getInt("submissionRevision") == 1 && data.getString("id") == id)
    require(date.matches(data.getString("date")) && time.matches(data.getString("time")))
    require(data.getString("source") in setOf("field", "paper") && data.getString("status") in setOf("complete", "partial"))
    fun item(row: JSONArray, i: Int, max: Int): String =
      (row.get(i) as String).also { require(it.length <= max) }
    val station = data.getJSONArray("station").also { require(it.length() == 4) }
    val protocol = data.getJSONArray("protocol").also { require(it.length() == 6) }
    val fields = data.getJSONArray("fields").also { require(it.length() <= 32) }
    val entries = data.getJSONArray("observations").also { require(it.length() in 1..300) }
    var measured = false
    val observations = (0 until entries.length()).map { i ->
      val row = entries.getJSONArray(i).also { require(it.length() == 4) }
      val m = item(row, 0, 32)
      val t = item(row, 1, 32)
      val o = item(row, 2, 32)
      val skip = item(row, 3, 16)
      require(number.matches(m) && m.replace(',', '.').toDouble() >= 0)
      require(listOf(t,o).all { it.isEmpty() || number.matches(it) })
      require(if (t.isNotEmpty() || o.isNotEmpty()) skip.isEmpty() else skip in setOf("not-reached","not-measured"))
      if (t.isNotEmpty() || o.isNotEmpty()) measured = true
      listOf(m,t,o,skip)
    }
    require(measured)
    return listOf(listOf(payload), listOf("WLCF · intake visit", id, "Revision 1", hash(payload)),
      listOf("Organization / lake",item(station,0,256),item(station,1,256)),
      listOf("Station / ID",item(station,2,256),item(station,3,256)),
      listOf("Pack / revisions",item(protocol,0,256),item(protocol,1,12),item(protocol,2,12)),
      listOf("Protocol / revision",item(protocol,3,256),item(protocol,4,12)),
      listOf("Sample date / local time",data.getString("date"),data.getString("time"),item(protocol,5,128)),
      listOf("Capture / status",data.getString("source"),data.getString("status")),
      listOf("Partial reason",data.getString("reason").also { require(it.length <= 256) })) +
      (0 until fields.length()).map { i ->
        val row=fields.getJSONArray(i).also { require(it.length() == 2) }
        listOf(item(row,0,120).also { require(it.isNotBlank()) },item(row,1,256))
      } + listOf(listOf("Depth (m)", "Temperature (°C)", "Dissolved oxygen (mg/L)", "Skip reason")) + observations
  }

  private fun verifyExisting(sheet: Sheet, expected: List<List<String>>, columns: Int, firstReading: Int): String {
    if (sheet.rows < expected.size || sheet.columns < columns) return "sheet_conflict"
    val actual = values(listOf(sheet.title to "A1:${if (columns == 4) "D" else "C"}${expected.size}")).first()
    // Blanks are omitted at the end of a Sheets row, but are never zero.
    val matches = actual.length() == expected.size && expected.indices.all { i ->
      val row = actual.optJSONArray(i)
      (0 until columns).all { j ->
        val wanted = expected[i].getOrElse(j) { "" }
        val value = row?.opt(j) ?: ""
        if (i >= firstReading && j < 3 && wanted.isNotEmpty())
          value is Number && value.toDouble() == wanted.replace(',', '.').toDouble()
        else value == wanted
      }
    }
    return if (matches) "delivered" else "sheet_conflict"
  }

  fun history(includeIntake: Boolean = false): String = protect {
    verifyFile(false)
    val tabs = metadata().filter { !it.hidden }
    val intakeTabs = if (includeIntake) tabs.filter { it.title.startsWith(INTAKE) && it.rows >= 2 && it.columns >= 4 }.takeLast(12).reversed() else emptyList()
    val appTabs = if (includeIntake) emptyList() else tabs.filter { it.title.startsWith(PREFIX) && it.rows >= 1 && it.columns >= 1 }.takeLast(20).reversed()
    val legacyTabs = tabs.filter { !it.title.startsWith(PREFIX) && !it.title.startsWith(INTAKE) && it.rows >= 26 && it.columns >= 10 }
      .takeLast(20).reversed()
    // The small measurement slice deliberately excludes the example column, initials, notes and exact GPS.
    val samples = JSONArray()
    for (batch in intakeTabs.chunked(3)) {
      val cells = values(batch.map { it.title to "A1:D2" })
      for ((i, tab) in batch.withIndex()) {
        val id = tab.title.removePrefix(INTAKE)
        val cell = cells[i].optJSONArray(0)?.optString(0) ?: continue
        val marker = cells[i].optJSONArray(1) ?: continue
        if (!validId.matches(id) || !runCatching { fieldRows(cell, id) }.isSuccess
          || marker.optString(0) != "WLCF · intake visit" || marker.optString(1) != id
          || marker.optString(2) != "Revision 1" || marker.optString(3) != hash(cell)) continue
        val data = JSONObject(cell)
        // Expose profile values only, not initials, notes or other field metadata.
        val safe = JSONObject().put("id", id)
        for (key in listOf("date", "time", "source", "status")) safe.put(key, data.getString(key))
        safe.put("station", data.getJSONArray("station")).put("observations", data.getJSONArray("observations"))
        samples.put(JSONObject().put("kind", "intake").put("payload", safe.toString()))
      }
    }
    val appCells = values(appTabs.map { it.title to "A1" })
    for ((i, tab) in appTabs.withIndex()) {
      val cell = appCells[i].optJSONArray(0)?.optString(0) ?: continue
      val id = tab.title.removePrefix(PREFIX)
      if (runCatching { validPayload(cell, id) }.getOrDefault(false))
        samples.put(JSONObject().put("kind", "app").put("payload", cell))
    }
    for (batch in legacyTabs.chunked(5)) {
      if (samples.length() >= 32) break
      val cells = values(batch.flatMap { listOf(it.title to "J5:J9", it.title to "B25:D${minOf(it.rows,100)}") })
      for ((i, tab) in batch.withIndex()) {
        val identity = cells[i*2]
        val profile = cells[i*2+1]
        if (identity.optJSONArray(0)?.optString(0)?.trim()?.uppercase() != "YOUR DATA") continue
        val header = profile.optJSONArray(0) ?: continue
        if (!header.optString(0).contains("depth", true) || !header.optString(1).contains("temp", true)
          || !(header.optString(2).contains("d.o", true) || header.optString(2).contains("oxygen", true))) continue
        val sample = JSONObject().put("kind", "legacy").put("sampleId", tab.id).put("identity", identity).put("profile", profile)
        if (sample.toString().length <= 14000 && samples.length() < 32) samples.put(sample)
      }
    }
    JSONObject().put("status", "loaded").put("samples", samples)
      .put("limited", appTabs.size + intakeTabs.size + legacyTabs.size < tabs.size).toString()
  }

  private inline fun protect(f: () -> String): String = try { f() }
    catch (e: ApiError) { e.status }
    catch (_: Exception) { "sheet_unavailable" }
}
