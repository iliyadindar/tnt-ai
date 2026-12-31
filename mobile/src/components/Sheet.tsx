import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Lang } from '@/modules/tnt-engine';

import { useColors } from '../theme';
import { Words } from './Words';

type Props = { title: string; lang?: Lang; onClose: () => void; children: ReactNode };

/** Choices from the bottom edge. Render it to open it. */
export function Sheet({ title, lang, onClose, children }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.root}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
        <Animated.View
          entering={SlideInDown.duration(200)}
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: colors.sheet, paddingBottom: insets.bottom + 12 }]}
        >
          <Words accessibilityRole="header" size={16} color="soft" lang={lang} numberOfLines={2} style={styles.title}>
            {title}
          </Words>
          <ScrollView bounces={false}>{children}</ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

type OptionProps = { onPress: () => void; selected?: boolean; children: ReactNode; label?: string };

export function Option({ onPress, selected, children, label }: OptionProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.ground }]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', direction: 'ltr' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: '#0B1016', opacity: 0.5 },
  sheet: { width: '100%', maxWidth: 520, maxHeight: '85%', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 20 },
  title: { paddingHorizontal: 24, paddingBottom: 8 },
  option: { minHeight: 56, paddingHorizontal: 24, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 16 },
});
