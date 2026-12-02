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
      run {
        val grid = if (p.optString("sheetType", "GRID") == "GRID") p.optJSONObject("gridProperties") else null
        Sheet(p.getInt("sheetId"), p.getString("title"), p.optBoolean("hidden"),
          grid?.optInt("rowCount") ?: 0, grid?.optInt("columnCount") ?: 0)
      }
    }
  }
  private fun values(ranges: List<Pair<String, String>>, formulas: Boolean = false): List<JSONArray> {
    if (ranges.isEmpty()) return emptyList()
    val q = ranges.joinToString("&") { (title, range) ->
      "ranges=" + enc("'" + title.replace("'", "''") + "'!" + range)
    }
    val obj = responseData(request("$sheets/values:batchGet?valueRenderOption=${if (formulas) "FORMULA" else "UNFORMATTED_VALUE"}&dateTimeRenderOption=SERIAL_NUMBER&$q"))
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

  private data class FormDelivery(val visit: String, val sheet: Int, val checksum: String, val source: String, val status: String)
  private val formKey = "wlcf.field-form.v1"
  private val formLock = "wlcf.field-form.slot.v1"
  private val formTitle = Regex("VISI?T\\s+[0-9]+", RegexOption.IGNORE_CASE)
  private val printedDepths = (0..20).toList() + listOf(25,30,35,40,45,50)
  private fun stableKey(seed: String): Int {
    val bytes = digest(seed)
    return (java.nio.ByteBuffer.wrap(bytes).int and 0x7fffffff).coerceAtLeast(1)
  }
  private fun visitMarkers(): List<FormDelivery> {
    val result = responseData(request("$sheets?fields=spreadsheetId,developerMetadata(metadataKey,metadataValue)"))
    if (result.optString("spreadsheetId") != file) throw ApiError("wrong_file")
    val entries = result.optJSONArray("developerMetadata") ?: JSONArray()
    return (0 until entries.length()).mapNotNull { i ->
      val entry = entries.optJSONObject(i) ?: return@mapNotNull null
      if (entry.optString("metadataKey") != formKey) return@mapNotNull null
      val p = entry.optString("metadataValue").split(':')
      if (p.size != 5 || !validId.matches(p[0]) || !profileToken.matches(p[2]) ||
          p[3] !in setOf("field","paper") || p[4] !in setOf("complete","partial")) return@mapNotNull null
      FormDelivery(p[0],p[1].toIntOrNull() ?: return@mapNotNull null,p[2],p[3],p[4])
    }
  }
  private fun metadataWrite(key: String, seed: String, value: String): JSONObject =
    JSONObject().put("createDeveloperMetadata",JSONObject().put("developerMetadata",JSONObject()
      .put("metadataId",stableKey("$key:$seed")).put("metadataKey",key).put("metadataValue",value)
      .put("location",JSONObject().put("spreadsheet",true)).put("visibility","DOCUMENT")))

  private fun plain(v: Any?): JSONObject = JSONObject().apply {
    if (v is Number) put("userEnteredValue",JSONObject().put("numberValue",v))
    if (v is String && v.isNotEmpty()) put("userEnteredValue",JSONObject().put("stringValue",v))
  }
  private fun writeCells(tab: Int, row: Int, col: Int, values: List<List<Any?>>): JSONObject =
    JSONObject().put("updateCells",JSONObject()
      .put("start",JSONObject().put("sheetId",tab).put("rowIndex",row-1).put("columnIndex",col-1))
      .put("fields","userEnteredValue").put("rows",JSONArray().apply {
        values.forEach { cells -> put(JSONObject().put("values",JSONArray().apply { cells.forEach { put(plain(it)) } })) }
      }))
  private data class FormData(val heading: String, val fields: List<List<Any?>>, val comment: String, val profile: List<List<Any?>>)
  private fun formData(payload: String): FormData {
    val data = JSONObject(payload)
    val day = data.getString("date").split('-').map(String::toInt)
    val clock = data.getString("time").split(':').map(String::toInt)
    require(clock[0] in 0..23)
    val start = java.util.GregorianCalendar(java.util.TimeZone.getTimeZone("UTC")).apply {
      isLenient = false
      clear()
      set(day[0], day[1]-1,day[2])
    }
    val month = listOf("January","February","March","April","May","June","July","August","September","October","November","December")
    val serial = start.timeInMillis / 86400000L + 25569
    val fraction = (clock[0]*3600 + clock[1]*60 + (clock.getOrNull(2) ?: 0))/86400.0
    val pairs = data.getJSONArray("fields")
    val raw = (0 until pairs.length()).associate { i ->
      val pair = pairs.getJSONArray(i)
      pair.getString(0) to pair.getString(1).trim()
    }
    fun get(label: String) = raw[label].orEmpty()
    fun numeric(label: String): Any = get(label).let { if (number.matches(it)) it.replace(',','.').toDouble() else it }
    val observations = data.getJSONArray("observations")
    val rows = (0 until observations.length()).map { i ->
      val o = observations.getJSONArray(i)
      fun reading(j: Int) = o.getString(j).replace(',','.').toDoubleOrNull()
      listOf(reading(0),reading(1),reading(2))
    }
    // Use printed rows when the actual depths match. Fractional or repeat readings are
    // recorded as individual rows instead of rounded or silently collapsed.
    val byDepth = rows.associateBy { it[0] }
    val usePrinted = byDepth.size == rows.size && rows.all { row -> printedDepths.any { it.toDouble() == row[0] } }
    val profile = if (usePrinted) printedDepths.map { d -> byDepth[d.toDouble()] ?: listOf(d,null,null) }
      else rows + List((printedDepths.size-rows.size).coerceAtLeast(0)) { listOf(null,null,null) }
    val post = numeric("YSI post-calibration value (%)")
    val anchored = when (get("Anchored?").lowercase(java.util.Locale.ROOT)) {
      "yes" -> "Y"
      "no" -> "N"
      else -> get("Anchored?")
    }
    val cloud = get("Cloud cover (0–10 tenths)")
    val comments = listOf(
      get("Conditions notes"),
      data.getString("reason").takeIf { it.isNotBlank() }?.let { "Partial visit: $it" }.orEmpty(),
      get("Air temperature instrument").takeIf { it.isNotBlank() }?.let { "Air temperature instrument: $it" }.orEmpty(),
      get("Barometer unit").takeIf { it.isNotBlank() }?.let { "Barometer unit: $it" }.orEmpty(),
      get("Secchi disappearing depth (m)").takeIf { it.isNotBlank() }?.let { "Secchi disappearing: $it m" }.orEmpty(),
      get("Secchi reappearing depth (m)").takeIf { it.isNotBlank() }?.let { "Secchi reappearing: $it m" }.orEmpty(),
      data.getString("source").takeIf { it == "paper" }?.let { "Transcribed from paper." }.orEmpty(),
      (0 until observations.length()).mapNotNull { i ->
        val o = observations.getJSONArray(i)
        when (o.getString(3)) {
          "not-reached" -> "${o.getString(0)} m: not reached"
          "not-measured" -> "${o.getString(0)} m: not measured"
          else -> null
        }
      }.joinToString("; ")
    ).filter(String::isNotBlank)
    val station = data.getJSONArray("station")
    val values = listOf(get("Lake name").ifBlank { station.getString(1) },
      get("Sampling site description").ifBlank { station.getString(2) },serial,fraction,get("Volunteer initials"),
      numeric("Estimated total volunteer time (hours)"),null,
      if (number.matches(cloud)) "$cloud/10" else cloud,get("Wind direction"),
      get("Wind speed").let { if (it.equals("Medium",true)) "Med" else it },
      get("Surface water condition"),numeric("Air temperature (°C)"),anchored,numeric("Lake depth at site (m)"),
      numeric(if (get("Reported Secchi average (m)").isNotBlank()) "Reported Secchi average (m)" else "Calculated Secchi average (m)"),
      if (post is Number) post.toDouble()/100.0 else post,numeric("YSI barometer reading"))
    return FormData("${month[day[1]-1]} ${day[2]}",values.map(::listOf),
      (listOf("Observations/Comments:") + comments).joinToString("\n"),profile)
  }

  private fun layout(tab: Sheet): List<JSONArray> = values(listOf(tab.title to "B5:K25",tab.title to "B26:K52"), formulas = true)
  private fun cell(grid: JSONArray, r: Int, c: Int): Any? = grid.optJSONArray(r)?.opt(c)?.takeUnless { it == JSONObject.NULL || it == "" }
  private fun recognizedForm(grid: JSONArray): Boolean {
    val labels = mapOf(0 to "your data",1 to "lake name",2 to "sampling site location",3 to "date",4 to "time",
      5 to "volunteer initials",6 to "estimate total",7 to "current conditions",9 to "wind direction",
      10 to "wind speed",11 to "surface water condition",12 to "air temperature",13 to "anchored",
      14 to "lake depth",15 to "secchi depth",16 to "ysi calibration",17 to "ysi calibration",
      18 to "observations/comments",19 to "lake profile data",20 to "depth")
    return labels.all { (r,label) ->
      (cell(grid,r,if(r==0) 8 else 0) as? String)?.trim()?.startsWith(label,true)==true
    } && cell(grid,8,0)?.toString()?.contains("cloud cover",true)==true && cell(grid,20,1)?.toString()?.contains("temp",true)==true &&
      cell(grid,20,2)?.toString()?.let { it.contains("d.o",true) || it.contains("oxygen",true) }==true
  }
  private fun footerAtExpectedRow(tab: Sheet): Boolean =
    cell(values(listOf(tab.title to "B53"),formulas=true).first(),0,0)?.toString()?.contains("Thank",true)==true
  private fun blankForm(grids: List<JSONArray>): Boolean {
    val (meta,profile) = grids
    return (1..17).filter { it!=7 }.all { cell(meta,it,8)==null && cell(meta,it,9)==null } &&
      (cell(meta,18,0) as? String)?.trim()=="Observations/Comments:" &&
      (1..9).all { cell(meta,18,it)==null } &&
      printedDepths.indices.all { i ->
        val depth = cell(profile,i,0)
        (depth==null || depth is Number && depth.toDouble()==printedDepths[i].toDouble()) &&
          (1..9).all { cell(profile,i,it)==null }
      }
  }
  private fun verifyForm(tab: Sheet, form: FormData): String {
    val actual = values(listOf(tab.title to "J6:J22",tab.title to "B23",tab.title to "B26:D${25+form.profile.size}"),
      formulas = true)
    fun equal(found: Any?, expected: Any?): Boolean = when {
      expected is Number -> found is Number && kotlin.math.abs(found.toDouble()-expected.toDouble()) < 1e-8
      expected==null || expected=="" -> found==null
      else -> found==expected
    }
    return if (form.fields.indices.filter { it!=6 }.all { equal(cell(actual[0],it,0),form.fields[it][0]) } &&
      equal(cell(actual[1],0,0),form.comment) && form.profile.indices.all { i ->
        (0..2).all { j -> equal(cell(actual[2],i,j),form.profile[i][j]) }
      }) "delivered" else "sheet_conflict"
  }

  /**
   * Claim a blank BCLSS VISIT slot and write only its form cells. Explicit metadata IDs lock
   * the slot and visit in the same batch, so competing app clients cannot overwrite it.
   */
  fun submitFieldForm(expectedActor: String, id: String, payload: String): String = protect {
    if (!validActor(expectedActor) || !validId.matches(id)) return@protect "invalid"
    val old = runCatching { fieldRows(payload,id) }.getOrNull() ?: return@protect "invalid"
    val form = runCatching { formData(payload) }.getOrNull() ?: return@protect "invalid"
    verifyFile(true)
    if (actor()!=expectedActor) return@protect "account_changed"
    val all = metadata()
    val oldTitle = INTAKE+id
    all.find { it.title==oldTitle }?.let {
      return@protect verifyExisting(it,old,4,old.indexOfFirst { row -> row.size==4 && row[0]=="Depth (m)" }+1)
    }
    val checksum = hash(payload)
    val markers = visitMarkers()
    fun confirm(matches: List<FormDelivery>, tabs: List<Sheet>): String? {
      val m = matches.filter { it.visit==id }
      if (m.isEmpty()) return null
      val known = m.singleOrNull() ?: return "sheet_conflict"
      val tab = tabs.find { it.id==known.sheet } ?: return "sheet_conflict"
      return if (known.checksum==checksum) verifyForm(tab,form) else "sheet_conflict"
    }
    confirm(markers,all)?.let { return@protect it }
    val visible = all.filter { !it.hidden && it.rows>=54 && it.columns>=11 }
    val excluded = markers.map { it.sheet }.toSet()
    val slots = visible.filter { formTitle.matches(it.title.trim()) && it.id !in excluded }
      .sortedBy { it.title.trim().substringAfterLast(' ').toIntOrNull() ?: Int.MAX_VALUE }
    var source: Sheet? = null
    var slot: Sheet? = null
    for (candidate in slots) {
      val cells = layout(candidate)
      if (!recognizedForm(cells[0])) continue
      if (!footerAtExpectedRow(candidate)) continue
      if (source==null) source=candidate
      if (blankForm(cells)) { slot=candidate; break }
    }
    // If the template slots are consumed, copy one recognized form and replace its user-data
    // areas in the same batch. Never alter the source. Avoid copying a profile extended by us.
    if (slot==null && source==null) {
      source = visible.asReversed().filterNot { it.title.startsWith(PREFIX) || it.title.startsWith(INTAKE) }
        .firstOrNull { it.id !in excluded && recognizedForm(layout(it)[0]) && footerAtExpectedRow(it) }
      if (source==null) source = visible.firstOrNull {
        it.id in excluded && recognizedForm(layout(it)[0]) && footerAtExpectedRow(it)
      }
    }
    source ?: return@protect "sheet_conflict"
    val titles = all.map { it.title.lowercase(java.util.Locale.ROOT) }.toSet()
    var title = form.heading
    var n = 2
    while (title.lowercase(java.util.Locale.ROOT) in titles) title = "${form.heading} (${n++})"
    val tabId = slot?.id ?: stableKey("wlcf.form.tab:$id")
    val batch = JSONArray()
    if (slot==null) {
      if (all.any { it.id==tabId }) return@protect "sheet_conflict"
      batch.put(JSONObject().put("duplicateSheet",JSONObject().put("sourceSheetId",source.id)
        .put("insertSheetIndex",all.size).put("newSheetId",tabId).put("newSheetName",title)))
      // Clear copied optional measurements in C:K (not the instructions, examples or formatting).
      batch.put(writeCells(tabId,26,3,List(printedDepths.size) { List(9) { null } }))
      batch.put(JSONObject().put("repeatCell",JSONObject().put("range",JSONObject().put("sheetId",tabId))
        .put("cell",JSONObject()).put("fields","note")))
    } else {
      batch.put(JSONObject().put("updateSheetProperties",JSONObject()
        .put("properties",JSONObject().put("sheetId",tabId).put("title",title)).put("fields","title")))
    }
    val extra = form.profile.size-printedDepths.size
    if (extra>0) batch.put(JSONObject().put("insertDimension",JSONObject()
      .put("range",JSONObject().put("sheetId",tabId).put("dimension","ROWS").put("startIndex",52).put("endIndex",52+extra))
      .put("inheritFromBefore",true)))
    batch.put(writeCells(tabId,6,10,form.fields.take(6)))
    batch.put(writeCells(tabId,13,10,form.fields.drop(7)))
    batch.put(writeCells(tabId,23,2,listOf(listOf(form.comment))))
    batch.put(writeCells(tabId,26,2,form.profile))
    val data = JSONObject(payload)
    batch.put(metadataWrite(formLock,tabId.toString(),tabId.toString()))
    batch.put(metadataWrite(formKey,id,listOf(id,tabId,checksum,data.getString("source"),data.getString("status")).joinToString(":")))
    val response = request("$sheets:batchUpdate",JSONObject().put("requests",batch))
    if (response.code in setOf(200,400,409)) {
      val current = metadata()
      val delivered = confirm(visitMarkers(),current)
      // A conflicting slot/title from another app can be retried against fresh metadata.
      return@protect delivered ?: if (response.code != 200 && current.map { it.id to it.title } != all.map { it.id to it.title })
        "sheet_unavailable" else "sheet_conflict"
    }
    responseData(response)
    "sheet_unavailable"
  }

  fun history(includeIntake: Boolean = false): String = protect {
    verifyFile(false)
    val tabs = metadata().filter { !it.hidden }
    val intakeTabs = if (includeIntake) tabs.filter { it.title.startsWith(INTAKE) && it.rows >= 2 && it.columns >= 4 }.takeLast(12).reversed() else emptyList()
    val appTabs = if (includeIntake) emptyList() else tabs.filter { it.title.startsWith(PREFIX) && it.rows >= 1 && it.columns >= 1 }.takeLast(20).reversed()
    val formTabs = if (includeIntake) visitMarkers().associateBy { it.sheet } else emptyMap()
    val legacyTabs = tabs.filter { !formTitle.matches(it.title.trim()) && !it.title.startsWith(PREFIX) && !it.title.startsWith(INTAKE) && it.rows >= 26 && it.columns >= 10 }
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
      val cells = values(batch.flatMap { listOf(it.title to "J5:J9", it.title to "B25:D${minOf(it.rows,if (it.id in formTabs) 325 else 100)}") })
      for ((i, tab) in batch.withIndex()) {
        val identity = cells[i*2]
        val profile = cells[i*2+1]
        if (identity.optJSONArray(0)?.optString(0)?.trim()?.uppercase() != "YOUR DATA") continue
        val header = profile.optJSONArray(0) ?: continue
        if (!header.optString(0).contains("depth", true) || !header.optString(1).contains("temp", true)
          || !(header.optString(2).contains("d.o", true) || header.optString(2).contains("oxygen", true))) continue
        val sample = JSONObject().put("kind", "legacy").put("sampleId", tab.id).put("identity", identity).put("profile", profile)
        formTabs[tab.id]?.let { sample.put("visitId",it.visit).put("source",it.source).put("status",it.status) }
        if (sample.toString().length <= 18000 && samples.length() < 32) samples.put(sample)
      }
    }
    JSONObject().put("status", "loaded").put("samples", samples)
      .put("limited", appTabs.size + intakeTabs.size + legacyTabs.size < tabs.size).toString()
  }

  private inline fun protect(f: () -> String): String = try { f() }
    catch (e: ApiError) { e.status }
    catch (_: Exception) { "sheet_unavailable" }
}
