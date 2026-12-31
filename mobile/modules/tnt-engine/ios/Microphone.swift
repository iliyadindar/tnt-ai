import AVFoundation

struct MicrophoneBusy: Error {
  let reason: String
}

/// The microphone as 16 kHz mono. `onTaken` is called when a call or another app takes over.
final class Microphone {
  private let engine = AVAudioEngine()
  private let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)!
  private let onAudio: (UnsafePointer<Float>, Int) -> Void
  private let onTaken: () -> Void
  private var observers: [NSObjectProtocol] = []

  init(onAudio: @escaping (UnsafePointer<Float>, Int) -> Void, onTaken: @escaping () -> Void) throws {
    self.onAudio = onAudio
    self.onTaken = onTaken
    do {
      let session = AVAudioSession.sharedInstance()
      // Not .record: the app also reads translations aloud.
      try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
      try session.setActive(true)
      try start()
    } catch {
      stop()
      throw MicrophoneBusy(reason: error.localizedDescription)
    }
    observe(AVAudioSession.interruptionNotification) { [weak self] notification in
      let type = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
      if type == AVAudioSession.InterruptionType.began.rawValue {
        self?.onTaken()
      }
    }
    observe(AVAudioSession.mediaServicesWereResetNotification) { [weak self] _ in self?.onTaken() }
    // A headset came or went: the engine has stopped itself, and the new input can have another format.
    observe(.AVAudioEngineConfigurationChange, from: engine) { [weak self] _ in
      guard let self else { return }
      self.engine.inputNode.removeTap(onBus: 0)
      do {
        try self.start()
      } catch {
        self.onTaken()
      }
    }
  }

  func stop() {
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
    // Fails when something else is playing already, and then there is nothing to hand back.
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func start() throws {
    let input = engine.inputNode
    let hardware = input.outputFormat(forBus: 0)
    guard hardware.sampleRate > 0, let converter = AVAudioConverter(from: hardware, to: format) else {
      throw MicrophoneBusy(reason: "there is no audio input")
    }
    let ratio = format.sampleRate / hardware.sampleRate
    input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(hardware.sampleRate / 10), format: hardware) {
      [format, onAudio] buffer, _ in
      let capacity = AVAudioFrameCount((Double(buffer.frameLength) * ratio).rounded(.up)) + 1
      guard let converted = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return }
      var given = false
      converter.convert(to: converted, error: nil) { _, status in
        status.pointee = given ? .noDataNow : .haveData
        defer { given = true }
        return given ? nil : buffer
      }
      if let samples = converted.floatChannelData?[0], converted.frameLength > 0 {
        onAudio(samples, Int(converted.frameLength))
      }
    }
    engine.prepare()
    try engine.start()
  }

  private func observe(_ name: Notification.Name, from object: Any? = nil, _ body: @escaping (Notification) -> Void) {
    observers.append(NotificationCenter.default.addObserver(forName: name, object: object, queue: .main, using: body))
  }
}
