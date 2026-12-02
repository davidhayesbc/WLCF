package ca.whistlerlakes.wlcf.sandbox

import org.json.JSONArray
import org.json.JSONObject

/** Host Kotlin smoke test for the same narrow transport that Android uses. No external request. */
fun main() {
  checkTransport(false)
  checkTransport(true)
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
