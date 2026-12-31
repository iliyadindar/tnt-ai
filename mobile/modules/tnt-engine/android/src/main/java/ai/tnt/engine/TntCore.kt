package ai.tnt.engine

import android.content.res.AssetManager

/** The functions in mobile/engine/src/android.rs. A `Long` is a pointer that Rust gave out. Errors are RuntimeExceptions. */
internal object TntCore {
  init {
    System.loadLibrary("tnt_core")
  }

  external fun open(assets: AssetManager): Long
  external fun prepare(engine: Long, red: String, blue: String)
  external fun translate(engine: Long, text: String, from: String, to: String): String
  external fun listen(engine: Long, red: String, blue: String): Long

  external fun push(conversation: Long, audio: FloatArray, count: Int)
  external fun stop(conversation: Long, reason: String)

  /** Waits for the next event as JSON. Null after `stopped`. */
  external fun next(conversation: Long): String?
  external fun close(conversation: Long)
}

/** The Rust engine. One serves the whole process, so the models stay loaded when React Native reloads. */
internal class Engine private constructor(assets: AssetManager) {
  private val pointer = TntCore.open(assets)

  fun prepare(red: String, blue: String) = TntCore.prepare(pointer, red, blue)

  fun translate(text: String, from: String, to: String) = TntCore.translate(pointer, text, from, to)

  fun listen(red: String, blue: String) = Conversation(TntCore.listen(pointer, red, blue))

  companion object {
    @Volatile
    private var shared: Engine? = null

    fun get(assets: AssetManager): Engine =
      shared ?: synchronized(this) { shared ?: Engine(assets).also { shared = it } }
  }
}

/** One listening session in Rust. `push` and `next` have one thread each; `stop` can come from anywhere, any time. */
internal class Conversation(private val pointer: Long) {
  private var closed = false

  fun push(audio: FloatArray, count: Int) = TntCore.push(pointer, audio, count)

  fun next(): String? = TntCore.next(pointer)

  @Synchronized
  fun stop(reason: String) {
    if (!closed) TntCore.stop(pointer, reason)
  }

  /** Only after the last `push` and `next` returned. */
  @Synchronized
  fun close() {
    closed = true
    TntCore.close(pointer)
  }
}
