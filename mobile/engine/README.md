# TNT engine

Microphone audio in, conversation events out, all on the phone. One Rust crate does the work on Android and iOS; the
Expo module in `../modules/tnt-engine` adds only the microphone and the bridge to JavaScript.

| File | Does |
| - | - |
| `src/listener.rs` | Decides when a turn starts, whose language it is and when it ends. Counts samples, has no threads or clock. |
| `src/conversation.rs` | Runs the listener and the translator on their own threads and keeps the events in the promised order. |
| `src/ears.rs`, `src/translate.rs` | The models behind them. |
| `src/models.rs` | Which model files each language needs. |
| `src/engine.rs` | Loads what the chosen pair needs and frees the rest. |
| `src/android.rs`, `src/ffi.rs` | JNI for Kotlin, and the C interface in `include/tnt_core.h` for Swift. |

## Build

In `mobile/`:

```sh
npm run engine -- android   # needs Rust and the Android NDK
npm run engine -- ios       # needs Rust; works without a Mac
```

This downloads the models (263 MB unpacked, checked by hash) and builds the libraries into the Expo module. The Rust
targets: `rustup target add aarch64-linux-android x86_64-linux-android aarch64-apple-ios aarch64-apple-ios-sim`.

## Test

```sh
cargo test --release                      # no models needed
TNT_MODELS=../modules/tnt-engine/models cargo test --release --test translate
TNT_MODELS=... TNT_CLIPS=... cargo test --release --test clips -- --nocapture --test-threads 1
```

`TNT_CLIPS` is a folder of [FLEURS](https://huggingface.co/datasets/google/fleurs) recordings (CC BY 4.0), as
`tr_tr/*.wav` with `tr_tr/dev.tsv`, in 16 kHz mono float.

## Add a language

1. `src/lang.rs`: the language and its code.
2. `src/models.rs`: its recognizer. Check that `tinylid.bin` knows the language.
3. `scripts/fetch-models.mjs`: the recognizer and the two Firefox models, to and from English.
4. `Lang` in `../modules/tnt-engine/src/TntEngine.types.ts`.
5. `tests/translations.tsv`: a few sentences in each new direction.

## Where it comes from

| Part | Source | Licence |
| - | - | - |
| `vendor/tinyasr`, speech and language models | [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr) at `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`, unchanged | Apache-2.0 |
| `silero_vad.onnx` | [Silero VAD](https://github.com/snakers4/silero-vad), from the same repository | MIT |
| `vendor/fxtranslate` | [fxtranslate 0.5.1](https://crates.io/crates/fxtranslate) by Greg Tatum | MPL-2.0 |
| `vendor/offline-mt` | Written for this app around `fxtranslate`: sentences, digits, Persian half-spaces | MPL-2.0 |
| Translation models | [Firefox Translations](https://github.com/mozilla/translations) by Mozilla | MPL-2.0 |

Do not replace `vendor/fxtranslate` with the published crate. That one needs ARMv8.6 and Android 9, and prints
characters it does not know as `<0xDB>`. The copy has a Rust kernel instead of the C++ one (`gemm.rs`), views instead
of copies of the weights (`weights.rs`), a fixed decoder (`spm.rs`), and no downloading.
