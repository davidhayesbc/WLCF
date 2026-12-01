package ca.whistlerlakes.wlcf.sandbox

import android.app.Activity
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.SystemClock
import com.google.android.gms.common.api.CommonStatusCodes
import android.os.Handler
import android.os.Looper
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationRequest.ResourceParameter
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

private const val REQUEST = 17404
private const val SHEET = "application/vnd.google-apps.spreadsheet"
private const val FILE_SCOPE = "https://www.googleapis.com/auth/drive.file"

class GoogleSandboxModule : Module() {
  private data class Check(val id: String?, val promise: Promise, val mode: String = "check",
    val actor: String = "", val visit: String = "", val payload: String = "")
  private val main = Handler(Looper.getMainLooper())
  private var pending: Check? = null
  private data class MemoryGrant(val token: String, val expires: Long)
  private val grants = mutableMapOf<String, MemoryGrant>()
  private fun silent(check: Check) = check.mode == "sync"


  override fun definition() = ModuleDefinition {
    Name("WlcfGoogleSandbox")

    AsyncFunction("checkAuthorization") { promise: Promise ->
      requestCheck(null, promise)
    }

    AsyncFunction("check") { id: String, promise: Promise ->
      requestCheck(id, promise)
    }

    AsyncFunction("connectDemo") { id: String, promise: Promise ->
      requestCheck(id, promise, "connect")
    }
    AsyncFunction("writeDemo") { id: String, actor: String, visit: String, payload: String, promise: Promise ->
      requestCheck(id, promise, "write", actor, visit, payload)
    }
    AsyncFunction("connectSync") { id: String, promise: Promise ->
      requestCheck(id, promise, "sync-connect")
    }
    AsyncFunction("writeSync") { id: String, actor: String, visit: String, payload: String, promise: Promise ->
      requestCheck(id, promise, "sync", actor, visit, payload)
    }
    AsyncFunction("isSyncOnline") {
      val manager = appContext.reactContext?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      val caps = manager?.getNetworkCapabilities(manager.activeNetwork)
      caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
    }
    AsyncFunction("readDemo") { id: String, promise: Promise ->
      requestCheck(id, promise, "history")
    }

    OnActivityResult { activity, result ->
      if (result.requestCode == REQUEST) {
        val check = pending
        if (check != null) {
          val data = result.data
          if (data == null) {
            finish(check, if (result.resultCode == Activity.RESULT_OK) "prompt_missing" else "prompt_closed")
          } else {
            try {
              val grant = Identity.getAuthorizationClient(activity)
                .getAuthorizationResultFromIntent(data)
              if (result.resultCode == Activity.RESULT_OK) checkGrant(check, grant)
              else finish(check, "prompt_closed")
            } catch (e: Exception) {
              finish(check, authFailure("prompt", e))
            }
          }
        }
      }
    }

    OnDestroy { main.post { pending = null; grants.clear() } }
  }

  private fun requestCheck(id: String?, promise: Promise, mode: String = "check",
    actor: String = "", visit: String = "", payload: String = "") {
    main.post {
      val activity = appContext.currentActivity
      when {
        pending != null -> promise.resolve("busy")
        id != null && !id.matches(Regex("[A-Za-z0-9_-]{10,150}")) -> promise.resolve("invalid")
        activity == null || activity.isFinishing -> promise.resolve("unavailable")
        else -> begin(activity, Check(id, promise, mode, actor, visit, payload))
      }
    }
  }

  private fun begin(activity: Activity, check: Check) {
    pending = check
    try {
      if (silent(check)) {
        val prior = grants[check.id]
        if (prior != null && SystemClock.elapsedRealtime() < prior.expires) {
          runSheet(check, prior.token)
          return
        }
      }
      val builder = AuthorizationRequest.builder()
        .setRequestedScopes(listOf(Scope(FILE_SCOPE)))
        .setOptOutIncludingGrantedScopes(true)
      if (check.id == null) {
        // Control: keep account choice, but don't force consent on a bare token request.
        builder.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT)
      } else if (!silent(check)) {
        builder.setPrompt(AuthorizationRequest.Prompt.CONSENT or AuthorizationRequest.Prompt.SELECT_ACCOUNT)
          .addResourceParameter(ResourceParameter.PICKER_OAUTH_TRIGGER, "true")
          .addResourceParameter(ResourceParameter.PICKER_MIMETYPES, SHEET)
          .addResourceParameter(ResourceParameter.PICKER_FILE_IDS, check.id)
      }
      val request = builder.build()
      // Use listeners independent of the Activity lifecycle; the picker pauses it.
      Identity.getAuthorizationClient(activity).authorize(request)
        .addOnSuccessListener { result ->
          if (pending === check) {
            val intent = result.pendingIntent
            if (silent(check) && result.hasResolution()) {
              finish(check, "reconnect")
            } else if (intent != null && result.hasResolution()) {
              try {
                activity.startIntentSenderForResult(intent.intentSender, REQUEST, null, 0, 0, 0)
              } catch (_: Exception) {
                finish(check, "unavailable")
              }
            } else {
              checkGrant(check, result)
            }
          }
        }
         .addOnFailureListener {
          val code = (it as? ApiException)?.statusCode
          finish(check, if (!silent(check)) authFailure("request", it)
            else if (code in setOf(CommonStatusCodes.SIGN_IN_REQUIRED, CommonStatusCodes.RESOLUTION_REQUIRED)) "reconnect"
            else "sheet_unavailable")
        }
    } catch (e: Exception) {
      finish(check, authFailure("request", e))
    }
  }

  private fun authFailure(stage: String, error: Exception): String {
    // Return only a stage and integer. Never expose Google messages or Intent contents.
    return (error as? ApiException)?.statusCode?.let { "auth_status:$stage:$it" } ?: "auth_error:$stage"
  }

  private fun checkGrant(check: Check, grant: AuthorizationResult) {
    val token = grant.accessToken
    val id = check.id
    val hasExactGrant = !token.isNullOrBlank() && grant.grantedScopes.toSet() == setOf(FILE_SCOPE)
    if (id == null) {
      // This verifies the OAuth grant only. Do not make a request or expose the token.
      finish(check, if (hasExactGrant) "authorized" else "authorization")
      return
    }
    val picked = grant.tokenResponseParams?.getString("picked_file_ids")
    when {
      !silent(check) && picked.isNullOrEmpty() -> finish(check, "no_selection")
      !silent(check) && picked != id -> finish(check, "wrong_file")
      !hasExactGrant || token == null -> finish(check, "authorization")
      else -> runSheet(check, token)
    }
  }

  private fun runSheet(check: Check, token: String) {
    val id = check.id ?: return finish(check, "invalid")
    // An access token stays native, in process memory only. Every send rechecks workbook and actor.
    Thread {
      val api = DemoSheetApi(id, token)
      val result = when (check.mode) {
        "connect", "sync-connect" -> api.connect()
        "write" -> api.submit(check.actor, check.visit, check.payload)
        "sync" -> api.submitVisit(check.actor, check.visit, check.payload)
        "history" -> api.history()
        else -> readMetadata(id, token)
      }
      main.post {
        if (pending === check) {
          if (check.mode == "sync-connect" && result.startsWith("{") || silent(check) && result == "delivered") {
            if (grants[id]?.token != token) grants[id] = MemoryGrant(token, SystemClock.elapsedRealtime() + 2700000L)
          } else if (silent(check) && result in setOf("authorization", "account_changed", "sheet_access", "not_editor")) {
            grants.remove(id)
          }
          finish(check, result)
        }
      }
    }.start()
  }

  private fun finish(check: Check, result: String) {
    if (pending !== check) return
    pending = null
    check.promise.resolve(result)
  }

  private fun readMetadata(id: String, token: String): String {
    val url = "https://www.googleapis.com/drive/v3/files/$id" +
      "?fields=id,mimeType,capabilities(canModifyContent)&supportsAllDrives=true"
    var connection: HttpURLConnection? = null
    try {
      val request = URL(url).openConnection() as HttpURLConnection
      connection = request
      request.connectTimeout = 10000
      request.readTimeout = 10000
      request.instanceFollowRedirects = false
      request.setRequestProperty("Authorization", "Bearer $token")
      return when (request.responseCode) {
        200 -> {
          val bytes = ByteArrayOutputStream()
          request.inputStream.use { input ->
            val chunk = ByteArray(1024)
            var count = input.read(chunk)
            while (count >= 0) {
              if (bytes.size() + count > 8192) return "metadata"
              bytes.write(chunk, 0, count)
              count = input.read(chunk)
            }
          }
          val file = JSONObject(bytes.toString("UTF-8"))
          when {
            file.optString("id") != id -> "wrong_file"
            file.optString("mimeType") != SHEET -> "not_native"
            file.optJSONObject("capabilities")?.optBoolean("canModifyContent") != true -> "not_editor"
            else -> "confirmed"
          }
        }
        401 -> "authorization"
        403 -> "access"
        404 -> "not_found"
        else -> "metadata"
      }
    } catch (_: Exception) {
      return "metadata"
    } finally {
      connection?.disconnect()
    }
  }
}
