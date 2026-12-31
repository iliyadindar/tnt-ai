import * as Clipboard from 'expo-clipboard';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Speech from 'expo-speech';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Lang } from '@/modules/tnt-engine';
import { Words } from '@/src/components/Words';
import { otherLang } from '@/src/conversation';
import { useVoice } from '@/src/speech';
import { useTalk } from '@/src/Talk';
import { COLUMN, TOUCH, useColors, useDark } from '@/src/theme';

export default function Show() {
  const { turn: id } = useLocalSearchParams<{ turn: string }>();
  const { conversation } = useTalk();
  const turn = conversation.turns.find((candidate) => candidate.id === id);
  if (turn?.translation.state !== 'done') return <Redirect href="/" />;
  const reader = otherLang(conversation.pair, turn.lang);
  return <Poster text={turn.translation.text} lang={reader} color={reader === conversation.pair[0] ? 'red' : 'blue'} />;
}

function Poster({ text, lang, color }: { text: string; lang: Lang; color: 'red' | 'blue' }) {
  const colors = useColors();
  const dark = useDark();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const [flipped, setFlipped] = useState(false);
  const angle = useSharedValue(0);
  const turned = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.get()}deg` }] }));

  const flip = () => {
    setFlipped(!flipped);
    angle.set(withTiming(flipped ? 0 : 180, { duration: 250 }));
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors[color], paddingTop: insets.top + 24, paddingBottom: insets.bottom + 8 }]}>
      <StatusBar style={dark ? 'dark' : 'light'} />
      <Animated.View style={[styles.area, turned]} onLayout={({ nativeEvent }) => setArea(nativeEvent.layout)}>
        {area && <LargestFit key={`${area.width}x${area.height}`} text={text} lang={lang} area={area} />}
      </Animated.View>
      <View style={styles.actions}>
        <Speak text={text} lang={lang} />
        <Copy text={text} />
        <Action label="Flip" hint="Turns the text for someone across the table" selected={flipped} onPress={flip} />
        <Action label="Close" onPress={() => router.back()} />
      </View>
    </View>
  );
}

const SIZES = [58, 50, 43, 37, 31, 26];

/** The largest size at which the text fits. Very long text scrolls at the smallest one. */
function LargestFit({ text, lang, area }: { text: string; lang: Lang; area: { width: number; height: number } }) {
  const { fontScale } = useWindowDimensions();
  const longestWord = Math.max(...text.split(/\s+/).map((word) => word.length));
  // Lalezar letters are about half as wide as they are high. A word that is too wide would break in the middle.
  const widest = SIZES.findIndex((size) => longestWord * size * fontScale * 0.52 <= area.width);
  const [step, setStep] = useState(widest === -1 ? SIZES.length - 1 : widest);
  const [fits, setFits] = useState(false);

  return (
    <ScrollView contentContainerStyle={styles.centred} bounces={false}>
      <Words
        font="display"
        size={SIZES[step]}
        color="on"
        lang={lang}
        style={!fits && styles.measuring}
        onLayout={({ nativeEvent: { layout } }) => {
          if (layout.height > area.height && step < SIZES.length - 1) setStep(step + 1);
          else setFits(true);
        }}
      >
        {text}
      </Words>
    </ScrollView>
  );
}

function Speak({ text, lang }: { text: string; lang: Lang }) {
  const { stop } = useTalk();
  const voice = useVoice(lang);
  const [speaking, setSpeaking] = useState(false);

  useEffect(
    () => () => {
      Speech.stop();
    },
    [],
  );

  if (!voice) return null;
  const quiet = () => setSpeaking(false);
  const speak = async () => {
    if (speaking) return Speech.stop();
    setSpeaking(true);
    // The microphone would hear the voice and translate it back.
    await stop();
    Speech.speak(text, { voice, language: lang, onDone: quiet, onStopped: quiet, onError: quiet });
  };
  return <Action label={speaking ? 'Stop' : 'Speak'} onPress={speak} />;
}

function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Action
      label={copied ? 'Copied' : 'Copy'}
      onPress={() => {
        Clipboard.setStringAsync(text);
        setCopied(true);
      }}
    />
  );
}

type ActionProps = { label: string; hint?: string; selected?: boolean; onPress: () => void };

function Action({ label, hint, selected, onPress }: ActionProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Words size={18} font="strong" color="on">
        {label}
      </Words>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 32 },
  area: { flex: 1, width: '100%', maxWidth: COLUMN, alignSelf: 'center' },
  centred: { flexGrow: 1, justifyContent: 'center' },
  measuring: { opacity: 0 },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginHorizontal: -12,
    marginTop: 16,
    width: 'auto',
  },
  action: { minHeight: TOUCH, minWidth: TOUCH, paddingHorizontal: 12, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
