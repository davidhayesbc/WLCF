package ca.whistlerlakes.wlcf.sandbox

import org.json.JSONArray
import org.json.JSONObject

/** Host Kotlin smoke test for the same narrow transport that Android uses. No external request. */
fun main() {
  checkTransport(false)
  checkTransport(true)
  checkFieldForms()
}

private fun checkTransport(intake: Boolean) {
  val file = "fake_demo_file"
  val visit = "synthetic-1234"
  var actor = "test-mock-permission-id"
  val demo = """{"schema":1,"id":"$visit","date":"2026-11-20","time":"11:00","source":"field","status":"complete","readings":[["1","8.4",""]]}"""
  val field = """{"schema":1,"id":"$visit","submissionRevision":1,"station":["Fictional","Test","Dock","dock"],"protocol":["pack","1","2","depth","1","America/Vancouver"],"date":"2026-11-20","time":"11:00","source":"paper","status":"partial","reason":"Weather","fields":[["Note","=1+1"]],"observations":[["0.5","8,4","0",""],["1","","","not-reached"]]}"""
  val payload = if (intake) field else demo
  var tab: JSONObject? = null
  var cells: JSONArray? = null
  var loseAcknowledgement = true
  var posts = 0
  var forceConflict = false

  val api = DemoSheetApi(file,"fake-token") { url, body ->
    fun ok(result: JSONObject) = DemoSheetApi.Response(200,result)
    when {
      url.contains("/drive/v3/files/") -> ok(JSONObject().put("id",file)
        .put("mimeType","application/vnd.google-apps.spreadsheet").put("capabilities",JSONObject().put("canModifyContent",true)))
      url.contains("/drive/v3/about") -> ok(JSONObject().put("user",JSONObject().put("permissionId",actor)))
      url.contains(":batchUpdate") -> {
        posts++
        val operations=checkNotNull(body).getJSONArray("requests")
        check(operations.length()==2)
        tab=operations.getJSONObject(0).getJSONObject("addSheet").getJSONObject("properties")
        val rows=operations.getJSONObject(1).getJSONObject("updateCells").getJSONArray("rows")
        val converted=JSONArray()
        for(i in 0 until rows.length()){
          val row=rows.getJSONObject(i).getJSONArray("values")
          val values=JSONArray()
          for(j in 0 until row.length()){
            val entered = row.getJSONObject(j).optJSONObject("userEnteredValue")
            val cell = entered?.opt("numberValue") ?: entered?.optString("stringValue") ?: ""
            values.put(cell)
          }
          converted.put(values)
        }
        if (intake) {
          check(tab!!.getString("title").startsWith("WLCF Intake v1 "))
          check(converted.getJSONArray(9).getString(1)=="=1+1")
          check(converted.getJSONArray(10).getString(0)=="Depth (m)")
          check((converted.getJSONArray(11).get(0) as Number).toDouble()==0.5)
          check((converted.getJSONArray(11).get(2) as Number).toDouble()==0.0)
          check(converted.getJSONArray(12).getString(2)=="")
          check(converted.getJSONArray(12).getString(3)=="not-reached")
        } else {
          check(converted.getJSONArray(4).getString(0)=="Depth (m)")
          check(converted.getJSONArray(5).getString(2)=="")
        }
        cells=converted
        if(loseAcknowledgement){loseAcknowledgement=false;throw java.io.IOException("synthetic interrupted response")}
        ok(JSONObject())
      }
      url.contains("values:batchGet") -> {
        val rows=checkNotNull(cells)
        if(forceConflict) rows.getJSONArray(if (intake) 11 else 5).put(1,"99")
        ok(JSONObject().put("spreadsheetId",file).put("valueRanges",JSONArray().put(JSONObject().put("values",rows))))
      }
      url.contains("?fields=spreadsheetId") -> {
        val sheets=JSONArray()
        tab?.let { sheets.put(JSONObject().put("properties",it)) }
        ok(JSONObject().put("spreadsheetId",file).put("sheets",sheets))
      }
      else -> error("unexpected fake request")
    }
  }
  fun submit(pin: String) = if (intake) api.submitVisit(pin,visit,payload) else api.submit(pin,visit,payload)
  val pin=JSONObject(api.connect()).getString("actor")
  check(pin.matches(Regex("[a-f0-9]{64}")) && pin != actor)
  actor="second-editor"
  check(api.connect(pin)=="account_changed")
  check(submit(pin)=="account_changed")
  check(posts==0)
  actor="test-mock-permission-id"
  check(submit(pin)=="sheet_unavailable")
  check(posts==1)
  check(submit(pin)=="delivered")
  check(submit(pin)=="delivered")
  check(posts==1)
  val history = JSONObject(api.history(includeIntake = intake)).getJSONArray("samples")
  check(history.length() == 1)
  if (intake) {
    val profile=JSONObject(history.getJSONObject(0).getString("payload"))
    check(history.getJSONObject(0).getString("kind")=="intake")
    check(!profile.has("fields") && !profile.has("reason"))
    check(profile.getJSONArray("observations").getJSONArray(0).getString(2)=="0")
    check(profile.getJSONArray("observations").getJSONArray(1).getString(3)=="not-reached")
    check(JSONObject(api.history()).getJSONArray("samples").length()==0)
    cells!!.getJSONArray(1).put(3,"bad-digest")
    check(JSONObject(api.history(includeIntake = true)).getJSONArray("samples").length()==0)
    cells!!.getJSONArray(1).put(3,java.security.MessageDigest.getInstance("SHA-256")
      .digest(payload.toByteArray()).joinToString("") { "%02x".format(it.toInt() and 255) })
  }
  forceConflict=true
  check(submit(pin)=="sheet_conflict")
  check(posts==1)
  println("Native mock transport (intake=$intake): exact actor, one batch after lost response, repeat acknowledgement, conflict protection.")
}

private fun checkFieldForms() {
  val file = "fake_forms"
  data class Tab(val id: Int, var title: String, val grid: MutableMap<Pair<Int,Int>,Any>)
  fun template(id: Int, title: String) = Tab(id,title,mutableMapOf()).apply {
    fun b(row: Int, value: Any) { grid[row to 2]=value }
    listOf("Lake Name","Sampling Site Location Description","Date (YYYY-MM-DD)","Time (24 hr)",
      "Volunteer Initials","Estimate total number of hours","CURRENT CONDITIONS","Cloud Cover","Wind Direction",
      "Wind Speed","Surface Water Condition","Air Temperature","Anchored?","Lake Depth","Secchi Depth",
      "YSI Calibration Post Cal","YSI Calibration Barometer","Observations/Comments:","LAKE PROFILE DATA","Depth (m)")
      .forEachIndexed { i, x -> b(i+6,x) }
    grid[5 to 10]="YOUR DATA"
    grid[25 to 3]="Temp. (°C)"
    grid[25 to 4]="D.O. (mg/L)"
    (0..20).plus(listOf(25,30,35,40,45,50)).forEachIndexed { i, v -> b(26+i,v) }
    b(53,"Thank you")
    grid[6 to 7]="Tabor Lake"
  }
  val busy=template(12,"VISIT 12").apply { grid[17 to 10]="=IF(TRUE,\"\",0)" }
  val empty=template(13,"VISIT 13")
  val tabs=mutableListOf(busy,empty,template(14,"VIST 14"))
  val markers=mutableMapOf<Int,JSONObject>()
  var posts=0
  var lose=true
  val api=DemoSheetApi(file,"fake-token") { url, body ->
    fun ok(o: JSONObject)=DemoSheetApi.Response(200,o)
    fun envelope()=JSONObject().put("spreadsheetId",file)
    when {
      url.contains("/drive/v3/files/") -> ok(JSONObject().put("id",file)
        .put("mimeType","application/vnd.google-apps.spreadsheet").put("capabilities",JSONObject().put("canModifyContent",true)))
      url.contains("/drive/v3/about") -> ok(JSONObject().put("user",JSONObject().put("permissionId","field-test-editor")))
      url.contains("fields=spreadsheetId,developerMetadata") -> ok(envelope().put("developerMetadata",JSONArray(markers.values)))
      url.contains("fields=spreadsheetId,sheets") -> ok(envelope().put("sheets",JSONArray(tabs.map {
        JSONObject().put("properties",JSONObject().put("sheetId",it.id).put("title",it.title)
          .put("gridProperties",JSONObject().put("rowCount",1000).put("columnCount",26)))
      })))
      url.contains("values:batchGet") -> {
        val result=JSONArray()
        Regex("(?:[?&])ranges=([^&]+)").findAll(url).forEach { match ->
          val query=java.net.URLDecoder.decode(match.groupValues[1],"UTF-8")
          val m=checkNotNull(Regex("'([^']+)'!([A-Z])(\\d+)(?::([A-Z])(\\d+))?").matchEntire(query))
          val (name,col,row,endCol,endRow)=m.groupValues.drop(1)
          val t=tabs.single { it.title==name }
          val output=(row.toInt()..(endRow.toIntOrNull() ?: row.toInt())).map { r ->
            (col[0]..(endCol.firstOrNull() ?: col[0])).map { c -> t.grid[r to (c-'A'+1)] ?: "" }.dropLastWhile { it=="" }
          }.dropLastWhile { it.isEmpty() }
          result.put(JSONObject().put("values",JSONArray(output.map { JSONArray(it) })))
        }
        ok(envelope().put("valueRanges",result))
      }
      url.contains(":batchUpdate") -> {
        posts++
        val operations=checkNotNull(body).getJSONArray("requests")
        val metadata=(0 until operations.length()).mapNotNull { i -> operations.getJSONObject(i)
          .optJSONObject("createDeveloperMetadata")?.getJSONObject("developerMetadata") }
        check(metadata.size==2)
        if (metadata.any { markers.containsKey(it.getInt("metadataId")) }) DemoSheetApi.Response(400,null)
        else {
          (0 until operations.length()).forEach { i ->
            val op=operations.getJSONObject(i)
            when {
              op.has("updateSheetProperties") -> {
                val p=op.getJSONObject("updateSheetProperties").getJSONObject("properties")
                tabs.single { it.id==p.getInt("sheetId") }.title=p.getString("title")
              }
              op.has("duplicateSheet") -> {
                val p=op.getJSONObject("duplicateSheet")
                val source=tabs.single { it.id==p.getInt("sourceSheetId") }
                tabs += Tab(p.getInt("newSheetId"),p.getString("newSheetName"),source.grid.toMutableMap())
              }
              op.has("updateCells") -> {
                val p=op.getJSONObject("updateCells")
                val start=p.getJSONObject("start")
                val tab=tabs.single { it.id==start.getInt("sheetId") }
                val rows=p.getJSONArray("rows")
                for (r in 0 until rows.length()) {
                  val cs=rows.getJSONObject(r).getJSONArray("values")
                  for (c in 0 until cs.length()) {
                    val key=(start.getInt("rowIndex")+r+1) to (start.getInt("columnIndex")+c+1)
                    val cell=cs.getJSONObject(c).optJSONObject("userEnteredValue")
                    val value=cell?.opt("numberValue") ?: cell?.opt("stringValue")
                    if (value==null) tab.grid.remove(key) else tab.grid[key]=value
                  }
                }
              }
              op.has("repeatCell") -> check(op.getJSONObject("repeatCell").getString("fields")=="note")
              op.has("createDeveloperMetadata") -> Unit
              else -> error("unexpected form operation: $op")
            }
          }
          metadata.forEach { markers[it.getInt("metadataId")]=it }
          if (lose) { lose=false; throw java.io.IOException("Synthetic lost acknowledgement") }
          ok(JSONObject())
        }
      }
      else -> error("unexpected URL $url")
    }
  }
  fun payload(id: String, date: String, depth: String = "1") = """{"schema":1,"id":"$id","submissionRevision":1,"station":["Fictional","Test","Dock","dock"],"protocol":["pack","1","2","depth","1","America/Vancouver"],"date":"$date","time":"11:00","source":"paper","status":"partial","reason":"Weather","fields":[["Conditions notes","=1+1"],["YSI post-calibration value (%)","93"],["Anchored?","Yes"],["Reported Secchi average (m)","5.42"]],"observations":[["$depth","8,4","0",""],["2","","","not-reached"]]}"""
  val actor=JSONObject(api.connect()).getString("actor")
  val first=payload("synthetic-form-1","2026-11-20")
  check(api.submitFieldForm(actor,"synthetic-form-1",first)=="sheet_unavailable")
  check(api.submitFieldForm(actor,"synthetic-form-1",first)=="delivered" && posts==1)
  check(empty.title=="November 20" && tabs.size==3 && busy.title=="VISIT 12")
  check(empty.grid[6 to 7]=="Tabor Lake")
  check(empty.grid[18 to 10]=="Y")
  check(empty.grid[20 to 10]==5.42)
  check(empty.grid[21 to 10]==0.93)
  check(empty.grid[23 to 2].toString().contains("=1+1"))
  check(empty.grid[27 to 3]==8.4 && empty.grid[27 to 4]==0.0 && empty.grid[28 to 4]==null)
  val history=JSONObject(api.history(includeIntake=true)).getJSONArray("samples")
  check((0 until history.length()).any { history.getJSONObject(it).optString("visitId")=="synthetic-form-1" })
  check(api.submitFieldForm(actor,"synthetic-form-2",payload("synthetic-form-2","2026-11-20","0.5"))=="delivered")
  check(tabs[2].title=="November 20 (2)" && tabs[2].grid[26 to 2]==0.5 && tabs.size==3)
  check(api.submitFieldForm(actor,"synthetic-form-3",payload("synthetic-form-3","2026-11-21"))=="delivered")
  check(tabs.size==4 && tabs.last().title=="November 21" && tabs.last().grid[6 to 7]=="Tabor Lake")
  empty.grid[27 to 3]=12.0
  check(api.submitFieldForm(actor,"synthetic-form-1",first)=="sheet_conflict" && posts==3)
  println("Native BCLSS mock: skips occupied/blank-returning formula, consumes slots, preserves template, lost-ack retry, same-day suffix and append.")
}
