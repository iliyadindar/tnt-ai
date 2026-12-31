import { type ReactNode, useEffect } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, {
  FadeOut,
  measure,
  type SharedValue,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import type { Lang, Pair } from '@/modules/tnt-engine';

import { type Live, otherLang, type Turn } from '../conversation';
import { languages } from '../languages';
import { TEXT_INSET, TOUCH, useColors, type Wire, WIRE_INSET } from '../theme';
import { Words } from './Words';

const BRANCH = TEXT_INSET - WIRE_INSET - 4;
const ORIGINAL = 16;
const LIVE = 27;

/** Comes in from `from` points to the side, once, in 200 ms. */
function Grow({ from = 0, style, children }: { from?: number; style?: ViewStyle; children: ReactNode }) {
  const shown = useSharedValue(0);
  useEffect(() => shown.set(withTiming(1, { duration: 200 })), [shown]);
  const growing = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateX: from * (1 - shown.get()) }],
  }));
  return (
    <Animated.View exiting={FadeOut.duration(200)} style={style}>
      <Animated.View style={growing}>{children}</Animated.View>
    </Animated.View>
  );
}

type RowProps = { lang: Lang | null; pair: Pair; lineHeight: number; children: ReactNode };

/** Hangs its children off the speaker's wire, or between the two while the speaker's language is unknown. */
function Hanging({ lang, pair, lineHeight, children }: RowProps) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const wire = lang === null ? null : lang === pair[0] ? 'red' : 'blue';
  const drop = (lineHeight * fontScale) / 2;
  return (
    <Grow key={wire} from={wire === 'red' ? -BRANCH : wire === 'blue' ? BRANCH : 0} style={wire ? styles[wire] : styles.between}>
      {wire && (
        <View style={[styles.branch, wire === 'red' ? { left: WIRE_INSET - TEXT_INSET } : { right: WIRE_INSET - TEXT_INSET, transform: [{ scaleX: -1 }] }]}>
          <Svg width={BRANCH + 2} height={drop + 3}>
            <Path
              d={`M0 0C0 ${drop * 0.7} 4 ${drop} ${BRANCH} ${drop}`}
              stroke={colors[wire]}
              strokeWidth={4}
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
        </View>
      )}
      {children}
    </Grow>
  );
}

const startsRightToLeft = (text: string) => /^[^\p{L}]*[\u0590-\u08FF]/u.test(text);

export function LiveRow({ live, pair }: { live: Live; pair: Pair }) {
  const { lang, text } = live;
  const wire = lang === null ? null : lang === pair[0] ? 'red' : 'blue';
  return (
    <Hanging lang={lang} pair={pair} lineHeight={LIVE * 1.5}>
      <Words
        size={LIVE}
        font="strong"
        color={wire ?? 'ink'}
        lang={lang ?? (startsRightToLeft(text) ? 'fa' : 'en')}
        align={lang ? undefined : 'center'}
      >
        {text}
      </Words>
    </Hanging>
  );
}

type TurnRowProps = {
  turn: Turn;
  pair: Pair;
  /** Set on the turn that carries the spark. */
  sparkTop: SharedValue<number> | null;
  onShow: (turn: Turn) => void;
  onMenu: (turn: Turn) => void;
  onRetry: (turn: Turn) => void;
};

export function TurnRow({ turn, pair, sparkTop, onShow, onMenu, onRetry }: TurnRowProps) {
  const { lang, text, translation } = turn;
  const reader = otherLang(pair, lang);
  const translated = translation.state === 'done';
  const said = `${languages[lang].english}: ${text}`;

  return (
    <Hanging lang={lang} pair={pair} lineHeight={ORIGINAL * 1.5}>
      {sparkTop && <SparkAnchor top={sparkTop} />}
      <Pressable
        // A failed turn has its own button inside, which a screen reader could not reach in a grouped row.
        accessible={translation.state !== 'failed'}
        accessibilityRole="button"
        accessibilityLabel={
          translated
            ? `${said}\n${languages[reader].english}: ${translation.text}`
            : `${said}\nTranslating to ${languages[reader].english}.`
        }
        accessibilityHint={translated ? 'Shows the translation on the full screen' : undefined}
        accessibilityActions={[{ name: 'longpress', label: 'Copy or delete' }]}
        onAccessibilityAction={() => onMenu(turn)}
        onPress={translated ? () => onShow(turn) : undefined}
        onLongPress={() => onMenu(turn)}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Words size={ORIGINAL} color="soft" lang={lang}>
          {text}
        </Words>
        {translated && (
          <Grow>
            <Words size={24} font="medium" lang={reader}>
              {translation.text}
            </Words>
          </Grow>
        )}
        {translation.state === 'pending' && (
          <Words size={ORIGINAL} font="medium" lang={reader} style={styles.pending}>
            {languages[reader].translating}
          </Words>
        )}
      </Pressable>
      {translation.state === 'failed' && (
        <Pressable
          accessibilityRole="button"
          onPress={() => onRetry(turn)}
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
        >
          <Words size={16}>Couldn’t translate this.</Words>
          <Words size={16} font="strong" style={styles.underline}>
            Try again
          </Words>
        </Pressable>
      )}
    </Hanging>
  );
}

/** Tells the wires where this turn is on the screen, also while the list scrolls. */
function SparkAnchor({ top }: { top: SharedValue<number> }) {
  const ref = useAnimatedRef<View>();
  useFrameCallback(() => {
    const place = measure(ref);
    if (place) top.set(place.pageY);
  });
  return <View ref={ref} collapsable={false} style={styles.anchor} />;
}

const styles = StyleSheet.create({
  red: { alignSelf: 'flex-start', marginLeft: TEXT_INSET, marginRight: TEXT_INSET + 12 },
  blue: { alignSelf: 'flex-end', marginRight: TEXT_INSET, marginLeft: TEXT_INSET + 12 },
  between: { alignSelf: 'center', marginHorizontal: TEXT_INSET },
  branch: { position: 'absolute', top: 0 },
  anchor: { position: 'absolute', top: 0, width: 1, height: 1 },
  pending: { minHeight: 36 },
  retry: { minHeight: TOUCH, paddingVertical: 4, justifyContent: 'center' },
  underline: { textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
});
