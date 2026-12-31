package ai.tnt.engine

import android.Manifest
import android.os.Debug
import android.os.SystemClock
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The engine on a device. The recordings are not in the repository: push 16 kHz mono float WAVs named
 * `1-tr.wav`, `2-fa.wav`, ... and pass their folder with `-e clips /data/local/tmp/clips`.
 */
@RunWith(AndroidJUnit4::class)
class ListeningTest {
  @get:Rule
  val microphoneAllowed: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.RECORD_AUDIO)

  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private val engine = Engine.get(context.assets)

  @Test
  fun translatesInEveryDirection() {
    assertEquals("İstasyon nerede?", engine.translate("Where is the station?", "en", "tr"))
    val greetings = mapOf("en" to "Good night.", "tr" to "İyi geceler.", "fa" to "شب بخیر.", "ar" to "تصبح على خير.")
    for ((from, text) in greetings) {
      for (to in greetings.keys - from) {
        val started = SystemClock.elapsedRealtime()
        val translation = engine.translate(text, from, to)
        report("$from to $to in ${SystemClock.elapsedRealtime() - started} ms: $translation")
        assertTrue(translation.isNotBlank())
      }
    }
  }

  @Test
  fun loadsAPair() {
    engine.prepare("en", "ar")
    val before = memory()
    val started = SystemClock.elapsedRealtime()
    engine.prepare("tr", "fa")
    report("tr and fa loaded in ${SystemClock.elapsedRealtime() - started} ms, app memory $before MB before, ${memory()} MB after")
  }

  @Test
  fun peopleTakeTurns() {
    val clips = clips()
    engine.prepare("tr", "fa")
    val silence = FloatArray(Microphone.SAMPLE_RATE * 3 / 2)
    val audio = clips.flatMap { (_, audio) -> listOf(audio, silence) } + FloatArray(Microphone.SAMPLE_RATE)
    val events = run(PacedAudio(audio))

    assertEquals("stopped", events.last().getString("type"))
    val heard = events.filter { it.getString("type") == "heard" }
    assertEquals(clips.map { (lang, _) -> lang }, heard.map { it.getString("lang") })
    for (turn in heard.map { it.getInt("turn") }) {
      val ofTurn = events.filter { it.optInt("turn", -1) == turn }.map { it.getString("type") }
      assertEquals("turn $turn: $ofTurn", listOf("heard", "translated"), ofTurn.filter { it != "hearing" })
    }
  }

  @Test
  fun keepsUpWithSpeech() {
    val clips = clips()
    engine.prepare("tr", "fa")
    val seconds = clips.sumOf { (_, audio) -> audio.size } / Microphone.SAMPLE_RATE.toDouble()
    val started = SystemClock.elapsedRealtime()
    run(PacedAudio(clips.map { (_, audio) -> audio }, paced = false))
    val took = (SystemClock.elapsedRealtime() - started) / 1000.0
    report("%.1f s of speech recognized and translated in %.1f s, %.2f of real time".format(seconds, took, took / seconds))
    assertTrue(took < seconds)
  }

  @Test
  fun hearsTheRealMicrophone() {
    val events = mutableListOf<JSONObject>()
    val microphone = Microphone(context) {}
    val listening = Listening(engine.listen("en", "tr"), microphone) { synchronized(events) { events += JSONObject(it) } }
    assertTrue("no audio from the microphone", listening.awaitAudio(3000))
    SystemClock.sleep(1000)
    listening.stop("user")
    listening.awaitStopped()
    assertTrue(listening.isOver)
    assertTrue(events.count { it.getString("type") == "level" } >= 10)
    assertEquals("user", events.last().getString("reason"))
  }

  private fun run(source: AudioSource): List<JSONObject> {
    val events = mutableListOf<JSONObject>()
    val started = SystemClock.elapsedRealtime()
    val listening = Listening(engine.listen("tr", "fa"), source) { json ->
      events += JSONObject(json)
      if (!json.contains("\"level\"")) report("%.2f s %s".format((SystemClock.elapsedRealtime() - started) / 1000.0, json))
    }
    listening.awaitStopped()
    return events
  }

  /** Recordings with their language, in the order of their names. */
  private fun clips(): List<Pair<String, FloatArray>> {
    val folder = InstrumentationRegistry.getArguments().getString("clips")
    assumeTrue("no recordings", folder != null)
    return File(folder!!).listFiles()!!.sorted().map { file ->
      file.nameWithoutExtension.substringAfter('-') to readWav(file)
    }
  }

  private fun readWav(file: File): FloatArray {
    val bytes = ByteBuffer.wrap(file.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
    val data = 0x61746164
    var at = 12
    while (bytes.getInt(at) != data) at += 8 + bytes.getInt(at + 4)
    val samples = FloatArray(bytes.getInt(at + 4) / Float.SIZE_BYTES)
    bytes.position(at + 8)
    bytes.asFloatBuffer().get(samples)
    return samples
  }

  private fun memory() = Debug.MemoryInfo().also { Debug.getMemoryInfo(it) }.totalPss / 1024

  private fun report(line: String) = Log.i("tnt-test", line).let {}
}

/** Recordings at the speed of a microphone, or as fast as the engine's queue takes them. */
private class PacedAudio(clips: List<FloatArray>, private val paced: Boolean = true) : AudioSource {
  private val audio = clips.flatMap { it.asIterable() }.toFloatArray()
  private val started = SystemClock.elapsedRealtime()
  private var at = 0

  override fun read(into: FloatArray): Int {
    val count = minOf(into.size, audio.size - at)
    if (count < 1) return 0
    audio.copyInto(into, 0, at, at + count)
    at += count
    if (paced) SystemClock.sleep(maxOf(0, started + at * 1000L / Microphone.SAMPLE_RATE - SystemClock.elapsedRealtime()))
    return count
  }

  override fun stop() = Unit
  override fun release() = Unit
}
