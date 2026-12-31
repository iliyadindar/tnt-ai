import Foundation
import TntCore

struct EngineFailure: Error {
  let reason: String
}

/// Takes a string the engine gave out and frees it.
private func take(_ string: UnsafeMutablePointer<CChar>?) -> String? {
  guard let string else { return nil }
  defer { tnt_string_free(string) }
  return String(cString: string)
}

/// The Rust engine. One serves the whole process, so the models stay loaded when React Native reloads.
final class Engine: @unchecked Sendable {
  static let shared = Engine()

  private let pointer: OpaquePointer

  private init() {
    guard
      let url = Bundle(for: Engine.self).url(forResource: "TntEngineModels", withExtension: "bundle"),
      let models = Bundle(url: url)?.resourcePath,
      let pointer = tnt_engine_open(models)
    else {
      fatalError("TntEngineModels.bundle is missing from the app")
    }
    self.pointer = pointer
  }

  func prepare(_ red: String, _ blue: String) throws {
    if let reason = take(tnt_engine_prepare(pointer, red, blue)) {
      throw EngineFailure(reason: reason)
    }
  }

  func translate(_ text: String, from: String, to: String) throws -> String {
    var error: UnsafeMutablePointer<CChar>?
    guard let translation = take(tnt_engine_translate(pointer, text, from, to, &error)) else {
      throw EngineFailure(reason: take(error) ?? "")
    }
    return translation
  }

  func listen(_ red: String, _ blue: String) throws -> Conversation {
    var error: UnsafeMutablePointer<CChar>?
    guard let conversation = tnt_engine_listen(pointer, red, blue, &error) else {
      throw EngineFailure(reason: take(error) ?? "")
    }
    return Conversation(conversation)
  }
}

/// One listening session in Rust, freed with the last reference to it. Safe to use from any thread.
final class Conversation: @unchecked Sendable {
  private let pointer: OpaquePointer

  fileprivate init(_ pointer: OpaquePointer) {
    self.pointer = pointer
  }

  deinit {
    tnt_conversation_close(pointer)
  }

  func push(_ audio: UnsafePointer<Float>, count: Int) {
    tnt_conversation_push(pointer, audio, count)
  }

  /// "user", "interrupted" or "failed". The first one counts.
  func stop(_ reason: String) {
    tnt_conversation_stop(pointer, reason)
  }

  /// Waits for the next event, as in TntEngine.types.ts. Nil after `stopped`.
  func next() -> [String: Any?]? {
    guard
      let json = take(tnt_conversation_next(pointer)),
      let event = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
    else {
      return nil
    }
    return event.mapValues { $0 is NSNull ? nil : $0 }
  }
}
