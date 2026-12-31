import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  type SharedValue,
  useAnimatedProps,
  useAnimatedReaction,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { useColors, type Wire, WIRE_INSET } from '../theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Height of the curve that takes the wire from the side of the screen into the button. */
const BEND = 92;
/** Small enough that the branches, which do not move, stay joined to the wire. */
const SWAY = 7;
const SLACK = 3;
const STEP = 16;
const TAU = Math.PI * 2;

export type WireShape = {
  width: number;
  /** Under the language name. */
  top: number;
  /** Middle of the button. */
  bottom: number;
  buttonRadius: number;
};

type Point = { x: number; y: number };

/** What moves the wires: `voice` 0..1, `phase` of the wave, and how `slack` each wire hangs, 0..1. */
type Motion = {
  still: boolean;
  drawn: SharedValue<number>;
  voice: SharedValue<number>;
  phase: SharedValue<number>;
};

/** The wire's x at a height, for a wire on the left. The wave runs down the wire, pinned at both ends. */
function wireX(y: number, top: number, bend: number, voice: number, phase: number, slack: number) {
  'worklet';
  const along = Math.min(1, Math.max(0, (y - top) / (bend - top)));
  const wave = 0.72 * Math.sin(y * 0.052 - phase) + 0.28 * Math.sin(y * 0.113 - 2 * phase);
  const swing = Math.sin(Math.PI * along) * SWAY * voice * (1 - slack) * wave;
  const droop = Math.sin(Math.PI * along ** 1.7) * SLACK * slack;
  return WIRE_INSET + swing - droop;
}

function mix(a: Point, b: Point, t: number): Point {
  'worklet';
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** The curve into the button, cut off at `t` (de Casteljau). */
function bendTo({ width, bottom, buttonRadius }: WireShape, t: number) {
  'worklet';
  const start = { x: WIRE_INSET, y: bottom - BEND };
  const down = { x: WIRE_INSET, y: bottom - 22 };
  const across = { x: WIRE_INSET + 46, y: bottom };
  const button = { x: width / 2 - buttonRadius, y: bottom };
  const a = mix(start, down, t);
  const ab = mix(down, across, t);
  const b = mix(a, ab, t);
  return { a, b, end: mix(b, mix(ab, mix(across, button, t), t), t) };
}

function lengths(shape: WireShape) {
  'worklet';
  return {
    straight: Math.max(1, shape.bottom - BEND - shape.top),
    curve: BEND * 0.8 + (shape.width / 2 - shape.buttonRadius - WIRE_INSET) * 0.85,
  };
}

function wirePath(shape: WireShape, wire: Wire, drawn: number, voice: number, phase: number, slack: number) {
  'worklet';
  const { straight, curve } = lengths(shape);
  const { width, top } = shape;
  const bend = top + straight;
  const length = drawn * (straight + curve);
  const end = top + Math.min(length, straight);
  const x = (value: number) => (wire === 'red' ? value : width - value).toFixed(1);
  const at = (y: number) => wireX(y, top, bend, voice, phase, slack);

  let d = `M${x(WIRE_INSET)} ${top}`;
  for (let y = top + STEP; y + STEP / 2 < end; y += STEP) {
    d += `Q${x(at(y))} ${y} ${x((at(y) + at(y + STEP)) / 2)} ${y + STEP / 2}`;
  }
  d += `L${x(at(end))} ${end}`;
  if (length > straight) {
    const { a, b, end: tip } = bendTo(shape, Math.min(1, (length - straight) / curve));
    d += `C${x(a.x)} ${a.y} ${x(b.x)} ${b.y} ${x(tip.x)} ${tip.y}`;
  }
  return d;
}

function useSlack(isSlack: boolean) {
  const slack = useSharedValue(0);
  useEffect(() => slack.set(withTiming(isSlack ? 1 : 0, { duration: 260 })), [isSlack, slack]);
  return slack;
}

type Props = {
  shape: WireShape;
  /** `both` while the language is unknown, one wire once it is known, `none` when nobody is listening. */
  live: Wire | 'both' | 'none';
  level: SharedValue<number>;
  /** The models are in memory, so the wires may arrive at the button. */
  loaded: boolean;
  /** The wire that carries a turn being translated. */
  translating: Wire | null;
  /** The height of that turn, in the same coordinates as `shape`. */
  sparkTop: SharedValue<number>;
};

export function Wires({ shape, live, level, loaded, translating, sparkTop }: Props) {
  const still = useReducedMotion();
  const drawn = useSharedValue(still ? 1 : 0);
  const voice = useSharedValue(0);
  const phase = useSharedValue(0);
  const slack = { red: useSlack(live === 'blue'), blue: useSlack(live === 'red') };
  const listening = live !== 'none';

  useEffect(() => {
    // Most of the way while the models load, the rest once they have.
    drawn.set(
      loaded
        ? withTiming(1, { duration: 450, easing: Easing.out(Easing.cubic) })
        : withTiming(0.8, { duration: 1600, easing: Easing.out(Easing.quad) }),
    );
  }, [drawn, loaded]);

  useAnimatedReaction(
    () => (listening ? level.get() : 0),
    (value, previous) => {
      // Rises with a syllable and falls more slowly, like a struck string.
      const duration = value > (previous ?? 0) ? 60 : 180;
      voice.set(withTiming(value, { duration, reduceMotion: ReduceMotion.Never }));
    },
    [listening],
  );

  useEffect(() => {
    if (!listening || still) return;
    phase.set(0);
    phase.set(withRepeat(withTiming(TAU, { duration: 900, easing: Easing.linear }), -1));
    return () => cancelAnimation(phase);
  }, [listening, phase, still]);

  const motion = { still, drawn, voice, phase };
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <OneWire wire="red" shape={shape} motion={motion} slack={slack.red} live={live === 'red' || live === 'both'} />
        <OneWire wire="blue" shape={shape} motion={motion} slack={slack.blue} live={live === 'blue' || live === 'both'} />
        {translating && (
          <Spark key={translating} wire={translating} shape={shape} motion={motion} slack={slack[translating]} top={sparkTop} />
        )}
      </Svg>
    </View>
  );
}

type WireProps = { wire: Wire; shape: WireShape; motion: Motion; slack: SharedValue<number> };

function OneWire({ wire, shape, motion, slack, live }: WireProps & { live: boolean }) {
  const colors = useColors();
  const { still, drawn, voice, phase } = motion;
  const animatedProps = useAnimatedProps(() => {
    const limp = slack.get();
    const thick = live && still ? 7 * voice.get() : 0;
    return {
      d: wirePath(shape, wire, drawn.get(), still ? 0 : voice.get(), phase.get(), limp),
      strokeWidth: 4 - limp + thick,
      strokeOpacity: 1 - 0.7 * limp,
    };
  });
  return <AnimatedPath animatedProps={animatedProps} stroke={colors[wire]} fill="none" strokeLinecap="round" />;
}

/** Runs from the button up to the turn while it is translated. With Reduce Motion it rests where the turn hangs. */
function Spark({ wire, shape, motion, slack, top }: WireProps & { top: SharedValue<number> }) {
  const colors = useColors();
  const { still, voice, phase } = motion;
  const run = useSharedValue(still ? 1 : 0);

  useEffect(() => {
    if (still) return;
    run.set(withRepeat(withTiming(1, { duration: 1000, easing: Easing.inOut(Easing.quad) }), -1));
    return () => cancelAnimation(run);
  }, [run, still]);

  const animatedProps = useAnimatedProps(() => {
    const { straight, curve } = lengths(shape);
    const bend = shape.top + straight;
    const target = Math.min(bend, Math.max(shape.top, top.get()));
    const travelled = run.get() * (curve + bend - target);
    let point: Point;
    if (travelled < curve) {
      point = bendTo(shape, 1 - travelled / curve).end;
    } else {
      const y = bend - (travelled - curve);
      point = { x: wireX(y, shape.top, bend, still ? 0 : voice.get(), phase.get(), slack.get()), y };
    }
    return { cx: wire === 'red' ? point.x : shape.width - point.x, cy: point.y };
  });
  return <AnimatedCircle animatedProps={animatedProps} r={8} fill={colors[wire]} stroke={colors.ground} strokeWidth={4} />;
}
