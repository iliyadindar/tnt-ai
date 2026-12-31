package ai.tnt.engine

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import androidx.annotation.RequiresApi

internal class MicrophoneBusy(message: String) : Exception(message)

/**
 * The microphone at 16 kHz. `onTaken` is called when a phone call, another recorder or another player takes over.
 * The caller has checked the permission.
 */
internal class Microphone(context: Context, private val onTaken: () -> Unit) : AudioSource {
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val callbacks = HandlerThread("tnt-audio-callbacks").apply { start() }
  private val handler = Handler(callbacks.looper)
  private val focus = Focus()
  private val record: AudioRecord

  init {
    try {
      if (audio.mode != AudioManager.MODE_NORMAL) throw MicrophoneBusy("a call is using the microphone")
      if (!focus.request()) throw MicrophoneBusy("another app does not give up the audio")
      record = start()
    } catch (error: Throwable) {
      focus.abandon()
      callbacks.quitSafely()
      throw error
    }
  }

  override fun read(into: FloatArray) = record.read(into, 0, into.size, AudioRecord.READ_BLOCKING)

  override fun stop() {
    // Throws once released, and then there is nothing left to stop.
    runCatching { record.stop() }
  }

  override fun release() {
    record.release()
    focus.abandon()
    callbacks.quitSafely()
  }

  @SuppressLint("MissingPermission")
  private fun start(): AudioRecord {
    val smallest = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNEL, ENCODING)
    val record = AudioRecord.Builder()
      .setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
      .setAudioFormat(
        AudioFormat.Builder().setSampleRate(SAMPLE_RATE).setChannelMask(CHANNEL).setEncoding(ENCODING).build()
      )
      .setBufferSizeInBytes(maxOf(smallest, HALF_SECOND_OF_BYTES))
      .build()
    try {
      record.startRecording()
      if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) throw MicrophoneBusy("recording did not start")
    } catch (error: IllegalStateException) {
      record.release()
      throw MicrophoneBusy(error.message ?: "recording did not start")
    } catch (error: MicrophoneBusy) {
      record.release()
      throw error
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      record.registerAudioRecordingCallback({ handler.post(it) }, SilencedCallback())
    }
    return record
  }

  /** Android gives the microphone to one app at a time and hands the others silence, without an error. */
  @RequiresApi(Build.VERSION_CODES.Q)
  private inner class SilencedCallback : AudioManager.AudioRecordingCallback() {
    override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) {
      if (configs.any { it.isClientSilenced }) onTaken()
    }
  }

  /** Pauses music while listening, and hears when a call or another player starts. */
  private inner class Focus {
    private val listener = AudioManager.OnAudioFocusChangeListener { change ->
      if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) onTaken()
    }

    private val request = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        .setOnAudioFocusChangeListener(listener, handler)
        .build()
    } else {
      null
    }

    @Suppress("DEPRECATION")
    fun request(): Boolean {
      val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        audio.requestAudioFocus(request!!)
      } else {
        audio.requestAudioFocus(listener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      }
      return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    @Suppress("DEPRECATION")
    fun abandon() {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        audio.abandonAudioFocusRequest(request!!)
      } else {
        audio.abandonAudioFocus(listener)
      }
    }
  }

  companion object {
    const val SAMPLE_RATE = 16_000
    private const val CHANNEL = AudioFormat.CHANNEL_IN_MONO
    private const val ENCODING = AudioFormat.ENCODING_PCM_FLOAT
    private const val HALF_SECOND_OF_BYTES = SAMPLE_RATE / 2 * Float.SIZE_BYTES
  }
}
