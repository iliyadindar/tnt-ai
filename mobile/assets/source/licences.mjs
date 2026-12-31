// Writes src/licences.json from the licence files of what the app ships. Run it from mobile/ after changing dependencies.
import { readFileSync, writeFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8').replace(/\r/g, '').trim();
const holder = (path) => read(path).match(/^\s*copyright .*$/im)[0].trim();

const packages = {
  'React Native': 'react-native',
  Expo: 'expo',
  Reanimated: 'react-native-reanimated',
  Worklets: 'react-native-worklets',
  'Gesture Handler': 'react-native-gesture-handler',
  Screens: 'react-native-screens',
  'React Native SVG': 'react-native-svg',
  'Safe Area Context': 'react-native-safe-area-context',
  'Async Storage': '@react-native-async-storage/async-storage',
};

const parts = [
  { name: 'tinyasr and its speech models', by: 'Trained mostly on YODAS v3 by ESPnet, CC BY 3.0', licence: 'Apache 2.0' },
  { name: 'Firefox Translations models', by: 'Mozilla, github.com/mozilla/translations', licence: 'MPL 2.0' },
  { name: 'fxtranslate', by: 'Greg Tatum. Our changed source is in this app’s repository, github.com/iliyadindar/tnt-ai', licence: 'MPL 2.0' },
  { name: 'Silero VAD', by: 'Copyright (c) 2020-present Silero Team', licence: 'MIT' },
  { name: 'Lalezar', by: holder('assets/fonts/Lalezar-OFL.txt'), licence: 'OFL 1.1' },
  { name: 'Vazirmatn', by: holder('assets/fonts/Vazirmatn-OFL.txt'), licence: 'OFL 1.1' },
  ...Object.entries(packages).map(([name, dir]) => ({ name, by: holder(`node_modules/${dir}/LICENSE`), licence: 'MIT' })),
];

const from = (text, start) => text.slice(text.indexOf(start));
const texts = {
  'Apache 2.0': read('engine/vendor/tinyasr/LICENSE'),
  'MPL 2.0': read('engine/vendor/fxtranslate/LICENSE').replace(/\n[=-]{4,}\n/g, '\n\n'),
  'OFL 1.1': from(read('assets/fonts/Lalezar-OFL.txt'), 'SIL OPEN FONT LICENSE'),
  MIT: from(read('node_modules/react-native/LICENSE'), 'Permission is hereby granted'),
};
// The files wrap lines at 80 letters, which reads badly on a phone.
for (const name in texts) {
  texts[name] = texts[name]
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
    .join('\n\n');
}

writeFileSync('src/licences.json', `${JSON.stringify({ parts, texts }, null, 2)}\n`);
