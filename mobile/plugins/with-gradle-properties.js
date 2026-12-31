const { withGradleProperties } = require('expo/config-plugins');

const PROPERTIES = {
  // The engine is built for 64-bit only, so a 32-bit install would crash on start.
  reactNativeArchitectures: 'arm64-v8a,x86_64',
  // Expo's default of 512 MB for class data runs out during a release build.
  'org.gradle.jvmargs': '-Xmx4096m -XX:MaxMetaspaceSize=1024m',
  // The default CMake 3.22.1 brings a Ninja that fails on Windows paths over 260 characters.
  // Gradle does not download this version by itself: install it from the SDK Manager.
  ...(process.platform === 'win32' && { 'android.cmakeVersion': '3.31.6' }),
};

module.exports = (config) =>
  withGradleProperties(config, (cfg) => {
    cfg.modResults = cfg.modResults.filter((item) => !(item.key in PROPERTIES));
    for (const [key, value] of Object.entries(PROPERTIES)) {
      cfg.modResults.push({ type: 'property', key, value });
    }
    return cfg;
  });
