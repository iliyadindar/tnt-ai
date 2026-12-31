const { withAppBuildGradle } = require('expo/config-plugins');

// Reads mobile/credentials/keystore.properties (git-ignored). It lives outside android/ because
// `expo prebuild --clean` deletes that folder. Without it, release builds use the debug key.
const SIGNING = `
def tntKeystoreFile = new File(rootDir.parentFile, 'credentials/keystore.properties')
if (tntKeystoreFile.exists()) {
    def props = new Properties()
    tntKeystoreFile.withInputStream { props.load(it) }
    android.signingConfigs.create('tntRelease') {
        storeFile new File(tntKeystoreFile.parentFile, props['RELEASE_STORE_FILE'])
        storePassword props['RELEASE_STORE_PASSWORD']
        keyAlias props['RELEASE_KEY_ALIAS']
        keyPassword props['RELEASE_KEY_PASSWORD']
    }
    android.buildTypes.release.signingConfig android.signingConfigs.tntRelease
} else {
    logger.warn('TNT: no credentials/keystore.properties, signing release with the debug key')
}
`;

module.exports = (config) =>
  withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes('tntKeystoreFile')) cfg.modResults.contents += SIGNING;
    return cfg;
  });
