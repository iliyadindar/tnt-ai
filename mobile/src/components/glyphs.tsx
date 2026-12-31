import Svg, { Path, Rect } from 'react-native-svg';

import { type Color, useColors } from '../theme';

type Props = { color: Color; size?: number };

const line = { strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;

export function Microphone({ color, size = 38 }: Props) {
  const colors = useColors();
  return (
    <Svg width={size} height={size} viewBox="0 0 38 38">
      <Rect x={13} y={2} width={12} height={20} rx={6} fill={colors[color]} />
      <Path d="M7 17a12 12 0 0 0 24 0M19 29v7" stroke={colors[color]} {...line} strokeWidth={3.4} />
    </Svg>
  );
}

export function Chevron({ color, size = 24, to }: Props & { to: 'left' | 'right' | 'down' }) {
  const colors = useColors();
  const d = { left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7' }[to];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={d} stroke={colors[color]} {...line} />
    </Svg>
  );
}

export function Check({ color, size = 24 }: Props) {
  const colors = useColors();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 13l5 5 9-11" stroke={colors[color]} {...line} />
    </Svg>
  );
}
