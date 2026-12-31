Pod::Spec.new do |s|
  s.name           = 'TntEngine'
  s.version        = '2.0.0'
  s.summary        = 'On-device speech recognition and translation for TNT'
  s.homepage       = 'https://github.com/iliyadindar/tnt-ai'
  s.license        = 'AGPL-3.0'
  s.author         = 'TNT'
  s.source         = { git: '' }
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = 'ios/*.swift'
  # Built by scripts/build-engine.mjs
  s.vendored_frameworks = 'ios/TntCore.xcframework'
  s.resource_bundles = {
    'TntEngineModels' => ['models/*'],
    'TntEnginePrivacy' => ['ios/PrivacyInfo.xcprivacy'],
  }

  # The engine is built for Apple silicon simulators only.
  arm64_only = { 'EXCLUDED_ARCHS[sdk=iphonesimulator*]' => 'x86_64' }
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', **arm64_only }
  s.user_target_xcconfig = arm64_only

  unless File.exist?(File.join(__dir__, 'ios/TntCore.xcframework')) && File.exist?(File.join(__dir__, 'models/ar.tzf'))
    raise 'The engine is not built. In mobile/, run: npm run engine -- ios'
  end
end
