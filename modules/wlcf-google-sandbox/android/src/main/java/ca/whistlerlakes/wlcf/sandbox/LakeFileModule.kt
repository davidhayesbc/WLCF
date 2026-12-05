package ca.whistlerlakes.wlcf.sandbox

import android.content.ContentResolver
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicReference

/** In-memory handoff from MainActivity, including before the React bridge exists. */
object LakeFileInbox {
    internal data class Incoming(val uri: Uri, val hasReadGrant: Boolean)
    private val pending = AtomicReference<Incoming?>()

    fun offer(intent: Intent?) {
        if (intent?.action != Intent.ACTION_VIEW ||
            (intent.type != "application/json" && intent.type != "text/json")) return
        val uri = intent.data ?: return
        if (uri.scheme != ContentResolver.SCHEME_CONTENT || uri.authority.isNullOrEmpty()) return
        pending.set(Incoming(uri, intent.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0))
    }

    // Only one pending file is retained if Android opens several during startup.
    internal fun take(): Incoming? = pending.getAndSet(null)
}

class LakeFileModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("WLCFLakeFile")
        Events("lakeFileAvailable")

        OnNewIntent { sendEvent("lakeFileAvailable") }

        AsyncFunction("takeOpenedFile") Coroutine { byteLimit: Int ->
            val incoming = LakeFileInbox.take() ?: return@Coroutine null
            withContext(Dispatchers.IO) {
                val context = appContext.reactContext ?: return@withContext unreadable()
                try {
                    val grant = Intent.FLAG_GRANT_READ_URI_PERMISSION
                    if (byteLimit !in 1..MAX_BYTES || !incoming.hasReadGrant ||
                        context.checkUriPermission(incoming.uri, Process.myPid(), Process.myUid(),
                            grant) != PackageManager.PERMISSION_GRANTED) {
                        return@withContext unreadable()
                    }
                    context.contentResolver.openInputStream(incoming.uri)?.use { stream ->
                        val output = ByteArrayOutputStream()
                        val buffer = ByteArray(8192)
                        while (true) {
                            // Read at most one byte past the cap, even if the provider doesn't report size.
                            val count = stream.read(buffer, 0, minOf(buffer.size, byteLimit + 1 - output.size()))
                            if (count < 0) break
                            if (count == 0) return@withContext unreadable()
                            if (output.size() + count > byteLimit) return@withContext mapOf("status" to "too-large")
                            output.write(buffer, 0, count)
                        }
                        if (output.size() == 0) return@withContext unreadable()
                        val text = Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(output.toByteArray()))
                            .toString().removePrefix("\uFEFF")
                        mapOf("status" to "ready", "text" to text)
                    } ?: unreadable()
                } catch (_: Exception) {
                    // No provider identifiers, paths or file contents in diagnostics.
                    unreadable()
                }
            }
        }
    }

    private fun unreadable() = mapOf("status" to "unreadable")

    private companion object {
        const val MAX_BYTES = 192 * 1024
    }
}
