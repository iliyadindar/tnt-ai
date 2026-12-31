import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLUMN, TOUCH } from '../theme';
import { Chevron } from './glyphs';
import { Words } from './Words';

/** A screen behind Talk: a way back, a title, and a column of content. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <Chevron to="left" color="ink" />
        </Pressable>
        <Words accessibilityRole="header" font="display" size={34} maxFontSizeMultiplier={1.4} style={styles.title}>
          {title}
        </Words>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, width: '100%', maxWidth: COLUMN, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 24, paddingVertical: 8, gap: 4 },
  back: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1 },
  pressed: { opacity: 0.6 },
});
