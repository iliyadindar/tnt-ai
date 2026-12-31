import AVFoundation
import ExpoModulesCore

public final class TntEngineModule: Module {
  /// `prepare`, `listen` and `stop` run one at a time and in order.
  private let control = DispatchQueue(label: "ai.tnt.engine.control", qos: .userInitiated)
  private var listening: Listening?

  public func definition() -> ModuleDefinition {
    Name("TntEngine")

    Events("onListen")

    AsyncFunction("prepare") { (red: String, blue: String) in
      try orModelFailed { try Engine.shared.prepare(red, blue) }
    }.runOnQueue(control)

    AsyncFunction("listen") { (red: String, blue: String) in
      try self.listen(red, blue)
    }.runOnQueue(control)

    AsyncFunction("stop") {
      self.listening?.conversation.stop("user")
      self.listening?.stopped.wait()
      self.listening = nil
    }.runOnQueue(control)

    AsyncFunction("translate") { (text: String, from: String, to: String) -> String in
      try orModelFailed { try Engine.shared.translate(text, from: from, to: to) }
    }.runOnQueue(.global(qos: .userInitiated))

    AsyncFunction("isMicrophoneAllowed") { () -> Bool in
      isMicrophoneAllowed()
    }

    AsyncFunction("requestMicrophone") { () async -> String in
      // iOS asks once. After a no, only Settings can change it.
      await AVCaptureDevice.requestAccess(for: .audio) ? "granted" : "blocked"
    }

    OnAppEntersBackground {
      self.leave()
    }

    OnDestroy {
      self.leave()
    }
  }

  private func leave() {
    control.async { self.listening?.conversation.stop("user") }
  }

  private func listen(_ red: String, _ blue: String) throws {
    if let listening, !listening.isOver {
      throw engineError("ALREADY_LISTENING", "stop() first")
    }
    guard isMicrophoneAllowed() else {
      throw engineError("MIC_NOT_GRANTED", "the microphone is not allowed")
    }
    let conversation = try orModelFailed { try Engine.shared.listen(red, blue) }
    do {
      listening = try Listening(conversation) { [weak self] event in self?.sendEvent("onListen", event) }
    } catch let error as MicrophoneBusy {
      throw engineError("MIC_BUSY", error.reason)
    }
  }
}

/// One run of the microphone into the engine, from `listen` to `stopped`.
private final class Listening {
  let conversation: Conversation
  /// Left once the `stopped` event was sent.
  let stopped = DispatchGroup()

  var isOver: Bool { stopped.wait(timeout: .now()) == .success }

  init(_ conversation: Conversation, onEvent: @escaping ([String: Any?]) -> Void) throws {
    self.conversation = conversation
    let microphone = try Microphone(
      onAudio: { audio, count in conversation.push(audio, count: count) },
      onTaken: { conversation.stop("interrupted") }
    )
    let stopped = self.stopped
    stopped.enter()
    Thread {
      while let event = conversation.next() {
        if event["type"] as? String == "stopped" {
          microphone.stop()
        }
        onEvent(event)
      }
      stopped.leave()
    }.start()
  }
}

private func isMicrophoneAllowed() -> Bool {
  AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
}

private func orModelFailed<T>(_ body: () throws -> T) throws -> T {
  do {
    return try body()
  } catch let error as EngineFailure {
    throw engineError("MODEL_FAILED", error.reason)
  }
}

private func engineError(_ code: String, _ reason: String) -> Exception {
  Exception(name: "TntEngineError", description: reason, code: code)
}
