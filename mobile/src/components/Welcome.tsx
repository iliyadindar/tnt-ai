import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Pair } from '@/modules/tnt-engine';

import { otherLang } from '../conversation';
import { languages } from '../languages';
import { TEXT_INSET, TOUCH, useColors } from '../theme';
import { Words } from './Words';

const sides = [0, 1] as const;

/** Before the first turn each half of the screen speaks to one person, in their own language. */
export function Greeting({ pair, listening }: { pair: Pair; listening: boolean }) {
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.halves} bounces={false}>
      {sides.map((side) => {
        const lang = pair[side];
        const { greeting, talk, explains } = languages[lang];
        return (
          <View key={side} style={side ? styles.right : styles.left}>
            <Words font="display" size={48} color={side ? 'blue' : 'red'} lang={lang} maxFontSizeMultiplier={1.2}>
              {listening ? talk : greeting}
            </Words>
            <Words size={16} color="soft" lang={lang}>
              {(!listening && explains[otherLang(pair, lang)]) || ' '}
            </Words>
          </View>
        );
      })}
    </ScrollView>
  );
}

type NeededProps = { pair: Pair; blocked: boolean; onAllow: () => void };

export function MicrophoneNeeded({ pair, blocked, onAllow }: NeededProps) {
  const colors = useColors();
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.halves} bounces={false}>
      {sides.map((side) => (
        <View key={side} style={side ? styles.right : styles.left}>
          <Words font="display" size={34} color={side ? 'blue' : 'red'} lang={pair[side]} maxFontSizeMultiplier={1.3}>
            {languages[pair[side]].needsMicrophone}
          </Words>
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        onPress={blocked ? () => Linking.openSettings() : onAllow}
        style={({ pressed }) => [styles.allow, { backgroundColor: colors.ink }, pressed && styles.pressed]}
      >
        <Words size={16} font="strong" color="ground">
          {blocked ? 'Open Settings' : 'Allow microphone'}
        </Words>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  halves: { flexGrow: 1, justifyContent: 'center', gap: 40, paddingVertical: 24 },
  left: { marginLeft: TEXT_INSET, marginRight: TEXT_INSET + 12, gap: 4 },
  right: { marginRight: TEXT_INSET, marginLeft: TEXT_INSET + 12, gap: 4 },
  allow: { alignSelf: 'center', minHeight: TOUCH, borderRadius: TOUCH / 2, paddingHorizontal: 28, paddingVertical: 8, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
