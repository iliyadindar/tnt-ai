import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Lang } from '@/modules/tnt-engine';
import { useBar } from '@/src/Bar';
import { ActionSheet } from '@/src/components/ActionSheet';
import { Chevron } from '@/src/components/glyphs';
import { LanguagePicker } from '@/src/components/LanguagePicker';
import { BUTTON_RADIUS, TalkButton } from '@/src/components/TalkButton';
import { LiveRow, TurnRow } from '@/src/components/TurnRow';
import { Greeting, MicrophoneNeeded } from '@/src/components/Welcome';
import { Wires } from '@/src/components/Wires';
import { Words } from '@/src/components/Words';
import { isActive, type Live, type Mode, type Turn, withLang } from '@/src/conversation';
import { languages } from '@/src/languages';
import { useTalk } from '@/src/Talk';
import { COLUMN, TOUCH, type Wire, WIRE_INSET } from '@/src/theme';

function caption(mode: Mode): string {
  switch (mode.at) {
    case 'loading':
      return 'Getting ready';
    case 'needsMicrophone':
      return '';
    case 'starting':
      return 'Starting';
    case 'listening':
      return 'Listening';
    case 'stopping':
      return 'Finishing';
    case 'idle':
      if (mode.notice === 'micBusy') return 'Another app is using the microphone.';
      return mode.notice === 'failed' ? 'TNT couldn’t start listening. Tap to try again.' : '';
  }
}

/** Follows new words, unless the person has scrolled up to read. */
function useFollowEnd() {
  const list = useRef<FlatList<Turn | Live>>(null);
  const atEnd = useRef(true);
  const scrollable = useRef(0);
  const follow = () => {
    // The list's own scrollToEnd goes by its last measured rows, which are late and leave out the padding.
    if (atEnd.current) list.current?.getScrollResponder()?.scrollToEnd({ animated: false });
  };
  const listProps = {
    ref: list,
    scrollEventThrottle: 32,
    onContentSizeChange: follow,
    onLayout: follow,
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
      const end = contentSize.height - layoutMeasurement.height;
      // When the end itself moved, the person did not scroll.
      if (end === scrollable.current) atEnd.current = end - contentOffset.y < 48;
      scrollable.current = end;
    },
  };
  const jumpToEnd = () => {
    atEnd.current = true;
    follow();
  };
  return { listProps, jumpToEnd };
}

export default function Talk() {
  const { mode, conversation, level, start, stop, choosePair, startNew, retry, deleteTurn } = useTalk();
  const { pair, turns } = conversation;
  const router = useRouter();
  const bar = useBar();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const [namesBottom, setNamesBottom] = useState(0);
  const [buttonTop, setButtonTop] = useState(0);
  const [picking, setPicking] = useState<0 | 1 | null>(null);
  const [menu, setMenu] = useState<Turn | null>(null);
  const sparkTop = useSharedValue(0);
  const { listProps, jumpToEnd } = useFollowEnd();

  const active = isActive(mode);
  const live = active ? mode.live : null;
  const wireOf = (lang: Lang): Wire => (lang === pair[0] ? 'red' : 'blue');
  const liveWire = live?.lang ? wireOf(live.lang) : null;
  const waiting = turns.findLast((turn) => turn.translation.state === 'pending');

  const talk = () => {
    jumpToEnd();
    start();
  };
  const copy = (text: string) => {
    Clipboard.setStringAsync(text);
    bar.show('Copied');
  };
  const pick = (side: 0 | 1, lang: Lang) => {
    if (turns.length && !pair.includes(lang)) bar.show('New conversation. The last one is in History.');
    choosePair(withLang(pair, side, lang));
  };

  return (
    <View style={styles.screen}>
      {namesBottom > 0 && buttonTop > 0 && (
        <Wires
          shape={{
            width: Math.min(width, COLUMN),
            top: namesBottom,
            bottom: buttonTop + BUTTON_RADIUS,
            buttonRadius: BUTTON_RADIUS,
          }}
          live={mode.at === 'listening' ? (liveWire ?? 'both') : 'none'}
          level={level}
          loaded={mode.at !== 'loading'}
          translating={waiting ? wireOf(waiting.lang) : null}
          sparkTop={sparkTop}
        />
      )}

      <View
        style={[styles.names, { marginTop: insets.top + 8 }]}
        onLayout={({ nativeEvent: { layout } }) => setNamesBottom(layout.y + layout.height)}
      >
        {([0, 1] as const).map((side) => {
          const wire = side ? 'blue' : 'red';
          return (
            <Pressable
              key={side}
              accessibilityRole="button"
              accessibilityLabel={`${languages[pair[side]].english}, ${side ? 'right' : 'left'} side`}
              accessibilityHint="Changes the language"
              accessibilityState={{ disabled: active }}
              disabled={active}
              onPress={() => setPicking(side)}
              style={({ pressed }) => [
                styles.name,
                side === 1 && styles.mirrored,
                liveWire !== null && liveWire !== wire && styles.dim,
                pressed && styles.pressed,
              ]}
            >
              <Words font="display" size={34} color={wire} lang={pair[side]} maxFontSizeMultiplier={1.3} numberOfLines={1}>
                {languages[pair[side]].name}
              </Words>
              <View style={active && styles.hidden}>
                <Chevron to="down" color={wire} size={18} />
              </View>
            </Pressable>
          );
        })}
      </View>

      {mode.at === 'needsMicrophone' ? (
        <MicrophoneNeeded pair={pair} blocked={mode.blocked} onAllow={start} />
      ) : turns.length || live ? (
        <FlatList<Turn | Live>
          key={conversation.id}
          {...listProps}
          data={live ? [...turns, live] : turns}
          keyExtractor={(line) => line.id}
          renderItem={({ item }) =>
            'translation' in item ? (
              <TurnRow
                turn={item}
                pair={pair}
                sparkTop={item === waiting ? sparkTop : null}
                onShow={(turn) => router.push({ pathname: '/show/[turn]', params: { turn: turn.id } })}
                onMenu={setMenu}
                onRetry={retry}
              />
            ) : (
              <LiveRow live={item} pair={pair} />
            )
          }
          ItemSeparatorComponent={Gap}
          style={styles.fill}
          contentContainerStyle={styles.turns}
        />
      ) : (
        <Greeting pair={pair} listening={active} />
      )}

      <View style={styles.button} onLayout={({ nativeEvent: { layout } }) => setButtonTop(layout.y)}>
        <TalkButton mode={mode} color={liveWire ?? 'ink'} onStart={talk} onStop={stop} />
      </View>
      <Words size={14} color="soft" align="center" style={[styles.caption, { minHeight: 21 * fontScale }]}>
        {caption(mode)}
      </Words>
      <View style={[styles.sides, { marginBottom: insets.bottom + 8 }]}>
        {!active && <Side label="History" onPress={() => router.push('/history')} />}
        {!active && turns.length > 0 && <Side label="New" onPress={startNew} />}
      </View>

      {picking !== null && (
        <LanguagePicker
          pair={pair}
          side={picking}
          onPick={(lang) => pick(picking, lang)}
          onClose={() => setPicking(null)}
        />
      )}
      {menu && (
        <ActionSheet
          about={menu.text}
          lang={menu.lang}
          onClose={() => setMenu(null)}
          actions={[
            { label: 'Copy original', run: () => copy(menu.text) },
            ...(menu.translation.state === 'done'
              ? [{ label: 'Copy translation', run: () => copy(menu.translation.state === 'done' ? menu.translation.text : '') }]
              : []),
            { label: 'Delete', run: () => deleteTurn(menu) },
          ]}
        />
      )}
    </View>
  );
}

const Gap = () => <View style={styles.gap} />;

function Side({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.side, pressed && styles.pressed]}>
      <Words size={16} font="strong">
        {label}
      </Words>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: COLUMN, alignSelf: 'center' },
  fill: { flex: 1 },
  names: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: WIRE_INSET },
  name: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 6 },
  mirrored: { flexDirection: 'row-reverse' },
  dim: { opacity: 0.35 },
  hidden: { opacity: 0 },
  pressed: { opacity: 0.6 },
  turns: { flexGrow: 1, justifyContent: 'flex-end', paddingTop: 16, paddingBottom: 24 },
  gap: { height: 28 },
  button: { alignSelf: 'center', marginTop: 8 },
  caption: { marginTop: 8, marginHorizontal: TOUCH },
  sides: { minHeight: TOUCH, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12 },
  side: { minHeight: TOUCH, minWidth: TOUCH, paddingHorizontal: 12, justifyContent: 'center' },
});
