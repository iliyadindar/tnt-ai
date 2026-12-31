import { useRouter } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBar } from '@/src/Bar';
import { Check, Chevron } from '@/src/components/glyphs';
import { Page } from '@/src/components/Page';
import { Words } from '@/src/components/Words';
import {
  deleteConversations,
  listConversations,
  loadSettings,
  restoreConversations,
  saveSettings,
  type ThemeChoice,
} from '@/src/storage';
import { useTalk } from '@/src/Talk';
import { applyTheme, TOUCH, useColors } from '@/src/theme';

const themes: Record<ThemeChoice, string> = { system: 'System', light: 'Light', dark: 'Dark' };

export default function Phone() {
  const { leave } = useTalk();
  const router = useRouter();
  const bar = useBar();
  const insets = useSafeAreaInsets();
  const [theme, setTheme] = useState<ThemeChoice | null>(null);
  const [ids, setIds] = useState<string[]>([]);

  const count = () => listConversations().then((rows) => setIds(rows.map(({ id }) => id)), () => {});
  useEffect(() => {
    loadSettings().then((settings) => setTheme(settings.theme), () => setTheme('system'));
    count();
  }, []);

  const choose = (choice: ThemeChoice) => {
    setTheme(choice);
    applyTheme(choice);
    saveSettings({ theme: choice }).catch(() => {});
  };

  const removeAll = async () => {
    setIds([]);
    leave(ids);
    const deleted = await deleteConversations(ids);
    bar.show('Deleted', () => restoreConversations(deleted).then(count));
  };

  return (
    <Page title="On this phone">
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <Words size={16}>
          TNT listens, writes and translates on this phone. What you say is not sent anywhere.
        </Words>
        <Words size={16}>
          {Platform.OS === 'android'
            ? 'The app has no internet permission, so it could not send anything if it tried.'
            : 'It works the same in airplane mode.'}
        </Words>

        <View accessibilityRole="radiogroup" style={styles.group}>
          <Words accessibilityRole="header" size={14} color="soft">
            Theme
          </Words>
          {(Object.keys(themes) as ThemeChoice[]).map((choice) => (
            <Line key={choice} label={themes[choice]} radio={theme === choice} onPress={() => choose(choice)}>
              {theme === choice && <Check color="ink" />}
            </Line>
          ))}
        </View>

        <View style={styles.group}>
          <Line
            label={ids.length ? 'Delete all conversations' : 'No conversations to delete'}
            disabled={ids.length === 0}
            onPress={removeAll}
          >
            {ids.length > 0 && (
              <Words size={16} color="soft">
                {String(ids.length)}
              </Words>
            )}
          </Line>
          <Line label="Licences" onPress={() => router.push('/licences')}>
            <Chevron to="right" color="soft" />
          </Line>
        </View>
      </ScrollView>
    </Page>
  );
}

type LineProps = { label: string; onPress: () => void; radio?: boolean; disabled?: boolean; children: ReactNode };

function Line({ label, onPress, radio, disabled, children }: LineProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole={radio === undefined ? 'button' : 'radio'}
      accessibilityState={{ checked: radio, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.line, { borderColor: colors.hair }, pressed && styles.pressed]}
    >
      <Words size={16} font="medium" color={disabled ? 'soft' : 'ink'} style={styles.label}>
        {label}
      </Words>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 8, gap: 12 },
  group: { marginTop: 20 },
  line: {
    minHeight: TOUCH + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  label: { flex: 1 },
  pressed: { opacity: 0.6 },
});
