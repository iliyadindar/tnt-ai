package ai.tnt.engine

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** 16 kHz mono audio, from the microphone or, in tests, from a file. */
internal interface AudioSource {
  /** Waits for audio and returns how many samples came, or less than 1 when there will be no more. */
  fun read(into: FloatArray): Int

  /** Makes a waiting `read` return. */
  fun stop()

  /** Called once, after the last `read`. */
  fun release()
}

/** One run of an audio source into the engine, from `listen` to `stopped`. */
internal class Listening(
  private val conversation: Conversation,
  private val source: AudioSource,
  private val onEvent: (json: String) -> Unit
) {
  private val firstAudio = CountDownLatch(1)

  // Only copies into Rust's queue. Recognition has its own thread there, so audio is never lost while it works.
  private val capture = thread(name = "tnt-microphone", priority = Thread.MAX_PRIORITY) {
    val buffer = FloatArray(PIECE)
    while (true) {
      val count = source.read(buffer)
      if (count < 1) break
      firstAudio.countDown()
      conversation.push(buffer, count)
    }
    // Does nothing after a stop that somebody asked for: the first reason counts.
    conversation.stop("failed")
    source.release()
  }

  private val events = thread(name = "tnt-events") {
    while (true) {
      val event = conversation.next() ?: break
      // Without audio `listen` fails instead, and then the app should not hear `stopped` as well.
      if (firstAudio.count == 0L) onEvent(event)
    }
    source.stop()
    capture.join()
    conversation.close()
  }

  val isOver get() = !events.isAlive

  /** False when no audio came in time. */
  fun awaitAudio(milliseconds: Long) = firstAudio.await(milliseconds, TimeUnit.MILLISECONDS)

  /** The `stopped` event follows once every turn is settled. */
  fun stop(reason: String) {
    conversation.stop(reason)
    source.stop()
  }

  fun awaitStopped() = events.join()

  private companion object {
    const val PIECE = Microphone.SAMPLE_RATE / 20
  }
}
