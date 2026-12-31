import { useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { isActive, type Mode } from '../conversation';
import { type Color, useColors } from '../theme';
import { Microphone } from './glyphs';

export const BUTTON_RADIUS = 44;
/** A press at least this long is a hold, and letting go of it stops. */
export const HOLD_MS = 400;

type Props = { mode: Mode; color: Color; onStart: () => void; onStop: () => void };

/**
 * Tap to start, tap to stop, or hold to listen only while held. Listening starts on the way down, so no word is lost.
 * React Native calls onPress before onPressOut after a short press and after it for a long one,
 * so neither handler relies on the other having run.
 */
export function TalkButton({ mode, color, onStart, onStop }: Props) {
  const colors = useColors();
  /** When the press that started listening went down. */
  const downAt = useRef<number | null>(null);
  const active = isActive(mode);
  const disabled = mode.at === 'loading' || mode.at === 'stopping';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={active ? 'Stop listening' : 'Start listening'}
      accessibilityState={{ disabled, busy: disabled }}
      // The release of a hold must arrive even if stopping has already begun.
      disabled={mode.at === 'loading'}
      pressRetentionOffset={120}
      // Starting swaps the glyph. If the finger were on the glyph itself, its release would be lost with it.
      pointerEvents="box-only"
      onPressIn={() => {
        downAt.current = active ? null : Date.now();
        if (!active) onStart();
      }}
      onPressOut={() => {
        const down = downAt.current;
        if (down === null) return;
        if (Date.now() - down >= HOLD_MS) onStop();
        // No onPress around this time means the touch was taken away, for example by the permission dialog.
        setTimeout(() => {
          if (downAt.current !== down) return;
          downAt.current = null;
          onStop();
        }, 50);
      }}
      onPress={() => {
        // Without a press-in this comes from a screen reader, which sends only the press.
        if (downAt.current === null) (active ? onStop : onStart)();
        downAt.current = null;
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors[active ? color : 'ink'] },
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {active ? (
        <View style={[styles.stop, { backgroundColor: colors[color === 'ink' ? 'ground' : 'on'] }]} />
      ) : (
        <Microphone color="ground" />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: BUTTON_RADIUS * 2,
    height: BUTTON_RADIUS * 2,
    borderRadius: BUTTON_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stop: { width: 28, height: 28, borderRadius: 4 },
  disabled: { opacity: 0.4 },
  pressed: { transform: [{ scale: 0.95 }] },
});
