import { createContext, type ReactNode, use, useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Words } from './components/Words';
import { TOUCH, useColors } from './theme';

type Message = { text: string; undo?: () => void };
type Bar = { show: (text: string, undo?: () => void) => void; clear: () => void };

const UNDO_MS = 10_000;
const NOTE_MS = 3_000;

const BarContext = createContext<Bar | null>(null);

export function useBar() {
  const bar = use(BarContext);
  if (!bar) throw new Error('useBar outside BarProvider');
  return bar;
}

/** One line at the bottom that says what just happened and, for ten seconds, offers the way back. */
export function BarProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<Message | null>(null);
  const [bar] = useState<Bar>(() => ({
    show: (text, undo) => setMessage({ text, undo }),
    clear: () => setMessage(null),
  }));

  return (
    <BarContext value={bar}>
      {children}
      {message && <MessageBar key={message.text + String(message.undo)} message={message} onDone={bar.clear} />}
    </BarContext>
  );
}

function MessageBar({ message, onDone }: { message: Message; onDone: () => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const fuse = useSharedValue(1);
  const fuseStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fuse.get() }] }));
  const duration = message.undo ? UNDO_MS : NOTE_MS;

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message.undo ? `${message.text}. Undo available.` : message.text);
    fuse.set(withTiming(0, { duration, easing: Easing.linear }));
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    // Android lets people ask for more time to act on a message.
    AccessibilityInfo.getRecommendedTimeoutMillis(duration).then((ms) => {
      if (!gone) timer = setTimeout(onDone, ms);
    });
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [message, duration, fuse, onDone]);

  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom: insets.bottom + 8 }]}>
      <Animated.View
        entering={FadeIn.duration(150)}
        exiting={FadeOut.duration(150)}
        style={[styles.bar, { backgroundColor: colors.ink }]}
      >
        <Words size={16} font="medium" color="ground" style={styles.text}>
          {message.text}
        </Words>
        {message.undo && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              message.undo?.();
              onDone();
            }}
            style={({ pressed }) => [styles.undo, pressed && styles.pressed]}
          >
            <Words size={16} font="strong" color="ground" style={styles.underline}>
              Undo
            </Words>
          </Pressable>
        )}
        {message.undo && <Animated.View style={[styles.fuse, { backgroundColor: colors.ground }, fuseStyle]} />}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 16, right: 16, alignItems: 'center', direction: 'ltr' },
  bar: {
    width: '100%',
    maxWidth: 480,
    minHeight: 56,
    borderRadius: 12,
    paddingLeft: 20,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  text: { flex: 1, paddingVertical: 8 },
  undo: { minHeight: TOUCH, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  underline: { textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
  fuse: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, transformOrigin: 'left' },
});
