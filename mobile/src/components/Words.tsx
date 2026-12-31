import { Platform, Text, type TextProps, useWindowDimensions } from 'react-native';

import type { Lang } from '@/modules/tnt-engine';

import { languages } from '../languages';
import { type Color, useColors } from '../theme';

const fonts = {
  display: 'Lalezar-Regular',
  regular: 'Vazirmatn-Regular',
  medium: 'Vazirmatn-Medium',
  strong: 'Vazirmatn-SemiBold',
};

/** The line height Lalezar was drawn for. Ours are tighter. */
const DISPLAY_HEIGHT = 1.567;

type Props = Omit<TextProps, 'children'> & {
  children: string;
  size: number;
  font?: keyof typeof fonts;
  color?: Color;
  /** Sets the direction. Leave it out for the English interface. */
  lang?: Lang;
  align?: 'center';
};

/** All text in the app. Each block runs in the direction of its own language, whatever the phone's language is. */
export function Words({ children, size, font = 'regular', color = 'ink', lang = 'en', align, style, ...rest }: Props) {
  const colors = useColors();
  const { rtl } = languages[lang];
  const { fontScale } = useWindowDimensions();
  const height = font === 'display' ? (rtl ? 1.35 : 1.15) : 1.5;
  // iOS takes what a tight line lacks off the top and cuts the letters there. Android centres them, so do the same.
  const scale = Math.min(fontScale, rest.maxFontSizeMultiplier ?? fontScale);
  const drop = Platform.OS === 'ios' && font === 'display' ? ((DISPLAY_HEIGHT - height) / 2) * size * scale : 0;
  // Android ignores writingDirection and goes by the first letter, which can be the "TNT" in a Persian sentence.
  const mark = Platform.OS === 'android' ? (rtl ? '\u200F' : '\u200E') : '';
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily: fonts[font],
          fontSize: size,
          lineHeight: Math.round(size * height),
          paddingTop: drop,
          marginBottom: -drop,
          color: colors[color],
          textAlign: align ?? (rtl ? 'right' : 'left'),
          writingDirection: rtl ? 'rtl' : 'ltr',
        },
        style,
      ]}
    >
      {mark + children}
    </Text>
  );
}
