package ca.whistlerlakes.wlcf.sandbox

import org.json.JSONArray
import org.json.JSONObject

/** Host Kotlin smoke test for the same narrow transport that Android uses. No external request. */
fun main() {
  val file = "fake_demo_file"
  val visit = "synthetic-1234"
  var actor = "test-mock-permission-id"
  val payload = """{"schema":1,"id":"$visit","date":"2026-11-20","time":"11:00","source":"field","status":"complete","readings":[["1","8.4",""]]}"""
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
            val cell=row.getJSONObject(j).optJSONObject("userEnteredValue")?.optString("stringValue") ?: ""
            values.put(cell)
          }
          converted.put(values)
        }
        check(converted.getJSONArray(4).getString(0)=="Depth (m)")
        check(converted.getJSONArray(5).getString(2)=="")
        cells=converted
        if(loseAcknowledgement){loseAcknowledgement=false;throw java.io.IOException("synthetic interrupted response")}
        ok(JSONObject())
      }
      url.contains("values:batchGet") -> {
        val rows=checkNotNull(cells)
        if(forceConflict) rows.getJSONArray(5).put(1,"99")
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
  val pin=JSONObject(api.connect()).getString("actor")
  check(pin.matches(Regex("[a-f0-9]{64}")) && pin != actor)
  actor="second-editor"
  check(api.submit(pin,visit,payload)=="account_changed")
  check(posts==0)
  actor="test-mock-permission-id"
  check(api.submit(pin,visit,payload)=="sheet_unavailable")
  check(posts==1)
  check(api.submit(pin,visit,payload)=="delivered")
  check(api.submit(pin,visit,payload)=="delivered")
  check(posts==1)
  forceConflict=true
  check(api.submit(pin,visit,payload)=="sheet_conflict")
  check(posts==1)
  println("Native mock transport: exact actor, one batch after lost response, repeat acknowledgement, conflict protection.")
}
