import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useBar } from '@/src/Bar';
import { ActionSheet } from '@/src/components/ActionSheet';
import { Chevron } from '@/src/components/glyphs';
import { Page } from '@/src/components/Page';
import { Words } from '@/src/components/Words';
import { languages } from '@/src/languages';
import { deleteConversations, listConversations, restoreConversations, type Summary } from '@/src/storage';
import { useTalk } from '@/src/Talk';
import { TOUCH, useColors } from '@/src/theme';

export default function History() {
  const { open, leave } = useTalk();
  const router = useRouter();
  const bar = useBar();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Summary[]>();
  const [menu, setMenu] = useState<Summary | null>(null);

  const reload = useCallback(() => {
    listConversations().then(setRows, () => setRows([]));
  }, []);
  useFocusEffect(reload);

  const remove = async ({ id }: Summary) => {
    setRows((current) => current?.filter((row) => row.id !== id));
    leave([id]);
    const deleted = await deleteConversations([id]);
    // A swipe can report itself twice. The second time finds nothing, and must not replace the first Undo.
    if (deleted.length === 0) return;
    bar.show('Deleted', () => restoreConversations(deleted).then(reload));
  };

  return (
    <Page title="History">
      <FlatList
        data={rows}
        keyExtractor={(row) => row.id}
        renderItem={({ item }) => (
          <Row
            row={item}
            onOpen={async () => {
              if (await open(item.id)) router.back();
              else bar.show('This conversation can’t be opened.');
            }}
            onMenu={() => setMenu(item)}
            onDelete={() => remove(item)}
          />
        )}
        ItemSeparatorComponent={() => <View style={[styles.line, { backgroundColor: colors.hair }]} />}
        ListEmptyComponent={rows ? <Nothing onTalk={() => router.back()} /> : undefined}
        contentContainerStyle={styles.list}
      />
      <View style={[styles.line, { backgroundColor: colors.hair, marginHorizontal: 0 }]} />
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/phone')}
        style={({ pressed }) => [styles.phone, { marginBottom: insets.bottom + 8 }, pressed && styles.pressed]}
      >
        <Words size={16} font="strong">
          On this phone
        </Words>
        <Chevron to="right" color="soft" />
      </Pressable>
      {menu && (
        <ActionSheet
          about={menu.firstWords}
          lang={menu.firstLang}
          onClose={() => setMenu(null)}
          actions={[{ label: 'Delete', run: () => remove(menu) }]}
        />
      )}
    </Page>
  );
}

type RowProps = { row: Summary; onOpen: () => void; onMenu: () => void; onDelete: () => void };

function Row({ row, onOpen, onMenu, onDelete }: RowProps) {
  const colors = useColors();
  const date = shortDate(row.updatedAt);
  const [red, blue] = row.pair.map((lang) => languages[lang].english);
  return (
    <Swipeable
      renderRightActions={() => (
        <View style={[styles.delete, { backgroundColor: colors.ink }]}>
          <Words size={16} font="strong" color="ground">
            Delete
          </Words>
        </View>
      )}
      onSwipeableOpen={onDelete}
      rightThreshold={96}
      overshootFriction={4}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${row.firstWords}. ${red} and ${blue}, ${row.turnCount} ${row.turnCount === 1 ? 'turn' : 'turns'}, ${date}`}
        accessibilityActions={[{ name: 'delete', label: 'Delete' }]}
        onAccessibilityAction={onDelete}
        onPress={onOpen}
        onLongPress={onMenu}
        style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.sheet : colors.ground }]}
      >
        <View style={styles.words}>
          <Words size={16} font="medium" lang={row.firstLang} numberOfLines={2}>
            {row.firstWords}
          </Words>
          <Ticks ticks={row.ticks} />
        </View>
        <Words size={14} color="soft" style={styles.date}>
          {date}
        </Words>
      </Pressable>
    </Swipeable>
  );
}

/** Who spoke, in order. Red stands above the line and blue below it, so the colours are not the only sign. */
function Ticks({ ticks }: { ticks: Summary['ticks'] }) {
  const colors = useColors();
  const path = (side: 0 | 1) =>
    ticks.map((tick, i) => (tick === side ? `M${2 + i * 6} ${side ? 9 : 2}v7` : '')).join('');
  return (
    <Svg width={ticks.length * 6} height={18}>
      <Path d={path(0)} stroke={colors.red} strokeWidth={3} strokeLinecap="round" />
      <Path d={path(1)} stroke={colors.blue} strokeWidth={3} strokeLinecap="round" />
    </Svg>
  );
}

function Nothing({ onTalk }: { onTalk: () => void }) {
  return (
    <View style={styles.nothing}>
      <Words size={16} color="soft">
        Conversations are kept here, on this phone only.
      </Words>
      <Pressable accessibilityRole="button" onPress={onTalk} style={({ pressed }) => [styles.talk, pressed && styles.pressed]}>
        <Words size={16} font="strong" style={styles.underline}>
          Start talking
        </Words>
      </Pressable>
    </View>
  );
}

/** The time today, the day this year, otherwise the full date. */
function shortDate(at: number) {
  const date = new Date(at);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year });
}

const styles = StyleSheet.create({
  list: { flexGrow: 1 },
  line: { height: StyleSheet.hairlineWidth, marginHorizontal: 24 },
  row: { flexDirection: 'row', gap: 16, paddingHorizontal: 24, paddingVertical: 16 },
  words: { flex: 1, gap: 8 },
  date: { minWidth: 56, textAlign: 'right', fontVariant: ['tabular-nums'] },
  delete: { flex: 1, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 24 },
  phone: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 8,
  },
  nothing: { padding: 24, gap: 8 },
  talk: { minHeight: TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
});
