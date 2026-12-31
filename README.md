# TNT AI

TNT AI helps two people talk when they don't share a language. Put your phone between you, press the button and speak. It writes down what each of you says and shows it in the other person's language.

It works without the internet. Listening, writing and translating all happen on the phone. There is no server and no account, and the Android app has no permission to go online.

<p align="center">
  <img src="docs/screenshots/conversation-light.png" width="24%" alt="A conversation in English and Arabic. English turns hang from the red wire on the left, Arabic turns from the blue wire on the right." />
  <img src="docs/screenshots/listening-dark.png" width="24%" alt="Listening in the dark theme. The words appear while the person speaks, and the other wire dims." />
  <img src="docs/screenshots/show-light.png" width="24%" alt="One translation in Arabic filling the whole screen, for showing to someone." />
  <img src="docs/screenshots/history-dark.png" width="24%" alt="Saved conversations, each with a strip of red and blue marks showing who spoke when." />
</p>

**Languages:** English, Turkish, Persian and Arabic, in any pair.

**Phones:** Android 7 or later (64-bit) and iPhones with iOS 16.4 or later. The app takes about 230 MB, because the models are inside it.

## Using it

1. Tap a language name at the top to change it. Red is one person, blue is the other.
2. Press the button and talk. TNT AI works out which language it hears and when each person has finished, so you can take turns without touching the phone. You can also hold the button while you speak.
3. Tap anything that was said to show it full screen. There you can copy it, flip it for someone sitting across from you, or hear it if your phone has a voice for that language.

Conversations are saved on the phone. You can reread or delete them in History.

The models are small enough for a phone, so they make mistakes, more often in noise and with names. They can be badly wrong: in our tests, the Turkish for "Do you have a fever?" became "Do you have light?" in Persian. Don't rely on TNT AI for medical, legal or safety matters.

## Building it

You need [Node.js](https://nodejs.org) 22.13 or later and [Rust](https://rustup.rs).

```sh
git clone https://github.com/iliyadindar/tnt-ai.git
cd tnt-ai/mobile
npm ci
```

### Android

You also need JDK 17 and the Android SDK with NDK 27.1.12297006. On Windows, add CMake 3.31.6 from the SDK Manager, because the default version fails on long file paths.

```sh
rustup target add aarch64-linux-android x86_64-linux-android
npm run engine -- android
npx expo run:android --variant release
```

`npm run engine` downloads the models, checks them and builds the Rust engine. Run it again only when `mobile/engine` changes.

To sign a release with your own key, create `mobile/credentials/keystore.properties` before building. Git ignores that folder.

```properties
RELEASE_STORE_FILE=release.keystore
RELEASE_STORE_PASSWORD=...
RELEASE_KEY_ALIAS=...
RELEASE_KEY_PASSWORD=...
```

### iPhone

You need a Mac with Xcode 26 and CocoaPods.

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
npm run engine -- ios
npx expo run:ios --configuration Release
```

Without a Mac, use [EAS Build](https://docs.expo.dev/build/introduction/): `npx eas-cli build --platform ios`. Installing on an iPhone needs an Apple Developer account.

Every pull request builds both apps on GitHub. The files are attached to the [Build](https://github.com/iliyadindar/tnt-ai/actions/workflows/build.yml) run.

## How it works

```
microphone → is someone speaking? → which language? → words → translation → screen
              Silero VAD             tinylid           tinyasr   Firefox
                                                                 Translations
```

| Folder | What is in it |
| - | - |
| [`mobile/app`](mobile/app), [`mobile/src`](mobile/src) | The screens, in React Native with Expo |
| [`mobile/engine`](mobile/engine) | The engine, in Rust: turns sound into translated turns |
| [`mobile/modules/tnt-engine`](mobile/modules/tnt-engine) | The microphone and the bridge to the engine, in Kotlin and Swift |
| [`scripts`](scripts) | Model download and engine build |
| [`docs/DESIGN.md`](docs/DESIGN.md) | Why the app looks and behaves the way it does |

Any pair without English is translated through English, so mistakes are more likely there.

## Privacy

Sound is never saved. Conversations stay in the app's private storage and are left out of cloud backups. The [privacy policy](docs/privacy-policy.html) has the details.

## Version 1

Version 1 sent recordings to a server you had to run yourself. Version 2 replaces it and keeps your saved conversations. The old code, including the server, is at [`28e8fdc`](https://github.com/iliyadindar/tnt-ai/tree/28e8fdc).

## Licence

TNT AI is licensed under the [GNU AGPL 3.0](LICENSE). It is built on:

- [tinyasr](https://github.com/dkaraush/tinyasr), its speech models and tinylid: Apache 2.0
- [Firefox Translations](https://github.com/mozilla/translations) models and the fxtranslate engine: MPL 2.0
- [Silero VAD](https://github.com/snakers4/silero-vad): MIT
- [Lalezar](https://github.com/BornaIz/Lalezar) and [Vazirmatn](https://github.com/rastikerdar/vazirmatn) fonts: OFL 1.1
