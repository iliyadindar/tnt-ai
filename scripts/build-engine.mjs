// Builds mobile/engine and puts it where the Expo module expects it.
//   node scripts/build-engine.mjs android|ios [--debug]
// Needs Rust with the targets below and, for Android, the NDK. Both work on Windows, macOS and Linux.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = fileURLToPath(new URL('../mobile/engine/', import.meta.url));
const MODULE = fileURLToPath(new URL('../mobile/modules/tnt-engine/', import.meta.url));
const OUTPUT = process.env.CARGO_TARGET_DIR ?? join(ENGINE, 'target');
const LIBRARY = 'tnt_core';

const [platform, ...flags] = process.argv.slice(2);
const profile = flags.includes('--debug') ? 'dev' : 'release';

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Returns the folder with the built library. */
function cargo(target, crateType, env = {}) {
  const args = ['rustc', '--locked', '--lib', '--profile', profile, '--target', target, '--crate-type', crateType];
  const { status, error } = spawnSync('cargo', args, { cwd: ENGINE, stdio: 'inherit', env: { ...process.env, ...env } });
  if (error) fail(`Could not run cargo: ${error.message}. Install Rust from https://rustup.rs`);
  if (status !== 0) fail(`cargo failed for ${target}. If the target is missing: rustup target add ${target}`);
  return join(OUTPUT, target, profile === 'dev' ? 'debug' : 'release');
}

function findClang() {
  const home = { win32: 'AppData/Local/Android/Sdk', darwin: 'Library/Android/sdk', linux: 'Android/Sdk' };
  const sdk =
    process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? join(homedir(), home[process.platform] ?? home.linux);
  const versions = existsSync(join(sdk, 'ndk')) ? readdirSync(join(sdk, 'ndk')) : [];
  const newest = versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
  if (!newest) fail(`No NDK in ${join(sdk, 'ndk')}. Install one from Android Studio's SDK Manager.`);
  const hosts = join(sdk, 'ndk', newest, 'toolchains/llvm/prebuilt');
  return join(hosts, readdirSync(hosts)[0], 'bin', process.platform === 'win32' ? 'clang.exe' : 'clang');
}

function buildAndroid() {
  const clang = findClang();
  const folder = join(MODULE, 'android/src/main/jniLibs');
  rmSync(folder, { recursive: true, force: true });
  for (const [abi, target] of [
    ['arm64-v8a', 'aarch64-linux-android'],
    ['x86_64', 'x86_64-linux-android'],
  ]) {
    const variable = `CARGO_TARGET_${target.toUpperCase().replaceAll('-', '_')}`;
    const built = cargo(target, 'cdylib', {
      [`${variable}_LINKER`]: clang,
      // 24 is Expo's minSdkVersion. Google Play requires 16 KB pages.
      [`${variable}_RUSTFLAGS`]: `-Clink-arg=--target=${target}24 -Clink-arg=-Wl,-z,max-page-size=16384`,
    });
    mkdirSync(join(folder, abi), { recursive: true });
    cpSync(join(built, `lib${LIBRARY}.so`), join(folder, abi, `lib${LIBRARY}.so`));
  }
  console.log(`Android engine in ${folder}`);
}

/** An xcframework is a folder: this writes what `xcodebuild -create-xcframework` would, without needing a Mac. */
function buildIos() {
  const folder = join(MODULE, 'ios/TntCore.xcframework');
  rmSync(folder, { recursive: true, force: true });
  const libraries = [
    { id: 'ios-arm64', target: 'aarch64-apple-ios' },
    { id: 'ios-arm64-simulator', target: 'aarch64-apple-ios-sim', variant: 'simulator' },
  ];
  for (const { id, target } of libraries) {
    // Expo SDK 58 supports iOS 16.4 and later.
    const built = cargo(target, 'staticlib', { IPHONEOS_DEPLOYMENT_TARGET: '16.4' });
    const headers = join(folder, id, 'Headers');
    mkdirSync(headers, { recursive: true });
    cpSync(join(built, `lib${LIBRARY}.a`), join(folder, id, `lib${LIBRARY}.a`));
    cpSync(join(ENGINE, 'include', `${LIBRARY}.h`), join(headers, `${LIBRARY}.h`));
    writeFileSync(join(headers, 'module.modulemap'), `module TntCore {\n  header "${LIBRARY}.h"\n  export *\n}\n`);
  }
  const entries = libraries.map(
    ({ id, variant }) => `    <dict>
      <key>BinaryPath</key>
      <string>lib${LIBRARY}.a</string>
      <key>HeadersPath</key>
      <string>Headers</string>
      <key>LibraryIdentifier</key>
      <string>${id}</string>
      <key>LibraryPath</key>
      <string>lib${LIBRARY}.a</string>
      <key>SupportedArchitectures</key>
      <array>
        <string>arm64</string>
      </array>
      <key>SupportedPlatform</key>
      <string>ios</string>${
        variant
          ? `
      <key>SupportedPlatformVariant</key>
      <string>${variant}</string>`
          : ''
      }
    </dict>`,
  );
  writeFileSync(
    join(folder, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>AvailableLibraries</key>
  <array>
${entries.join('\n')}
  </array>
  <key>CFBundlePackageType</key>
  <string>XFWK</string>
  <key>XCFrameworkFormatVersion</key>
  <string>1.0</string>
</dict>
</plist>
`,
  );
  console.log(`iOS engine in ${folder}`);
}

if (platform === 'android') buildAndroid();
else if (platform === 'ios') buildIos();
else fail(`Usage: node ${join('scripts', 'build-engine.mjs')} android|ios [--debug]`);
