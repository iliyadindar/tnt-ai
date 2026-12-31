package ai.tnt.engine

import android.Manifest
import android.content.pm.PackageManager
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asCoroutineDispatcher
import org.json.JSONObject

class TntEngineModule : Module() {
  private val context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val engine by lazy { Engine.get(context.applicationContext.assets) }

  // `prepare`, `listen` and `stop` run one at a time and in order, so a `stop` right after `listen` finds it running.
  private val control = Executors.newSingleThreadExecutor().asCoroutineDispatcher()

  @Volatile
  private var listening: Listening? = null

  override fun definition() = ModuleDefinition {
    Name("TntEngine")

    Events("onListen")

    AsyncFunction("prepare") { red: String, blue: String ->
      orModelFailed { engine.prepare(red, blue) }
    }.runOnQueue(CoroutineScope(control))

    AsyncFunction("listen") { red: String, blue: String ->
      listen(red, blue)
    }.runOnQueue(CoroutineScope(control))

    AsyncFunction("stop") {
      listening?.apply {
        stop("user")
        awaitStopped()
      }
      Unit
    }.runOnQueue(CoroutineScope(control))

    AsyncFunction("translate") { text: String, from: String, to: String ->
      orModelFailed { engine.translate(text, from, to) }
    }.runOnQueue(CoroutineScope(Dispatchers.Default))

    AsyncFunction("isMicrophoneAllowed") { isMicrophoneAllowed }

    AsyncFunction("requestMicrophone") { promise: Promise ->
      // Asking opens a system screen over the app, even when the answer is already yes.
      if (isMicrophoneAllowed) {
        promise.resolve("granted")
        return@AsyncFunction
      }
      val permissions = appContext.permissions ?: throw Exceptions.PermissionsModuleNotFound()
      permissions.askForPermissions({ result ->
        val answer = result.getValue(Manifest.permission.RECORD_AUDIO)
        promise.resolve(
          when {
            answer.status == PermissionsStatus.GRANTED -> "granted"
            answer.canAskAgain -> "denied"
            else -> "blocked"
          }
        )
      }, Manifest.permission.RECORD_AUDIO)
    }

    OnActivityEntersBackground {
      listening?.stop("user")
    }

    OnDestroy {
      listening?.stop("user")
      control.close()
    }
  }

  private val isMicrophoneAllowed
    get() = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

  private fun listen(red: String, blue: String) {
    if (listening?.isOver == false) throw engineError("ALREADY_LISTENING", "stop() first")
    if (!isMicrophoneAllowed) {
      throw engineError("MIC_NOT_GRANTED", "the microphone is not allowed")
    }
    val conversation = orModelFailed { engine.listen(red, blue) }
    val microphone = try {
      Microphone(context, onTaken = { conversation.stop("interrupted") })
    } catch (error: MicrophoneBusy) {
      conversation.close()
      throw engineError("MIC_BUSY", error.message, error)
    }
    val started = Listening(conversation, microphone) { sendEvent("onListen", toMap(it)) }
    listening = started
    if (!started.awaitAudio(FIRST_AUDIO_MS)) {
      started.stop("failed")
      throw engineError("MIC_BUSY", "no audio came from the microphone")
    }
  }

  private inline fun <T> orModelFailed(body: () -> T): T = try {
    body()
  } catch (error: RuntimeException) {
    throw engineError("MODEL_FAILED", error.message, error)
  }

  private companion object {
    const val FIRST_AUDIO_MS = 3000L

    fun engineError(code: String, message: String?, cause: Throwable? = null) = CodedException(code, message, cause)

    /** Events are flat objects of strings, numbers and nulls. */
    fun toMap(json: String): Map<String, Any?> = JSONObject(json).run {
      keys().asSequence().associateWith { key -> if (isNull(key)) null else get(key) }
    }
  }
}
